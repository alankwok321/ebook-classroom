// 課堂電子書 — server
// HTTP API + WebSocket live lessons. Runs on Google Cloud Run (or locally with `npm start`).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStorage, getJSON, putJSON } from './storage.js';

const PORT = Number(process.env.PORT || 8080);
const TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || 'teacher123';
const SECRET = process.env.APP_SECRET || crypto.createHash('sha256').update('ebook:' + TEACHER_PASSWORD).digest('hex');
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_MB || 300) * 1024 * 1024;
const STATIC_DIR = process.env.STATIC_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/dist');
const MAX_STUDENTS = Number(process.env.MAX_STUDENTS || 60);

const store = createStorage();
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('hex').slice(0, 40);
const teacherToken = () => hmac('teacher-v1');
const bookTicket = (bookId) => hmac('book:' + bookId);
const isTeacher = (k) => typeof k === 'string' && safeEq(k, teacherToken());
const canReadBook = (k, bookId) => isTeacher(k) || (typeof k === 'string' && safeEq(k, bookTicket(bookId)));
function safeEq(a, b) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); }
const newId = () => crypto.randomBytes(8).toString('hex');

// ---------- books index ----------
let booksCache = null;
async function listBooks() { if (!booksCache) booksCache = await getJSON(store, 'books.json', []); return booksCache; }
async function saveBooks() { await putJSON(store, 'books.json', booksCache); }
async function getBook(id) { return (await listBooks()).find((b) => b.id === id) || null; }

// ---------- teacher annotations (per book, persistent) ----------
const annCache = new Map(); // bookId -> { pages: { [page]: Stroke[] } }
const annTimers = new Map();
async function getAnn(bookId) {
  if (!annCache.has(bookId)) annCache.set(bookId, await getJSON(store, `annotations/${bookId}.json`, { pages: {} }));
  return annCache.get(bookId);
}
function saveAnnSoon(bookId) {
  clearTimeout(annTimers.get(bookId));
  annTimers.set(bookId, setTimeout(() => {
    annTimers.delete(bookId);
    putJSON(store, `annotations/${bookId}.json`, annCache.get(bookId)).catch((e) => console.error('save ann', e));
  }, 1200));
}
async function flushAnn() {
  for (const [bookId, t] of annTimers) { clearTimeout(t); await putJSON(store, `annotations/${bookId}.json`, annCache.get(bookId)); }
  annTimers.clear();
}

// Apply a drawing message to an annotation document. Returns true if it changed.
function applyDraw(ann, m) {
  const pageArr = (p) => (ann.pages[p] ||= []);
  switch (m.type) {
    case 'sb': { // stroke begin
      const s = m.stroke;
      if (!s || !s.id || !Number.isFinite(m.page)) return false;
      pageArr(m.page).push({ id: String(s.id), tool: s.tool === 'hl' ? 'hl' : s.tool === 'line' ? 'line' : s.tool === 'rect' ? 'rect' : 'pen', color: String(s.color || '#e53935').slice(0, 20), width: Number(s.width) || 3, pts: cleanPts(s.pts) });
      return true;
    }
    case 'sp': { // stroke points
      const s = findStroke(ann, m.page, m.id); if (!s) return false;
      const pts = cleanPts(m.pts);
      if (s.tool === 'line' || s.tool === 'rect') s.pts = [s.pts[0], pts[pts.length - 1] || s.pts[0]];
      else s.pts.push(...pts);
      return true;
    }
    case 'se': return true;
    case 'erase': {
      const arr = ann.pages[m.page]; if (!arr) return false;
      const ids = new Set(m.ids || []);
      ann.pages[m.page] = arr.filter((s) => !ids.has(s.id));
      return true;
    }
    case 'clear': delete ann.pages[m.page]; return true;
    case 'restore': { // undo of an erase/clear
      if (!Array.isArray(m.strokes)) return false;
      const arr = pageArr(m.page); const have = new Set(arr.map((s) => s.id));
      for (const s of m.strokes) if (s && s.id && !have.has(s.id)) arr.push({ ...s, pts: cleanPts(s.pts) });
      return true;
    }
  }
  return false;
}
function findStroke(ann, page, id) { return (ann.pages[page] || []).find((s) => s.id === id); }
function cleanPts(pts) {
  if (!Array.isArray(pts)) return [];
  const out = [];
  for (const p of pts.slice(0, 5000)) if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) out.push([Math.round(p[0] * 10000) / 10000, Math.round(p[1] * 10000) / 10000]);
  return out;
}
const DRAW_TYPES = new Set(['sb', 'sp', 'se', 'erase', 'clear', 'restore']);

