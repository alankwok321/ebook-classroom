// Firebase replacement for ../api.js. Same exports, so the reader and lesson screens are unchanged.
//  - Firebase Realtime Database: books list, teacher annotations, live lessons (state, students, event stream = recording)
//  - Firebase Auth: Google sign-in for teachers (allow-listed by email), anonymous sign-in for students
//  - Firebase Storage: the book files and covers (uploaded straight from the teacher's browser)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getDatabase, ref, get, set, update, push, remove, onValue, onChildAdded, query, orderByKey, startAfter, limitToLast, onDisconnect } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig } from './config.js';
import { uploadFile, deleteFile, sameOrigin } from './blob.js';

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
// everyone (teachers and students) signs in with Google; anonymous sign-in is not used
async function anyUser() {
  const u = await currentUser();
  if (!u || u.isAnonymous) throw err(401, '請先用 Google 帳戶登入', 'signin');
  return u;
}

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
  const gp = new GoogleAuthProvider(); gp.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(fa, gp);
  const key = emailKey(cred.user.email);
  let ok = false;
  try { ok = (await get(R('teacherEmails/' + key))).val() === true; } catch {}
  if (!ok) { try { ok = (await get(R('admins/' + key))).val() === true; } catch {} }
  if (!ok) { await signOut(fa); throw new Error(`${cred.user.email} 不是老師帳戶。請聯絡管理員加入。`); }
  set(R('teacherNames/' + key), { name: cred.user.displayName || cred.user.email, email: cred.user.email.toLowerCase() }).catch(() => {});
  auth.token = cred.user.uid;
  myRoles = null;
  return cred.user;
}
export async function studentSignIn() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(fa, p);
  return { name: cred.user.displayName || '', email: (cred.user.email || '').toLowerCase(), photo: cred.user.photoURL || '' };
}
export async function currentAccount() {
  const u = await currentUser();
  return u && !u.isAnonymous ? { uid: u.uid, name: u.displayName || '', email: (u.email || '').toLowerCase(), photo: u.photoURL || '' } : null;
}
export const STUDENT_GOOGLE = true;
// one sign-in for everyone: teachers/admins (by the teacher and admin lists) go to their classes, everyone else is a student
export const UNIFIED_LOGIN = true;
async function roleOf() {
  myRoles = null;
  const me = await getMe(); if (!me) return null;
  if (me.isTeacher) {
    set(R('teacherNames/' + me.key), { name: me.name, email: me.email }).catch(() => {});
    auth.token = me.uid;
  } else { auth.token = ''; await acceptInvites().catch(() => 0); }
  return { ...me, role: me.isTeacher ? 'teacher' : 'student' };
}
export async function signIn() {
  const gp = new GoogleAuthProvider(); gp.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(fa, gp);
  return roleOf();
}
export async function whoAmI() { return roleOf(); }
// ---- profile (any signed-in user): display name, and class number for students ----
export const PROFILE = true;
export async function myName() {
  const u = await currentUser(); if (!u) return '';
  const pf = (await get(R(`profiles/${u.uid}`)).catch(() => null))?.val() || {};
  return pf.name || u.displayName || (u.email || '').split('@')[0];
}
export const getProfile = wrap(async () => {
  const me = await getMe(); if (!me) throw err(401, '請先用 Google 帳戶登入', 'signin');
  // the classes this user is in: classes they teach (teachers) and classes they joined (students)
  const teach = [];
  if (me.isTeacher) {
    try { teach.push(...(await listClasses()).map((c) => ({ id: c.id, name: c.name }))); } catch {}
  }
  const joined = [];
  for (const cid of Object.keys((await get(R('studentClasses/' + me.uid)).catch(() => null))?.val() || {})) {
    try {
      if (!(await get(R(`classes/${cid}/students/${me.uid}`))).exists()) continue;
      joined.push({ id: cid, name: (await get(R(`classes/${cid}/name`))).val() || '班別' });
    } catch {}
  }
  return { ...me, role: me.isAdmin ? 'admin' : me.isTeacher ? 'teacher' : 'student', teach, joined };
});
export const saveProfile = wrap(async ({ name, classNo }) => {
  const me = await getMe(); if (!me) throw err(401, '請先用 Google 帳戶登入', 'signin');
  name = String(name || '').trim().slice(0, 30); classNo = String(classNo || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 6);
  if (!name) throw err(400, '請輸入名稱');
  await set(R('profiles/' + me.uid), { name, classNo, updatedAt: Date.now() });
  // keep the name the same in every class this user is in
  const cids = Object.keys((await get(R('studentClasses/' + me.uid)).catch(() => null))?.val() || {});
  for (const cid of cids) {
    try {
      if ((await get(R(`classes/${cid}/students/${me.uid}`))).exists()) await update(R(`classes/${cid}/students/${me.uid}`), { name, classNo });
    } catch (e) { console.warn('profile', cid, e); }
  }
  if (me.isTeacher) await set(R('teacherNames/' + me.key), { name, email: me.email }).catch(() => {});
  try { localStorage.setItem('ebook.name', name); } catch {}
  myRoles = null;
  return getMe();
});
export async function signOutAll() { auth.token = ''; myRoles = null; try { await signOut(fa); } catch {} }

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
        const classes = (await get(R('classes'))).val() || {};
        for (const [cid, c] of Object.entries(classes)) {
          if (!c.books?.[id]) continue;
          const u = { [`classes/${cid}/books/${id}`]: null, [`annotations/${cid}/${id}`]: null };
          if (c.live?.[id]) { u[`lessons/${c.live[id]}/meta/endedAt`] = Date.now(); u[`classes/${cid}/live/${id}`] = null; }
          await update(R(), u).catch((e) => console.warn('unassign', cid, e));
        }
        await update(R(), { ['books/' + id]: null });
        for (const p of [b.path, b.coverPath].filter(Boolean)) deleteFile(p);
        return { ok: true };
      }
      if (!sub && method === 'PATCH') { if (body?.title) await update(R('books/' + id), { title: String(body.title).slice(0, 120) }); return bookMeta(id, { ...b, title: body?.title || b.title }); }
      if (sub === 'cover' && method === 'PUT') {
        const res = await uploadFile(`covers/${id}.png`, body, { contentType: 'image/png' });
        await update(R('books/' + id), { coverUrl: res.url, coverPath: res.path });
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

export async function uploadBook(file, onProgress, classId) {
  const u = await teacherUser();
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const isPdf = String.fromCharCode(...head) === '%PDF-';
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  if (!isPdf && !isZip) throw new Error('只支援 PDF 或 EPUB 檔案');
  const format = isPdf ? 'pdf' : 'epub';
  const id = push(R('books')).key;
  const res = await uploadFile(`books/${id}.${format}`, file, { contentType: isPdf ? 'application/pdf' : 'application/epub+zip', onProgress });
  const book = { title: file.name.replace(/\.(pdf|epub)$/i, '').slice(0, 120), format, size: file.size, createdAt: Date.now(), url: res.url, path: res.path, owner: emailKey(u.email) };
  await set(R('books/' + id), book);
  if (classId) await set(R(`classes/${classId}/books/${id}`), true).catch((e) => console.warn('assign', e));
  return { ...bookMeta(id, book), createdAt: book.createdAt };
}

const fileCache = new Map();
export async function fetchBookFile(bookId) {
  if (fileCache.has(bookId)) return fileCache.get(bookId).slice(0);
  await anyUser();
  const b = (await get(R('books/' + bookId))).val();
  if (!b?.url) throw new Error('找不到書本檔案');
  const r = await fetch(sameOrigin(b.url));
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
    if (!m.classId) throw err(400, '請先在「我的班別」選擇班別，再開始上課或備課');
    this.role = 'teacher'; this.bookId = m.bookId; this.classId = m.classId; this.uid = u.uid;
    this.email = (u.email || '').toLowerCase(); this.teacherName = u.displayName || u.email;
    const b = (await get(R('books/' + m.bookId))).val();
    if (!b) throw err(404, '找不到書本');
    const cls = (await get(R('classes/' + m.classId))).val();
    if (!cls) throw err(404, '找不到班別');
    this.className = cls.name;
    const rawAnn = (await get(R(`annotations/${m.classId}/${m.bookId}`))).val();
    let code = cls.live?.[m.bookId] || null, meta = null;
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
    this.emit({ type: 'opened', role: 'teacher', className: cls.name, classCode: cls.joinCode || '', book: bookMeta(m.bookId, b), ticket: 'fb', annotations: toPages(rawAnn), live: !!code, code, sessionId: code, startedAt: meta?.startedAt, state: meta?.state || { page: 1, mode: 'free' }, students });
    const q = this.queue; this.queue = []; q.forEach((x) => this.send(x));
  }
  async createLesson(bookId, rawAnn) {
    // claim an unused 6-digit lesson code (the rules only allow writing a code that does not exist yet)
    let code = null;
    for (let i = 0; i < 20 && !code; i++) {
      const c = String(100000 + Math.floor(Math.random() * 900000));
      try { await set(R('lessonCodes/' + c), { classId: this.classId, at: Date.now() }); code = c; } catch {}
    }
    if (!code) throw err(500, '未能產生課堂代碼，請再試');
    const meta = { bookId, classId: this.classId, teacher: this.uid, teacherEmail: this.email, teacherName: this.teacherName, startedAt: Date.now(), state: { page: 1, mode: 'follow' } };
    await update(R(), {
      [`lessons/${code}/meta`]: meta,
      [`lessons/${code}/snapshot`]: rawAnn || null,
      [`classes/${this.classId}/live/${bookId}`]: code,
      [`classLessons/${this.classId}/${code}`]: { bookId, startedAt: meta.startedAt, teacherEmail: this.email, teacherName: this.teacherName, students: 0 },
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
    const A = `annotations/${this.classId}/${this.bookId}`;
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
    else if (m.type === 'view') {
      const v = { z: +(+m.z || 1).toFixed(3), x: +(+m.x || 0.5).toFixed(3), y: +(+m.y || 0.5).toFixed(3) };
      update(R(`${L}/meta/state`), { view: v }).catch(console.warn); this.event({ type: 'view', ...v });
    }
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
        [`classes/${this.classId}/live/${this.bookId}`]: null,
        [`classLessons/${this.classId}/${this.code}/endedAt`]: Date.now(),
        [`classLessons/${this.classId}/${this.code}/students`]: (this.studentsNow || []).length,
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
    const rawAnn = (await get(R(meta.classId ? `annotations/${meta.classId}/${meta.bookId}` : 'annotations/' + meta.bookId))).val();
    this.studentRef = R(`lessons/${code}/students/${u.uid}`);
    await set(this.studentRef, { name: this.name, email: (u.email || '').toLowerCase(), page: meta.state?.page || 1, hand: false, online: true, joinedAt: Date.now() });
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

// ---------------------------------------------------------------- roles, classes, records
let myRoles = null;
export async function getMe() {
  const u = await currentUser();
  if (!u || u.isAnonymous) return null;
  if (myRoles && myRoles.uid === u.uid) return myRoles;
  const key = emailKey(u.email);
  const [a, t, pf] = await Promise.all([get(R('admins/' + key)).then((s) => s.val() === true).catch(() => false), get(R('teacherEmails/' + key)).then((s) => s.val() === true).catch(() => false), get(R('profiles/' + u.uid)).then((s) => s.val() || {}).catch(() => ({}))]);
  myRoles = { uid: u.uid, key, email: (u.email || '').toLowerCase(), name: pf.name || u.displayName || u.email, classNo: pf.classNo || '', googleName: u.displayName || '', photo: u.photoURL || '', isAdmin: a, isTeacher: a || t };
  return myRoles;
}
const keyToEmail = (k) => k.replace(/,/g, '.');
const needAdmin = async () => { const me = await getMe(); if (!me?.isAdmin) throw err(403, '只限管理員'); return me; };
// (a hoisted function, so exports anywhere in this file can use it)
function wrap(fn) { return async (...a) => { try { return await fn(...a); } catch (e) { if (e.status) throw e; if (/permission/i.test(e.message || '')) throw err(403, '沒有權限'); throw err(500, e.message || '發生錯誤'); } }; }

export const listClasses = wrap(async ({ all = false } = {}) => {
  const me = await getMe(); if (!me?.isTeacher) throw err(401, '請先登入');
  const raw = (await get(R('classes'))).val() || {};
  return Object.entries(raw).map(([id, c]) => ({ id, name: c.name || '未命名班別', createdAt: c.createdAt || 0, teachers: Object.keys(c.teachers || {}).map(keyToEmail), books: Object.keys(c.books || {}), live: c.live || {}, joinCode: c.joinCode || '', createdBy: c.createdBy ? keyToEmail(c.createdBy) : '',
      students: Object.entries(c.students || {}).map(([uid, s]) => ({ uid, name: s.name || '學生', email: s.email || '', joinedAt: s.joinedAt || 0, byInvite: s.code === 'invite', classNo: s.classNo || '' })).sort((a, b) => (a.classNo && b.classNo ? (+a.classNo || 0) - (+b.classNo || 0) || a.classNo.localeCompare(b.classNo) : a.classNo ? -1 : b.classNo ? 1 : 0) || a.name.localeCompare(b.name, 'zh-Hant')), invites: Object.values(c.invites || {}).map((v) => ({ email: v.email, at: v.at || 0 })).sort((a, b) => a.email.localeCompare(b.email)) }))
    .filter((c) => (all && me.isAdmin) || c.teachers.includes(me.email))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
});
export const listAllBooks = wrap(async () => {
  const me = await getMe(); if (!me?.isTeacher) throw err(401, '請先登入');
  const all = (await get(R('books'))).val() || {};
  return Object.fromEntries(Object.entries(all).map(([id, b]) => [id, { ...bookMeta(id, b), createdAt: b.createdAt, hasCover: !!b.coverUrl, coverUrl: b.coverUrl || '', owner: b.owner ? keyToEmail(b.owner) : '' }]));
});
async function freeClassCode() {
  for (let i = 0; i < 30; i++) { const c = String(100000 + Math.floor(Math.random() * 900000)); if (!(await get(R('classCodes/' + c))).exists()) return c; }
  throw err(500, '未能產生班別代碼，請再試');
}
export const saveClass = wrap(async (id, { name }) => {
  if (!id) await needAdmin(); // renaming: admins, or a teacher of the class (database rules)
  const cid = id || push(R('classes')).key;
  if (id) await update(R('classes/' + cid), { name: String(name).slice(0, 60) });
  else {
    const code = await freeClassCode();
    await set(R('classes/' + cid), { name: String(name).slice(0, 60), createdAt: Date.now(), joinCode: code });
    await set(R('classCodes/' + code), cid);
  }
  return cid;
});
// new class code (also used for older classes that have none); the old code stops working
export const resetClassCode = wrap(async (cid) => {
  const old = (await get(R(`classes/${cid}/joinCode`))).val();
  const code = await freeClassCode();
  await set(R('classCodes/' + code), cid);
  await set(R(`classes/${cid}/joinCode`), code);
  if (old) await remove(R('classCodes/' + old)).catch(() => {});
  return code;
});
export const removeStudent = wrap(async (cid, uid) => { await remove(R(`classes/${cid}/students/${uid}`)); });
// add students by their Google email, like Google Classroom: they are in the class the next time they sign in
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const INVITES = true;
export function parseEmails(text) {
  const all = String(text || '').toLowerCase().split(/[\s,;，；、]+/).map((x) => x.replace(/^<|>$/g, '')).filter(Boolean);
  return { ok: [...new Set(all.filter((x) => EMAIL_RE.test(x)))], bad: all.filter((x) => !EMAIL_RE.test(x)) };
}
export const inviteStudents = wrap(async (cid, emails) => {
  const u = {}, now = Date.now();
  for (const e of emails.slice(0, 200)) { const k = emailKey(e); u[`classes/${cid}/invites/${k}`] = { email: e, at: now }; u[`studentInvites/${k}/${cid}`] = true; }
  if (Object.keys(u).length) await update(R(), u);
  return emails.length;
});
export const removeInvite = wrap(async (cid, email) => {
  const k = emailKey(email);
  await update(R(), { [`classes/${cid}/invites/${k}`]: null, [`studentInvites/${k}/${cid}`]: null });
});
// called when a student signs in: join every class a teacher added them to
export async function acceptInvites() {
  const u = await currentUser(); if (!u || u.isAnonymous || !u.email) return 0;
  const k = emailKey(u.email);
  let cids = [];
  try { cids = Object.keys((await get(R('studentInvites/' + k))).val() || {}); } catch { return 0; }
  let n = 0;
  for (const cid of cids) {
    try {
      const mine = R(`classes/${cid}/students/${u.uid}`);
      if (!(await get(mine).catch(() => null))?.exists()) {
        const pf = (await get(R(`profiles/${u.uid}`)).catch(() => null))?.val() || {};
        await set(mine, { name: (pf.name || u.displayName || u.email.split('@')[0]).slice(0, 30), email: u.email.toLowerCase(), code: 'invite', classNo: pf.classNo || '', joinedAt: Date.now() });
        n++;
      }
      await set(R(`studentClasses/${u.uid}/${cid}`), true);
      await update(R(), { [`classes/${cid}/invites/${k}`]: null, [`studentInvites/${k}/${cid}`]: null });
    } catch (e) { console.warn('invite', cid, e); }
  }
  return n;
}
// teachers (and admins) can create their own classes; they are added as the class teacher
export const createMyClass = wrap(async (name) => {
  const me = await getMe(); if (!me?.isTeacher) throw err(401, '請先登入');
  name = String(name || '').trim().slice(0, 60); if (!name) throw err(400, '請輸入班別名稱');
  const key = emailKey(me.email);
  const cid = push(R('classes')).key;
  const code = await freeClassCode();
  await set(R('classes/' + cid), { name, createdAt: Date.now(), joinCode: code, createdBy: key, teachers: { [key]: true } });
  await set(R('classCodes/' + code), cid);
  return cid;
});
export const CAN_CREATE_CLASS = true;
// admins can delete any class; a teacher only a class they created (database rules)
export const deleteClass = wrap(async (id) => {
  const code = (await get(R(`classes/${id}/joinCode`))).val();
  await update(R(), { ['classes/' + id]: null, ['annotations/' + id]: null, ...(code ? { ['classCodes/' + code]: null } : {}) });
});
export const setClassTeacher = wrap(async (classId, email, on) => { await needAdmin(); await set(R(`classes/${classId}/teachers/${emailKey(email)}`), on ? true : null); });
// the teacher's own book order (one list, used by 我的書櫃 and every class shelf)
export const getShelfOrder = wrap(async () => {
  const me = await getMe(); if (!me?.isTeacher) return [];
  const v = (await get(R('teacherShelf/' + me.key + '/order')).catch(() => null))?.val();
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
});
export const saveShelfOrder = wrap(async (ids) => {
  const me = await getMe(); if (!me?.isTeacher) throw err(401, '請先登入');
  await set(R('teacherShelf/' + me.key + '/order'), ids.slice(0, 2000));
});
export const MY_SHELF = true;
export const setClassBook = wrap(async (classId, bookId, on) => { await set(R(`classes/${classId}/books/${bookId}`), on ? true : null); });

export const listTeachers = wrap(async () => {
  await needAdmin();
  const [t, a, n] = await Promise.all(['teacherEmails', 'admins', 'teacherNames'].map((p) => get(R(p)).then((s) => s.val() || {})));
  const keys = [...new Set([...Object.keys(t), ...Object.keys(a)])];
  return keys.map((k) => ({ email: keyToEmail(k), name: n[k]?.name || '', isAdmin: a[k] === true, isTeacher: t[k] === true || a[k] === true, signedIn: !!n[k] })).sort((x, y) => x.email.localeCompare(y.email));
});
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const addTeacher = wrap(async (email, { admin = false } = {}) => {
  await needAdmin();
  const e = String(email || '').trim().toLowerCase(); if (!validEmail(e)) throw err(400, '電郵格式不正確');
  const u = { ['teacherEmails/' + emailKey(e)]: true }; if (admin) u['admins/' + emailKey(e)] = true;
  await update(R(), u);
});
export const removeTeacher = wrap(async (email) => {
  const me = await needAdmin(); const k = emailKey(email);
  if (k === me.key) throw err(400, '不能移除自己');
  const classes = (await get(R('classes'))).val() || {};
  const u = { ['teacherEmails/' + k]: null, ['admins/' + k]: null };
  for (const cid of Object.keys(classes)) if (classes[cid].teachers?.[k]) u[`classes/${cid}/teachers/${k}`] = null;
  await update(R(), u);
});
export const setAdmin = wrap(async (email, on) => {
  const me = await needAdmin(); const k = emailKey(email);
  if (k === me.key && !on) throw err(400, '不能取消自己的管理員身份');
  await update(R(), { ['admins/' + k]: on ? true : null, ['teacherEmails/' + k]: true });
});

export const listRecords = wrap(async () => {
  const me = await getMe(); if (!me?.isTeacher) throw err(401, '請先登入');
  const classes = await listClasses({ all: true });
  const books = await listAllBooks();
  const out = [];
  await Promise.all(classes.map(async (c) => {
    const recs = (await get(R('classLessons/' + c.id)).catch(() => null))?.val() || {};
    for (const [code, r] of Object.entries(recs)) out.push({ code, classId: c.id, className: c.name, bookId: r.bookId, bookTitle: books[r.bookId]?.title || '（已刪除的書本）', teacherEmail: r.teacherEmail || '', teacherName: r.teacherName || r.teacherEmail || '', startedAt: r.startedAt, endedAt: r.endedAt || null, students: r.students || 0, live: !r.endedAt && c.live?.[r.bookId] === code });
  }));
  return out.sort((a, b) => b.startedAt - a.startedAt);
});
export const lessonStudents = wrap(async (code) => {
  await getMe();
  const s = (await get(R(`lessons/${code}/students`))).val() || {};
  return Object.values(s).map((x) => ({ name: x.name || '學生', joinedAt: x.joinedAt || 0, page: x.page || 1, online: !!x.online })).sort((a, b) => a.joinedAt - b.joinedAt);
});
export const deleteRecord = wrap(async (rec) => { await update(R(), { ['lessons/' + rec.code]: null, [`classLessons/${rec.classId}/${rec.code}`]: null }); });
export const CLASSES = true;

// ---------------------------------------------------------------- students: join a class once, then see all its lessons
export const CLASS_CODES = true;
export const joinClass = wrap(async (code, name) => {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) throw err(400, '請輸入 6 位數字的班別代碼');
  const u = await anyUser();
  const pf = (await get(R(`profiles/${u.uid}`)).catch(() => null))?.val() || {};
  const nm = String(name || pf.name || u.displayName || (u.email || '').split('@')[0] || '學生').trim().slice(0, 30);
  let cid = null;
  try { cid = (await get(R('classCodes/' + c))).val(); } catch {}
  if (!cid) throw err(404, '找不到這個班別代碼，請向老師確認');
  await set(R(`classes/${cid}/students/${u.uid}`), { name: nm, email: (u.email || '').toLowerCase(), code: c, classNo: pf.classNo || '', joinedAt: Date.now() });
  await set(R(`studentClasses/${u.uid}/${cid}`), true);
  try { localStorage.setItem('ebook.name', nm); } catch {}
  return cid;
});
export async function hasStudentClasses() {
  const u = await currentUser(); if (!u || u.isAnonymous) return false;
  try {
    const ids = Object.keys((await get(R('studentClasses/' + u.uid))).val() || {});
    for (const cid of ids) if ((await get(R(`classes/${cid}/students/${u.uid}`)).catch(() => null))?.exists()) return true;
    return false;
  } catch { return false; }
}
export const myStudentClasses = wrap(async () => {
  const u = await currentUser(); if (!u || u.isAnonymous) return [];
  await acceptInvites().catch(() => 0);
  const ids = Object.keys((await get(R('studentClasses/' + u.uid))).val() || {});
  const out = [];
  for (const cid of ids) {
    const me = (await get(R(`classes/${cid}/students/${u.uid}`)).catch(() => null))?.val();
    if (!me) { remove(R(`studentClasses/${u.uid}/${cid}`)).catch(() => {}); continue; } // removed by the teacher: tidy the index
    const [name, recs] = await Promise.all([get(R(`classes/${cid}/name`)).then((s) => s.val()), get(R('classLessons/' + cid)).then((s) => s.val() || {})]);
    const lessons = [];
    for (const [code, r] of Object.entries(recs)) lessons.push({ code, bookId: r.bookId, teacherName: r.teacherName || '', startedAt: r.startedAt, endedAt: r.endedAt || null });
    const metas = {};
    await Promise.all([...new Set(lessons.map((l) => l.bookId))].map(async (bid) => {
      const b = (await get(R(`books/${bid}`)).catch(() => null))?.val();
      metas[bid] = b ? { title: b.title || '電子書', coverUrl: b.coverUrl || '', format: b.format || '' } : { title: '（已刪除的書本）', coverUrl: '', format: '' };
    }));
    lessons.forEach((l) => { l.bookTitle = metas[l.bookId].title; l.bookCover = metas[l.bookId].coverUrl; l.bookFormat = metas[l.bookId].format; });
    lessons.sort((a, b) => b.startedAt - a.startedAt);
    out.push({ id: cid, name: name || '班別', myName: me.name, lessons });
  }
  return out;
});
// live lessons of a class, updated in real time: cb({ [bookId]: lessonCode })
export function watchClassLive(cid, cb) { return onValue(R(`classes/${cid}/live`), (s) => cb(s.val() || {}), () => cb({})); }
export const leaveClass = wrap(async (cid) => {
  const u = await currentUser(); if (!u) return;
  await remove(R(`classes/${cid}/students/${u.uid}`)).catch(() => {});
  await remove(R(`studentClasses/${u.uid}/${cid}`));
});
export const bookTitle = async (bid) => (await get(R(`books/${bid}/title`)).catch(() => null))?.val() || '';
