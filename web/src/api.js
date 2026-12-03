// HTTP + WebSocket helpers
export const auth = {
  get token() { try { return localStorage.getItem('ebook.token') || ''; } catch { return ''; } },
  set token(v) { try { v ? localStorage.setItem('ebook.token', v) : localStorage.removeItem('ebook.token'); } catch {} },
};

export async function api(path, { method = 'GET', body, headers = {}, key } = {}) {
  const k = key ?? auth.token;
  const r = await fetch('/api' + path, {
    method,
    headers: { ...(k ? { Authorization: 'Bearer ' + k } : {}), ...(body && !(body instanceof Blob) && !(body instanceof ArrayBuffer) ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body && !(body instanceof Blob) && !(body instanceof ArrayBuffer) ? JSON.stringify(body) : body,
  });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) throw Object.assign(new Error(j?.error || '發生錯誤 (' + r.status + ')'), { status: r.status });
  return j;
}

export function uploadBook(file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/books');
    x.setRequestHeader('Authorization', 'Bearer ' + auth.token);
    x.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(j) : reject(new Error(j?.error || '上載失敗')); };
    x.onerror = () => reject(new Error('網絡錯誤，上載失敗'));
    x.send(file);
  });
}

const fileCache = new Map();
export async function fetchBookFile(bookId, key) {
  const ck = bookId;
  if (fileCache.has(ck)) return fileCache.get(ck).slice(0);
  const r = await fetch(`/api/books/${bookId}/file?k=${encodeURIComponent(key)}`);
  if (!r.ok) throw new Error('無法下載書本 (' + r.status + ')');
  const buf = await r.arrayBuffer();
  fileCache.clear(); fileCache.set(ck, buf);
  return buf.slice(0);
}

export function clientId(scope) {
  const k = 'ebook.cid.' + scope;
  try {
    let v = localStorage.getItem(k);
    if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(k, v); }
    return v;
  } catch { return Math.random().toString(36).slice(2); }
}

// Live connection with automatic reconnect. `hello()` returns the message sent on every (re)connect.
export class Live {
  constructor(hello, onMessage, onStatus) {
    this.hello = hello; this.onMessage = onMessage; this.onStatus = onStatus;
    this.queue = []; this.closed = false; this.retry = 0; this.ready = false;
    this.connect();
    this.pinger = setInterval(() => this.ready && this.raw({ type: 'ping' }), 20000);
  }
  connect() {
    if (this.closed) return;
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    this.ws = ws; this.ready = false;
    this.onStatus?.('connecting');
    ws.onopen = () => { this.retry = 0; this.raw(this.hello(this.everOpened)); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'pong') return;
      if (m.type === 'opened') {
        this.ready = true; this.everOpened = true; this.onStatus?.('online');
        const q = this.queue; this.queue = [];
        this.onMessage(m);
        q.forEach((x) => this.raw(x));
        return;
      }
      this.onMessage(m);
    };
    ws.onclose = () => {
      this.ready = false;
      if (this.closed) return;
      this.onStatus?.('offline');
      const wait = Math.min(8000, 400 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => {};
  }
  raw(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  send(m) {
    if (this.ready && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
    else if (m.type !== 'laser' && m.type !== 'presence') { this.queue.push(m); if (this.queue.length > 5000) this.queue.shift(); }
  }
  close() { this.closed = true; clearTimeout(this.timer); clearInterval(this.pinger); try { this.ws?.close(); } catch {} }
}

export const coverUrl = (b) => `/api/books/${b.id}/cover?k=${auth.token}`;

export const LOGIN = 'password';
export async function googleSignIn() { throw new Error('not available'); }
export async function signOutAll() { auth.token = ''; }
export * from './legacy-classes.js';