// ---------- live sessions ----------
const sessions = new Map(); // bookId -> session
const byCode = new Map();   // code -> session

async function newCode() {
  for (;;) {
    const c = String(crypto.randomInt(100000, 1000000));
    if (!byCode.has(c) && !(await store.get(`codes/${c}.json`))) return c;
  }
}
async function startSession(book) {
  if (sessions.has(book.id)) return sessions.get(book.id);
  const ann = await getAnn(book.id);
  const s = {
    id: newId(), code: await newCode(), bookId: book.id, startedAt: Date.now(),
    state: { page: 1, mode: 'follow' },
    teachers: new Set(), students: new Map(),
    snapshot: JSON.parse(JSON.stringify(ann)),
    events: [], idleTimer: null, saveTimer: null,
  };
  sessions.set(book.id, s); byCode.set(s.code, s);
  await putJSON(store, `codes/${s.code}.json`, { sessionId: s.id, bookId: book.id });
  await saveRecording(s, true);
  console.log(`lesson started book=${book.id} code=${s.code}`);
  return s;
}
function record(s, m) {
  const e = { ...m, t: Date.now() - s.startedAt };
  delete e.clientId;
  s.events.push(e);
  clearTimeout(s.saveTimer);
  s.saveTimer = setTimeout(() => saveRecording(s).catch((err) => console.error('rec save', err)), 5000);
}
async function saveRecording(s, isNew = false) {
  const rec = { id: s.id, bookId: s.bookId, code: s.code, startedAt: s.startedAt, endedAt: s.endedAt || null, snapshot: s.snapshot, events: s.events, initialState: { page: 1, mode: 'follow' } };
  await putJSON(store, `recordings/${s.bookId}/${s.id}.json`, rec);
  const idx = await getJSON(store, `recordings/${s.bookId}/index.json`, []);
  const meta = { id: s.id, code: s.code, startedAt: s.startedAt, endedAt: s.endedAt || null, events: s.events.length, students: s.students.size };
  const i = idx.findIndex((r) => r.id === s.id);
  if (i >= 0) idx[i] = meta; else if (isNew || i < 0) idx.unshift(meta);
  await putJSON(store, `recordings/${s.bookId}/index.json`, idx);
}
async function endSession(s) {
  if (!sessions.has(s.bookId)) return;
  s.endedAt = Date.now();
  sessions.delete(s.bookId); byCode.delete(s.code);
  clearTimeout(s.saveTimer); clearTimeout(s.idleTimer);
  await saveRecording(s);
  broadcast(s, { type: 'ended' });
  console.log(`lesson ended code=${s.code} events=${s.events.length}`);
}
function send(ws, m) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }
function broadcast(s, m, except) {
  const data = JSON.stringify(m);
  for (const t of s.teachers) if (t !== except && t.readyState === 1) t.send(data);
  for (const st of s.students.values()) for (const w of st.sockets) if (w !== except && w.readyState === 1) w.send(data);
}
function studentList(s) {
  return [...s.students.values()].map((st) => ({ id: st.id, name: st.name, page: st.page, hand: st.hand, online: st.sockets.size > 0 }));
}
function notifyTeachers(s) {
  const m = { type: 'students', list: studentList(s) };
  for (const t of s.teachers) send(t, m);
}
function bookMeta(b) { return { id: b.id, title: b.title, format: b.format, size: b.size }; }

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.map': 'application/json' };

