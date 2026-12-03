// In-browser stand-in for server/index.js, used only by the interactive demo.
// Same message protocol and rules, but state lives in memory in the parent page.
const TEACHER = 'demo-teacher-token';
const ticketFor = (id) => 'ticket-' + id;
const newId = () => Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-6);
const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const DRAW = new Set(['sb', 'sp', 'se', 'erase', 'clear', 'restore']);

function applyDraw(ann, m) {
  const arr = (p) => (ann.pages[p] ||= []);
  switch (m.type) {
    case 'sb': if (!m.stroke?.id) return false; arr(m.page).push({ ...m.stroke, pts: [...(m.stroke.pts || [])] }); return true;
    case 'sp': {
      const s = (ann.pages[m.page] || []).find((x) => x.id === m.id); if (!s) return false;
      if (s.tool === 'line' || s.tool === 'rect') s.pts = [s.pts[0], m.pts[m.pts.length - 1] || s.pts[0]]; else s.pts.push(...m.pts);
      return true;
    }
    case 'se': return true;
    case 'erase': { const ids = new Set(m.ids || []); if (ann.pages[m.page]) ann.pages[m.page] = ann.pages[m.page].filter((s) => !ids.has(s.id)); return true; }
    case 'clear': delete ann.pages[m.page]; return true;
    case 'restore': { const a = arr(m.page); const have = new Set(a.map((s) => s.id)); for (const s of m.strokes || []) if (!have.has(s.id)) a.push(s); return true; }
  }
  return false;
}

