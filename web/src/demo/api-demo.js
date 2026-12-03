// Demo replacement for ../api.js: talks to the in-memory server in the parent page
// instead of HTTP/WebSocket. Same exports, so the app code is unchanged.
import { createServer } from './server.js';

function S() {
  try { if (window.parent !== window && window.parent.__demoServer) return window.parent.__demoServer; } catch {}
  return (window.__demoServer ||= createServer());
}
const LAT = 35; // simulated network latency (ms)

export const auth = {
  get token() { try { return localStorage.getItem('ebook.token') || ''; } catch { return ''; } },
  set token(v) { try { v ? localStorage.setItem('ebook.token', v) : localStorage.removeItem('ebook.token'); } catch {} },
};

export async function api(path, { method = 'GET', body, key } = {}) {
  await new Promise((r) => setTimeout(r, LAT));
  try { return S().http(method, path, body, key ?? auth.token); }
  catch (e) { throw Object.assign(new Error(e.message), { status: e.status }); }
}

export async function uploadBook(file, onProgress) {
  const buf = await file.arrayBuffer();
  onProgress?.(1);
  try { const b = S().addBook(buf, file.name); return { ...b }; }
  catch (e) { throw new Error(e.message); }
}

export async function fetchBookFile(bookId, key) {
  await new Promise((r) => setTimeout(r, LAT));
  let f;
  try { f = S().file(bookId, key); } catch (e) { throw new Error('無法下載書本'); }
  return new Uint8Array(f).slice().buffer; // copy into this frame's realm
}

export function clientId(scope) {
  const k = 'ebook.cid.' + scope + '.' + (window.name || 'x');
  try { let v = sessionStorage.getItem(k); if (!v) { v = Math.random().toString(36).slice(2); sessionStorage.setItem(k, v); } return v; }
  catch { return (window.__cid ||= Math.random().toString(36).slice(2)); }
}

export const coverUrl = (b) => S().coverUrl(b.id);

export class Live {
  constructor(hello, onMessage, onStatus) {
    this.hello = hello; this.onMessage = onMessage; this.onStatus = onStatus;
    this.queue = []; this.closed = false; this.ready = false;
    onStatus?.('connecting');
    this.conn = S().connect((m) => setTimeout(() => !this.closed && this.recv(m), LAT));
    setTimeout(() => !this.closed && this.conn.send(this.hello(false)), LAT);
  }
  recv(m) {
    if (m.type === 'pong') return;
    if (m.type === 'opened') {
      this.ready = true; this.onStatus?.('online');
      const q = this.queue; this.queue = [];
      this.onMessage(m);
      q.forEach((x) => this.conn.send(x));
      return;
    }
    this.onMessage(m);
  }
  send(m) { if (this.closed) return; if (this.ready) setTimeout(() => this.conn.send(m), LAT); else if (m.type !== 'laser' && m.type !== 'presence') this.queue.push(m); }
  close() { if (this.closed) return; this.closed = true; this.conn.close(); }
}

export const LOGIN = 'password';
export async function googleSignIn() { throw new Error('not available'); }
export async function signOutAll() { auth.token = ''; }
export * from '../legacy-classes.js';