function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function authKey(req, url) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('k');
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after 'api'
  const k = authKey(req, url);
  const M = req.method;

  if (parts[0] === 'health') return json(res, 200, { ok: true, storage: store.kind });

  if (parts[0] === 'login' && M === 'POST') {
    const body = JSON.parse((await readBody(req, 10_000)).toString() || '{}');
    if (typeof body.password === 'string' && safeEq(crypto.createHash('sha256').update(body.password).digest('hex'), crypto.createHash('sha256').update(TEACHER_PASSWORD).digest('hex'))) return json(res, 200, { token: teacherToken() });
    return json(res, 401, { error: '密碼不正確' });
  }

  if (parts[0] === 'code' && parts[1] && M === 'GET') {
    const code = parts[1].replace(/\D/g, '');
    const live = byCode.get(code);
    const info = live ? { sessionId: live.id, bookId: live.bookId } : await getJSON(store, `codes/${code}.json`, null);
    if (!info) return json(res, 404, { error: '找不到這個課堂代碼' });
    const book = await getBook(info.bookId);
    if (!book) return json(res, 404, { error: '這本書已被刪除' });
    return json(res, 200, { live: !!live, code, sessionId: info.sessionId, book: bookMeta(book), ticket: bookTicket(book.id) });
  }

  if (parts[0] === 'books') {
    const id = parts[1];
    if (!id) {
      if (!isTeacher(k)) return json(res, 401, { error: '請先登入' });
      if (M === 'GET') {
        const list = await listBooks();
        return json(res, 200, list.map((b) => ({ ...bookMeta(b), createdAt: b.createdAt, hasCover: !!b.hasCover, live: sessions.get(b.id)?.code || null })));
      }
      if (M === 'POST') {
        const buf = await readBody(req, MAX_UPLOAD);
        const name = decodeURIComponent(req.headers['x-filename'] || 'book');
        const isPdf = buf.subarray(0, 5).toString() === '%PDF-';
        const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
        if (!isPdf && !isZip) return json(res, 400, { error: '只支援 PDF 或 EPUB 檔案' });
        const format = isPdf ? 'pdf' : 'epub';
        const book = { id: newId(), title: (req.headers['x-title'] ? decodeURIComponent(req.headers['x-title']) : name.replace(/\.(pdf|epub)$/i, '')).slice(0, 120), format, size: buf.length, createdAt: Date.now(), hasCover: false };
        await store.put(`books/${book.id}/book.${format}`, buf, isPdf ? 'application/pdf' : 'application/epub+zip');
        (await listBooks()).unshift(book); await saveBooks();
        return json(res, 200, { ...bookMeta(book), createdAt: book.createdAt, ticket: bookTicket(book.id) });
      }
    }
    const book = await getBook(id);
    if (!book) return json(res, 404, { error: '找不到書本' });
    const sub = parts[2];
    if (!sub && M === 'DELETE') {
      if (!isTeacher(k)) return json(res, 401, { error: '請先登入' });
      const s = sessions.get(id); if (s) await endSession(s);
      booksCache = (await listBooks()).filter((b) => b.id !== id); await saveBooks();
      await store.del(`books/${id}/`); await store.del(`annotations/${id}.json`);
      annCache.delete(id);
      return json(res, 200, { ok: true });
    }
    if (!sub && M === 'PATCH') {
      if (!isTeacher(k)) return json(res, 401, { error: '請先登入' });
      const body = JSON.parse((await readBody(req, 10_000)).toString() || '{}');
      if (typeof body.title === 'string' && body.title.trim()) book.title = body.title.trim().slice(0, 120);
      await saveBooks();
      return json(res, 200, bookMeta(book));
    }
    if (sub === 'file' && M === 'GET') {
      if (!canReadBook(k, id)) return json(res, 403, { error: '沒有權限' });
      const buf = await store.get(`books/${id}/book.${book.format}`);
      if (!buf) return json(res, 404, { error: '檔案不存在' });
      res.writeHead(200, { 'Content-Type': book.format === 'pdf' ? 'application/pdf' : 'application/epub+zip', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=86400', 'Content-Disposition': 'inline' });
      return res.end(buf);
    }
    if (sub === 'cover') {
      if (M === 'PUT') {
        if (!isTeacher(k)) return json(res, 401, { error: '請先登入' });
        const buf = await readBody(req, 3 * 1024 * 1024);
        await store.put(`books/${id}/cover.png`, buf, 'image/png');
        book.hasCover = true; await saveBooks();
        return json(res, 200, { ok: true });
      }
      if (M === 'GET') {
        if (!canReadBook(k, id)) return json(res, 403, { error: '沒有權限' });
        const buf = await store.get(`books/${id}/cover.png`);
        if (!buf) return json(res, 404, {});
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' });
        return res.end(buf);
      }
    }
    if (sub === 'annotations' && M === 'GET') {
      if (!canReadBook(k, id)) return json(res, 403, { error: '沒有權限' });
      return json(res, 200, await getAnn(id));
    }
    if (sub === 'recordings') {
      if (!isTeacher(k)) return json(res, 401, { error: '請先登入' });
      const rid = parts[3];
      if (!rid && M === 'GET') return json(res, 200, await getJSON(store, `recordings/${id}/index.json`, []));
      if (rid && M === 'DELETE') {
        if (sessions.get(id)?.id === rid) return json(res, 400, { error: '課堂進行中，不能刪除' });
        const idx = (await getJSON(store, `recordings/${id}/index.json`, [])).filter((r) => r.id !== rid);
        await putJSON(store, `recordings/${id}/index.json`, idx);
        await store.del(`recordings/${id}/${rid}.json`);
        return json(res, 200, { ok: true });
      }
    }
  }

  if (parts[0] === 'recordings' && parts[1] && parts[2] && M === 'GET') {
    const [, bookId, rid] = parts;
    if (!canReadBook(k, bookId)) return json(res, 403, { error: '沒有權限' });
    const live = sessions.get(bookId);
    if (live && live.id === rid) return json(res, 200, { id: live.id, bookId, code: live.code, startedAt: live.startedAt, endedAt: null, snapshot: live.snapshot, events: live.events, initialState: { page: 1, mode: 'follow' } });
    const rec = await getJSON(store, `recordings/${bookId}/${rid}.json`, null);
    return rec ? json(res, 200, rec) : json(res, 404, { error: '找不到課堂記錄' });
  }

  return json(res, 404, { error: 'not found' });
}

async function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  let file = path.resolve(STATIC_DIR, '.' + p);
  if (!file.startsWith(STATIC_DIR)) { res.writeHead(403); return res.end(); }
  let data;
  try { data = await fs.readFile(file); } catch { file = path.join(STATIC_DIR, 'index.html'); data = await fs.readFile(file); }
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: e.status === 413 ? '檔案太大' : '伺服器錯誤' });
    else res.end();
  }
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    try { await onMessage(ws, m); } catch (e) { console.error('ws', e); send(ws, { type: 'error', error: '伺服器錯誤' }); }
  });
  ws.on('close', () => {
    const s = ws.session;
    if (!s) return;
    if (ws.role === 'teacher') {
      s.teachers.delete(ws);
      if (s.teachers.size === 0) { clearTimeout(s.idleTimer); s.idleTimer = setTimeout(() => endSession(s), 3 * 60 * 60 * 1000); }
    } else if (ws.student) {
      ws.student.sockets.delete(ws);
      notifyTeachers(s);
    }
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 25_000);

async function onMessage(ws, m) {
  if (m.type === 'ping') return send(ws, { type: 'pong' });

  if (m.type === 'teacher-open') {
    if (!isTeacher(m.token)) return send(ws, { type: 'error', error: '請重新登入', fatal: true });
    const book = await getBook(m.bookId);
    if (!book) return send(ws, { type: 'error', error: '找不到書本', fatal: true });
    ws.role = 'teacher'; ws.bookId = book.id;
    const ann = await getAnn(book.id);
    let s = sessions.get(book.id);
    if (m.live && !s) s = await startSession(book);
    if (s && (m.live || m.resume)) {
      ws.session = s; s.teachers.add(ws); clearTimeout(s.idleTimer);
    }
    const live = ws.session || null;
    return send(ws, { type: 'opened', role: 'teacher', book: bookMeta(book), ticket: bookTicket(book.id), annotations: ann, live: !!live, code: live?.code, sessionId: live?.id, startedAt: live?.startedAt, state: live?.state || { page: 1, mode: 'free' }, students: live ? studentList(live) : [] });
  }

  if (m.type === 'join') {
    const code = String(m.code || '').replace(/\D/g, '');
    const s = byCode.get(code);
    if (!s) return send(ws, { type: 'error', error: '課堂未開始或代碼錯誤', fatal: true, code: 'not-live' });
    const name = String(m.name || '').trim().slice(0, 30) || '學生';
    const cid = String(m.clientId || newId()).slice(0, 40);
    let st = s.students.get(cid);
    if (!st) {
      if (s.students.size >= MAX_STUDENTS) return send(ws, { type: 'error', error: '課堂人數已滿', fatal: true });
      st = { id: cid, name, page: s.state.page, hand: false, sockets: new Set() };
      s.students.set(cid, st);
    }
    st.name = name; st.sockets.add(ws);
    ws.role = 'student'; ws.session = s; ws.student = st; ws.bookId = s.bookId;
    const book = await getBook(s.bookId);
    send(ws, { type: 'opened', role: 'student', book: bookMeta(book), ticket: bookTicket(book.id), annotations: await getAnn(s.bookId), live: true, code: s.code, sessionId: s.id, startedAt: s.startedAt, state: s.state, me: { id: st.id, name: st.name } });
    return notifyTeachers(s);
  }

  // ----- student messages -----
  if (ws.role === 'student') {
    const s = ws.session, st = ws.student;
    if (!s || !sessions.has(s.bookId)) return;
    if (m.type === 'presence' && Number.isFinite(m.page)) { st.page = m.page; notifyTeachers(s); }
    if (m.type === 'hand') { st.hand = !!m.up; notifyTeachers(s); }
    return;
  }

  // ----- teacher messages -----
  if (ws.role !== 'teacher') return;
  const s = ws.session && sessions.has(ws.bookId) ? ws.session : null;

  if (DRAW_TYPES.has(m.type)) {
    const ann = await getAnn(ws.bookId);
    if (!applyDraw(ann, m)) return;
    if (m.type !== 'sp' && m.type !== 'se') saveAnnSoon(ws.bookId); else if (m.type === 'se') saveAnnSoon(ws.bookId);
    if (s) { broadcast(s, m, ws); record(s, m); }
    else { // keep other teacher tabs on the same book in sync even without a lesson
      for (const c of wss.clients) if (c !== ws && c.role === 'teacher' && c.bookId === ws.bookId) send(c, m);
    }
    return;
  }
  if (!s) return;
  if (m.type === 'nav' && Number.isFinite(m.page)) { s.state.page = m.page; broadcast(s, { type: 'nav', page: m.page }, ws); record(s, { type: 'nav', page: m.page }); }
  else if (m.type === 'mode' && ['lock', 'follow', 'free'].includes(m.mode)) { s.state.mode = m.mode; broadcast(s, { type: 'mode', mode: m.mode, page: s.state.page }, ws); record(s, { type: 'mode', mode: m.mode }); }
  else if (m.type === 'view' && Number.isFinite(m.z)) { const e = { type: 'view', z: m.z, x: m.x, y: m.y }; s.state.view = { z: m.z, x: m.x, y: m.y }; broadcast(s, e, ws); record(s, e); }
  else if (m.type === 'laser') { const e = { type: 'laser', page: m.page, x: m.x, y: m.y }; broadcast(s, e, ws); record(s, e); }
  else if (m.type === 'laseroff') { broadcast(s, { type: 'laseroff' }, ws); record(s, { type: 'laseroff' }); }
  else if (m.type === 'lower-hands') { for (const st of s.students.values()) st.hand = false; broadcast(s, { type: 'hands-lowered' }); notifyTeachers(s); }
  else if (m.type === 'end') { await endSession(s); }
}

server.listen(PORT, () => console.log(`ebook classroom on :${PORT} (storage: ${store.kind})`));

async function shutdown() {
  console.log('shutting down, saving…');
  try {
    await flushAnn();
    for (const s of sessions.values()) await saveRecording(s);
  } catch (e) { console.error(e); }
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