export function createServer() {
  const books = [];        // { id, title, format, size, createdAt, hasCover }
  const files = new Map(); // id -> ArrayBuffer
  const covers = new Map();// id -> blob url
  const ann = new Map();   // id -> { pages }
  const sessions = new Map(), byCode = new Map(), codes = new Map(); // code -> {sessionId, bookId}
  const recs = new Map();  // bookId -> [rec]
  const conns = new Set();
  const listeners = new Set();
  const emit = (ev, data) => listeners.forEach((f) => f(ev, data));
  const getAnn = (id) => { if (!ann.has(id)) ann.set(id, { pages: {} }); return ann.get(id); };
  const meta = (b) => ({ id: b.id, title: b.title, format: b.format, size: b.size });
  const err = (status, message) => Object.assign(new Error(message), { status });

  function addBook(buf, name, title) {
    const u8 = new Uint8Array(buf);
    const isPdf = String.fromCharCode(...u8.slice(0, 5)) === '%PDF-';
    const isZip = u8[0] === 0x50 && u8[1] === 0x4b;
    if (!isPdf && !isZip) throw err(400, '只支援 PDF 或 EPUB 檔案');
    const b = { id: newId(), title: title || name.replace(/\.(pdf|epub)$/i, ''), format: isPdf ? 'pdf' : 'epub', size: buf.byteLength, createdAt: Date.now(), hasCover: false };
    files.set(b.id, buf); books.unshift(b);
    return b;
  }

  // ----- live sessions -----
  function send(c, m) { c.deliver(clone(m)); }
  function broadcast(s, m, except) {
    for (const t of s.teachers) if (t !== except) send(t, m);
    for (const st of s.students.values()) for (const c of st.conns) if (c !== except) send(c, m);
  }
  const studentList = (s) => [...s.students.values()].map((st) => ({ id: st.id, name: st.name, page: st.page, hand: st.hand, online: st.conns.size > 0 }));
  const notifyTeachers = (s) => { const m = { type: 'students', list: studentList(s) }; s.teachers.forEach((t) => send(t, m)); emit('students', m.list); };
  function newCode() { for (;;) { const c = String(100000 + Math.floor(Math.random() * 900000)); if (!codes.has(c)) return c; } }
  function startSession(b) {
    if (sessions.has(b.id)) return sessions.get(b.id);
    const s = { id: newId(), code: newCode(), bookId: b.id, startedAt: Date.now(), state: { page: 1, mode: 'follow' }, teachers: new Set(), students: new Map(), snapshot: clone(getAnn(b.id)), events: [] };
    sessions.set(b.id, s); byCode.set(s.code, s); codes.set(s.code, { sessionId: s.id, bookId: b.id });
    const list = recs.get(b.id) || []; recs.set(b.id, list);
    s.rec = { id: s.id, bookId: b.id, code: s.code, startedAt: s.startedAt, endedAt: null, snapshot: s.snapshot, events: s.events, initialState: { page: 1, mode: 'follow' } };
    list.unshift(s.rec);
    emit('started', { code: s.code, bookId: b.id, title: b.title });
    return s;
  }
  function record(s, m) { const e = { ...m, t: Date.now() - s.startedAt }; delete e.clientId; s.events.push(e); }
  function endSession(s) {
    if (!sessions.has(s.bookId)) return;
    s.endedAt = s.rec.endedAt = Date.now(); s.rec.students = s.students.size;
    sessions.delete(s.bookId); byCode.delete(s.code);
    broadcast(s, { type: 'ended' });
    emit('ended', { code: s.code });
  }

  function onMessage(c, m) {
    if (m.type === 'ping') return send(c, { type: 'pong' });
    if (m.type === 'teacher-open') {
      if (m.token !== TEACHER) return send(c, { type: 'error', error: '請重新登入', fatal: true });
      const b = books.find((x) => x.id === m.bookId); if (!b) return send(c, { type: 'error', error: '找不到書本', fatal: true });
      c.role = 'teacher'; c.bookId = b.id;
      let s = sessions.get(b.id);
      if (m.live && !s) s = startSession(b);
      if (s && (m.live || m.resume)) { c.session = s; s.teachers.add(c); }
      const live = c.session || null;
      return send(c, { type: 'opened', role: 'teacher', book: meta(b), ticket: ticketFor(b.id), annotations: getAnn(b.id), live: !!live, code: live?.code, sessionId: live?.id, startedAt: live?.startedAt, state: live?.state || { page: 1, mode: 'free' }, students: live ? studentList(live) : [] });
    }
    if (m.type === 'join') {
      const s = byCode.get(String(m.code || '').replace(/\D/g, ''));
      if (!s) return send(c, { type: 'error', error: '課堂未開始或代碼錯誤', fatal: true, code: 'not-live' });
      const cid = String(m.clientId || newId());
      let st = s.students.get(cid);
      if (!st) { st = { id: cid, name: '', page: s.state.page, hand: false, conns: new Set() }; s.students.set(cid, st); }
      st.name = String(m.name || '學生').slice(0, 30); st.conns.add(c);
      c.role = 'student'; c.session = s; c.student = st;
      const b = books.find((x) => x.id === s.bookId);
      send(c, { type: 'opened', role: 'student', book: meta(b), ticket: ticketFor(b.id), annotations: getAnn(b.id), live: true, code: s.code, sessionId: s.id, startedAt: s.startedAt, state: s.state, me: { id: st.id, name: st.name } });
      emit('joined', { name: st.name });
      return notifyTeachers(s);
    }
    if (c.role === 'student') {
      const s = c.session; if (!s || !sessions.has(s.bookId)) return;
      if (m.type === 'presence') { c.student.page = m.page; notifyTeachers(s); }
      if (m.type === 'hand') { c.student.hand = !!m.up; notifyTeachers(s); }
      return;
    }
    if (c.role !== 'teacher') return;
    const s = c.session && sessions.has(c.bookId) ? c.session : null;
    if (DRAW.has(m.type)) {
      if (!applyDraw(getAnn(c.bookId), m)) return;
      if (m.type === 'sb') emit('drew', {});
      if (s) { broadcast(s, m, c); record(s, m); }
      return;
    }
    if (!s) return;
    if (m.type === 'nav') { s.state.page = m.page; broadcast(s, { type: 'nav', page: m.page }, c); record(s, { type: 'nav', page: m.page }); emit('nav', m.page); }
    else if (m.type === 'mode') { s.state.mode = m.mode; broadcast(s, { type: 'mode', mode: m.mode, page: s.state.page }, c); record(s, { type: 'mode', mode: m.mode }); emit('mode', m.mode); }
    else if (m.type === 'view') { const e = { type: 'view', z: m.z, x: m.x, y: m.y }; s.state.view = { z: m.z, x: m.x, y: m.y }; broadcast(s, e, c); record(s, e); }
    else if (m.type === 'laser') { const e = { type: 'laser', page: m.page, x: m.x, y: m.y }; broadcast(s, e, c); record(s, e); }
    else if (m.type === 'laseroff') { broadcast(s, { type: 'laseroff' }, c); record(s, { type: 'laseroff' }); }
    else if (m.type === 'lower-hands') { for (const st of s.students.values()) st.hand = false; broadcast(s, { type: 'hands-lowered' }); notifyTeachers(s); }
    else if (m.type === 'end') endSession(s);
  }

  // ----- "HTTP" -----
  function http(method, path, body, key) {
    const parts = path.split('?')[0].split('/').filter(Boolean);
    const isT = key === TEACHER;
    const canRead = (id) => isT || key === ticketFor(id);
    if (parts[0] === 'login') { emit('login', {}); return { token: TEACHER }; }
    if (parts[0] === 'code') {
      const code = parts[1].replace(/\D/g, ''); const info = codes.get(code);
      if (!info) throw err(404, '找不到這個課堂代碼');
      const b = books.find((x) => x.id === info.bookId); if (!b) throw err(404, '這本書已被刪除');
      return { live: byCode.has(code), code, sessionId: info.sessionId, book: meta(b), ticket: ticketFor(b.id) };
    }
    if (parts[0] === 'books') {
      if (!parts[1]) { if (!isT) throw err(401, '請先登入'); return books.map((b) => ({ ...meta(b), createdAt: b.createdAt, hasCover: b.hasCover, live: sessions.get(b.id)?.code || null })); }
      const b = books.find((x) => x.id === parts[1]); if (!b) throw err(404, '找不到書本');
      const sub = parts[2];
      if (!sub && method === 'DELETE') { const s = sessions.get(b.id); if (s) endSession(s); books.splice(books.indexOf(b), 1); files.delete(b.id); return { ok: true }; }
      if (!sub && method === 'PATCH') { if (body?.title) b.title = String(body.title).slice(0, 120); return meta(b); }
      if (sub === 'cover' && method === 'PUT') { covers.set(b.id, URL.createObjectURL(body)); b.hasCover = true; return { ok: true }; }
      if (sub === 'annotations') { if (!canRead(b.id)) throw err(403, '沒有權限'); return clone(getAnn(b.id)); }
      if (sub === 'recordings') {
        const list = recs.get(b.id) || [];
        if (parts[3] && method === 'DELETE') { recs.set(b.id, list.filter((r) => r.id !== parts[3])); return { ok: true }; }
        return list.map((r) => ({ id: r.id, code: r.code, startedAt: r.startedAt, endedAt: r.endedAt, events: r.events.length, students: r.students ?? sessions.get(b.id)?.students.size ?? 0 }));
      }
    }
    if (parts[0] === 'recordings') {
      if (!canRead(parts[1])) throw err(403, '沒有權限');
      const r = (recs.get(parts[1]) || []).find((x) => x.id === parts[2]);
      if (!r) throw err(404, '找不到課堂記錄');
      return clone(r);
    }
    throw err(404, 'not found');
  }

  return {
    TEACHER,
    on: (f) => { listeners.add(f); return () => listeners.delete(f); },
    addBook, books,
    coverUrl: (id) => covers.get(id) || '',
    setCover: (id, url) => { const b = books.find((x) => x.id === id); if (b) { covers.set(id, url); b.hasCover = true; } },
    http: (method, path, body, key) => clone(http(method, path, body, key)),
    file: (id, key) => { if (!(key === TEACHER || key === ticketFor(id))) throw err(403, '沒有權限'); const f = files.get(id); if (!f) throw err(404, '檔案不存在'); return f; },
    connect(deliver) {
      const c = { deliver, role: null, session: null };
      conns.add(c);
      return {
        send: (m) => onMessage(c, clone(m)),
        close() {
          conns.delete(c);
          const s = c.session; if (!s) return;
          if (c.role === 'teacher') s.teachers.delete(c);
          else if (c.student) { c.student.conns.delete(c); notifyTeachers(s); }
        },
      };
    },
    activeCode: () => [...byCode.keys()][0] || null,
  };
}
