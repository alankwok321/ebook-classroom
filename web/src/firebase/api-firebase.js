// Firebase replacement for ../api.js. Same exports, so the reader and lesson screens are unchanged.
//  - Firebase Realtime Database: books list, teacher annotations, live lessons (state, students, event stream = recording)
//  - Firebase Auth: Google sign-in for teachers (allow-listed by email), anonymous sign-in for students
//  - Vercel Blob: the book files and covers (uploaded straight from the browser via /api/blob-upload)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signInAnonymously, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getDatabase, ref, get, set, update, push, remove, onValue, onChildAdded, query, orderByKey, startAfter, limitToLast, onDisconnect } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig } from './config.js';
import { uploadToBlob } from './blob.js';

const app = initializeApp(firebaseConfig);
const fa = getAuth(app);
const db = getDatabase(app);
const R = (p) => ref(db, p);

const authReady = new Promise((res) => { const off = onAuthStateChanged(fa, (u) => { off(); res(u); }); });
const err = (status, message, code) => Object.assign(new Error(message), { status, code });
const emailKey = (e) => String(e || '').toLowerCase().replace(/\./g, ',');
async function currentUser() { await authReady; return fa.currentUser; }
async function teacherUser() {
  const u = await currentUser();
  if (!u || u.isAnonymous) { auth.token = ''; throw err(401, '請先登入'); }
  return u;
}
async function anyUser() { const u = await currentUser(); return u || (await signInAnonymously(fa)).user; }

// ---- stroke encoding: points as a compact string ("x,y;x,y") ----
const encPts = (pts) => (pts || []).map(([x, y]) => `${+x.toFixed(4)},${+y.toFixed(4)}`).join(';');
const decPts = (s) => (typeof s === 'string' && s ? s.split(';').map((p) => p.split(',').map(Number)) : Array.isArray(s) ? s : []);
const encStroke = (s) => ({ tool: s.tool, color: s.color, width: s.width, pts: encPts(s.pts) });
const decStroke = (id, s) => ({ id, tool: s.tool, color: s.color, width: s.width, pts: decPts(s.pts) });
function toPages(raw) {
  const pages = {};
  for (const [p, strokes] of Object.entries(raw || {})) pages[p] = Object.entries(strokes || {}).map(([id, s]) => decStroke(id, s));
  return { pages };
}
function encEvent(m) {
  const e = { ...m };
  if (e.stroke) e.stroke = { ...e.stroke, pts: encPts(e.stroke.pts) };
  if (e.pts) e.pts = encPts(e.pts);
  if (e.strokes) e.strokes = e.strokes.map((s) => ({ ...s, pts: encPts(s.pts) }));
  return JSON.parse(JSON.stringify(e)); // drop undefined
}
function decEvent(e) {
  const m = { ...e };
  if (m.stroke) m.stroke = { ...m.stroke, pts: decPts(m.stroke.pts) };
  if ('pts' in m) m.pts = decPts(m.pts);
  if (m.strokes) m.strokes = Object.values(m.strokes).map((s) => ({ ...s, pts: decPts(s.pts) }));
  if (m.ids && !Array.isArray(m.ids)) m.ids = Object.values(m.ids);
  return m;
}
const bookMeta = (id, b) => ({ id, title: b.title, format: b.format, size: b.size });

// ---------------------------------------------------------------- auth
export const LOGIN = 'google';
export const auth = {
  get token() { try { return localStorage.getItem('ebook.token') || ''; } catch { return ''; } },
  set token(v) { try { v ? localStorage.setItem('ebook.token', v) : localStorage.removeItem('ebook.token'); } catch {} },
};
export async function googleSignIn() {
  const cred = await signInWithPopup(fa, new GoogleAuthProvider());
  let ok = false;
  try { ok = (await get(R('teacherEmails/' + emailKey(cred.user.email)))).val() === true; } catch {}
  if (!ok) { await signOut(fa); throw new Error(`${cred.user.email} 不是老師帳戶。請聯絡管理員加入。`); }
  auth.token = cred.user.uid;
  return cred.user;
}
export async function signOutAll() { auth.token = ''; try { await signOut(fa); } catch {} }
async function idToken() { return (await teacherUser()).getIdToken(); }

// ---------------------------------------------------------------- "HTTP" API
export async function api(path, { method = 'GET', body } = {}) {
  const parts = path.split('?')[0].split('/').filter(Boolean);
  try {
    if (parts[0] === 'code') {
      await anyUser();
      const code = parts[1].replace(/\D/g, '');
      const meta = (await get(R(`lessons/${code}/meta`))).val();
      if (!meta) throw err(404, '找不到這個課堂代碼');
      const b = (await get(R('books/' + meta.bookId))).val();
      if (!b) throw err(404, '這本書已被刪除');
      return { live: !meta.endedAt, code, sessionId: code, book: bookMeta(meta.bookId, b), ticket: 'fb' };
    }
    if (parts[0] === 'books') {
      await teacherUser();
      const id = parts[1];
      if (!id) {
        const all = (await get(R('books'))).val() || {};
        return Object.entries(all).map(([bid, b]) => ({ ...bookMeta(bid, b), createdAt: b.createdAt, hasCover: !!b.coverUrl, coverUrl: b.coverUrl || '', live: b.live || null }))
          .sort((a, b) => b.createdAt - a.createdAt);
      }
      const b = (await get(R('books/' + id))).val();
      if (!b) throw err(404, '找不到書本');
      const sub = parts[2];
      if (!sub && method === 'DELETE') {
        if (b.live) await update(R(), { [`lessons/${b.live}/meta/endedAt`]: Date.now() });
        await update(R(), { ['books/' + id]: null, ['annotations/' + id]: null });
        const urls = [b.url, b.coverUrl].filter(Boolean);
        if (urls.length) fetch('/api/blob-delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls, idToken: await idToken() }) }).catch(() => {});
        return { ok: true };
      }
      if (!sub && method === 'PATCH') { if (body?.title) await update(R('books/' + id), { title: String(body.title).slice(0, 120) }); return bookMeta(id, { ...b, title: body?.title || b.title }); }
      if (sub === 'cover' && method === 'PUT') {
        const res = await uploadToBlob(`covers/${id}.png`, body, { contentType: 'image/png', idToken: await idToken() });
        await update(R('books/' + id), { coverUrl: res.url });
        return { ok: true };
      }
      if (sub === 'recordings') {
        const rid = parts[3];
        if (rid && method === 'DELETE') { await update(R(), { [`lessons/${rid}`]: null, [`bookLessons/${id}/${rid}`]: null }); return { ok: true }; }
        const list = (await get(R('bookLessons/' + id))).val() || {};
        return Object.entries(list).map(([code, r]) => ({ id: code, code, startedAt: r.startedAt, endedAt: r.endedAt || null, students: r.students || 0 })).sort((a, b) => b.startedAt - a.startedAt);
      }
    }
    if (parts[0] === 'recordings') {
      await anyUser();
      const [, bookId, sid] = parts;
      const snap = (await get(R('lessons/' + sid))).val();
      if (!snap?.meta) throw err(404, '找不到課堂記錄');
      const events = [];
      (await get(query(R(`lessons/${sid}/events`), orderByKey()))).forEach((c) => { events.push(decEvent(c.val())); });
      return { id: sid, bookId, code: sid, startedAt: snap.meta.startedAt, endedAt: snap.meta.endedAt || null, snapshot: toPages(snap.snapshot), events, initialState: { page: 1, mode: 'follow' } };
    }
    throw err(404, 'not found');
  } catch (e) {
    if (e.status) throw e;
    if (/permission/i.test(e.message || '')) throw err(403, '沒有權限');
    throw err(500, e.message || '發生錯誤');
  }
}

export async function uploadBook(file, onProgress) {
  await teacherUser();
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const isPdf = String.fromCharCode(...head) === '%PDF-';
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  if (!isPdf && !isZip) throw new Error('只支援 PDF 或 EPUB 檔案');
  const format = isPdf ? 'pdf' : 'epub';
  const id = push(R('books')).key;
  const res = await uploadToBlob(`books/${id}.${format}`, file, { contentType: isPdf ? 'application/pdf' : 'application/epub+zip', idToken: await idToken(), onProgress });
  const book = { title: file.name.replace(/\.(pdf|epub)$/i, '').slice(0, 120), format, size: file.size, createdAt: Date.now(), url: res.url };
  await set(R('books/' + id), book);
  return { ...bookMeta(id, book), createdAt: book.createdAt };
}

const fileCache = new Map();
export async function fetchBookFile(bookId) {
  if (fileCache.has(bookId)) return fileCache.get(bookId).slice(0);
  await anyUser();
  const b = (await get(R('books/' + bookId))).val();
  if (!b?.url) throw new Error('找不到書本檔案');
  const r = await fetch(b.url);
  if (!r.ok) throw new Error('無法下載書本 (' + r.status + ')');
  const buf = await r.arrayBuffer();
  fileCache.clear(); fileCache.set(bookId, buf);
  return buf.slice(0);
}

export function clientId(scope) { return fa.currentUser?.uid || scope; }
export const coverUrl = (b) => b.coverUrl || '';

// ---------------------------------------------------------------- live lessons
const studentsList = (obj) => Object.entries(obj || {}).map(([id, s]) => ({ id, name: s.name || '學生', page: s.page || 1, hand: !!s.hand, online: !!s.online }));
const DRAW = new Set(['sb', 'sp', 'se', 'erase', 'clear', 'restore']);

export class Live {
  constructor(hello, onMessage, onStatus) {
    this.hello = hello; this.onMessage = onMessage; this.onStatus = onStatus;
    this.queue = []; this.ready = false; this.closed = false; this.unsubs = [];
    this.strokes = new Map(); this.spBuf = new Map(); this.spTimer = null;
    this.start();
  }
  emit(m) { if (!this.closed) this.onMessage(m); }
  async start() {
    this.onStatus?.('connecting');
    let first = true;
    this.unsubs.push(onValue(R('.info/connected'), (s) => {
      const up = !!s.val();
      if (!first || up) this.onStatus?.(up ? 'online' : 'offline');
      first = false;
      if (up && this.role === 'student' && this.studentRef) this.markOnline();
    }));
    try {
      const m = this.hello(false);
      if (m.type === 'teacher-open') await this.openTeacher(m); else await this.openStudent(m);
    } catch (e) {
      console.error(e);
      this.emit({ type: 'error', error: e.message || '連線失敗', fatal: true, code: e.code });
    }
  }

  // ----- teacher -----
  async openTeacher(m) {
    const u = await currentUser();
    if (!u || u.isAnonymous) { auth.token = ''; throw err(401, '請重新登入'); }
    this.role = 'teacher'; this.bookId = m.bookId; this.uid = u.uid;
    const b = (await get(R('books/' + m.bookId))).val();
    if (!b) throw err(404, '找不到書本');
    const rawAnn = (await get(R('annotations/' + m.bookId))).val();
    let code = b.live || null, meta = null;
    if (code) { meta = (await get(R(`lessons/${code}/meta`))).val(); if (!meta || meta.endedAt) code = null; }
    if (m.live && !code) ({ code, meta } = await this.createLesson(m.bookId, rawAnn));
    let students = [];
    if (code && (m.live || m.resume)) {
      this.code = code; this.t0 = meta.startedAt; this.page = meta.state?.page || 1;
      const first = await get(R(`lessons/${code}/students`));
      students = studentsList(first.val());
      this.unsubs.push(onValue(R(`lessons/${code}/students`), (s) => { this.studentsNow = studentsList(s.val()); this.emit({ type: 'students', list: this.studentsNow }); }));
      this.unsubs.push(onValue(R(`lessons/${code}/meta/endedAt`), (s) => { if (s.val() && !this.endedSelf) this.emit({ type: 'ended' }); }));
    } else code = null;
    this.ready = true;
    this.emit({ type: 'opened', role: 'teacher', book: bookMeta(m.bookId, b), ticket: 'fb', annotations: toPages(rawAnn), live: !!code, code, sessionId: code, startedAt: meta?.startedAt, state: meta?.state || { page: 1, mode: 'free' }, students });
    const q = this.queue; this.queue = []; q.forEach((x) => this.send(x));
  }
  async createLesson(bookId, rawAnn) {
    let code;
    for (let i = 0; i < 20; i++) { code = String(100000 + Math.floor(Math.random() * 900000)); if (!(await get(R(`lessons/${code}/meta`))).exists()) break; }
    const meta = { bookId, teacher: this.uid, startedAt: Date.now(), state: { page: 1, mode: 'follow' } };
    await update(R(), {
      [`lessons/${code}/meta`]: meta,
      [`lessons/${code}/snapshot`]: rawAnn || null,
      [`books/${bookId}/live`]: code,
      [`bookLessons/${bookId}/${code}`]: { startedAt: meta.startedAt, students: 0 },
    });
    return { code, meta };
  }
  event(m) {
    if (!this.code) return Promise.resolve();
    return push(R(`lessons/${this.code}/events`), { ...encEvent(m), t: Date.now() - this.t0 }).catch((e) => console.warn('event', e));
  }
  flushSp() {
    clearTimeout(this.spTimer); this.spTimer = null;
    for (const [id, { page, pts }] of this.spBuf) this.event({ type: 'sp', page, id, pts });
    this.spBuf.clear();
  }
  async teacherSend(m) {
    const A = `annotations/${this.bookId}`;
    if (DRAW.has(m.type)) {
      if (m.type === 'sb') { this.strokes.set(m.stroke.id, { page: m.page, ...m.stroke, pts: [...m.stroke.pts] }); this.event(m); return; }
      if (m.type === 'sp') {
        const s = this.strokes.get(m.id);
        if (s) { if (s.tool === 'line' || s.tool === 'rect') s.pts = [s.pts[0], m.pts[m.pts.length - 1]]; else s.pts.push(...m.pts); }
        const b = this.spBuf.get(m.id) || { page: m.page, pts: [] }; b.pts.push(...m.pts); this.spBuf.set(m.id, b);
        if (!this.spTimer) this.spTimer = setTimeout(() => this.flushSp(), 45);
        return;
      }
      if (m.type === 'se') {
        this.flushSp(); this.event(m);
        const s = this.strokes.get(m.id); this.strokes.delete(m.id);
        if (s) set(R(`${A}/${s.page}/${m.id}`), encStroke(s)).catch((e) => console.warn(e));
        return;
      }
      if (m.type === 'erase') { const u = {}; for (const id of m.ids) u[`${A}/${m.page}/${id}`] = null; update(R(), u).catch(console.warn); this.event({ type: 'erase', page: m.page, ids: m.ids }); return; }
      if (m.type === 'clear') { remove(R(`${A}/${m.page}`)).catch(console.warn); this.event(m); return; }
      if (m.type === 'restore') { const u = {}; for (const s of m.strokes) u[`${A}/${m.page}/${s.id}`] = encStroke(s); update(R(), u).catch(console.warn); this.event(m); return; }
    }
    if (!this.code) return;
    const L = `lessons/${this.code}`;
    if (m.type === 'nav') { this.page = m.page; update(R(`${L}/meta/state`), { page: m.page }).catch(console.warn); this.event({ type: 'nav', page: m.page }); }
    else if (m.type === 'mode') { update(R(`${L}/meta/state`), { mode: m.mode }).catch(console.warn); this.event({ type: 'mode', mode: m.mode, page: this.page }); }
    else if (m.type === 'laser') this.event({ type: 'laser', page: m.page, x: +m.x.toFixed(4), y: +m.y.toFixed(4) });
    else if (m.type === 'laseroff') this.event({ type: 'laseroff' });
    else if (m.type === 'lower-hands') {
      const u = {}; for (const s of this.studentsNow || []) if (s.hand) u[`${L}/students/${s.id}/hand`] = false;
      update(R(), u).catch(console.warn); this.event({ type: 'hands-lowered' });
    } else if (m.type === 'end') {
      this.endedSelf = true;
      this.flushSp();
      await this.event({ type: 'ended' });
      await update(R(), {
        [`${L}/meta/endedAt`]: Date.now(),
        [`books/${this.bookId}/live`]: null,
        [`bookLessons/${this.bookId}/${this.code}/endedAt`]: Date.now(),
        [`bookLessons/${this.bookId}/${this.code}/students`]: (this.studentsNow || []).length,
      }).catch(console.warn);
      this.emit({ type: 'ended' });
    }
  }

  // ----- student -----
  async openStudent(m) {
    const u = await anyUser();
    const code = String(m.code || '').replace(/\D/g, '');
    const meta = (await get(R(`lessons/${code}/meta`))).val();
    if (!meta || meta.endedAt) throw err(404, '課堂未開始或代碼錯誤', 'not-live');
    const b = (await get(R('books/' + meta.bookId))).val();
    if (!b) throw err(404, '這本書已被刪除');
    this.role = 'student'; this.code = code; this.uid = u.uid; this.name = String(m.name || '學生').slice(0, 30);
    const evRef = R(`lessons/${code}/events`);
    let lastKey = null;
    (await get(query(evRef, orderByKey(), limitToLast(1)))).forEach((c) => { lastKey = c.key; });
    const rawAnn = (await get(R('annotations/' + meta.bookId))).val();
    this.studentRef = R(`lessons/${code}/students/${u.uid}`);
    await set(this.studentRef, { name: this.name, page: meta.state?.page || 1, hand: false, online: true, joinedAt: Date.now() });
    this.markOnline();
    this.ready = true;
    this.emit({ type: 'opened', role: 'student', book: bookMeta(meta.bookId, b), ticket: 'fb', annotations: toPages(rawAnn), live: true, code, sessionId: code, startedAt: meta.startedAt, state: meta.state || { page: 1, mode: 'follow' }, me: { id: u.uid, name: this.name } });
    const q = lastKey ? query(evRef, orderByKey(), startAfter(lastKey)) : query(evRef, orderByKey());
    this.unsubs.push(onChildAdded(q, (c) => {
      const e = decEvent(c.val()); delete e.t;
      this.emit(e);
      if (e.type === 'ended') this.close();
    }));
  }
  markOnline() {
    if (!this.studentRef) return;
    onDisconnect(this.studentRef).update({ online: false }).catch(() => {});
    update(this.studentRef, { online: true }).catch(() => {});
  }

  send(m) {
    if (this.closed) return;
    if (!this.ready) { if (m.type !== 'laser' && m.type !== 'presence') this.queue.push(m); return; }
    if (this.role === 'teacher') this.teacherSend(m);
    else if (this.role === 'student' && this.studentRef) {
      if (m.type === 'presence') update(this.studentRef, { page: m.page }).catch(() => {});
      if (m.type === 'hand') update(this.studentRef, { hand: !!m.up }).catch(() => {});
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.flushSp();
    this.unsubs.forEach((f) => { try { f(); } catch {} });
    if (this.studentRef) update(this.studentRef, { online: false }).catch(() => {});
  }
}
