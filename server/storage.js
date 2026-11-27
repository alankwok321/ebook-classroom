// Storage adapter: local filesystem (development) or Google Cloud Storage (Cloud Run).
// GCS uses the JSON API with the Cloud Run metadata-server token, so no SDK is needed.
import fs from 'node:fs/promises';
import path from 'node:path';

export function createStorage() {
  const mode = process.env.STORAGE || (process.env.GCS_BUCKET ? 'gcs' : 'local');
  return mode === 'gcs' ? gcsStorage(process.env.GCS_BUCKET) : localStorage(process.env.DATA_DIR || './data');
}

function localStorage(root) {
  const full = (key) => {
    const p = path.resolve(root, key);
    if (!p.startsWith(path.resolve(root))) throw new Error('bad key');
    return p;
  };
  return {
    kind: 'local',
    async put(key, buf) {
      const p = full(key);
      await fs.mkdir(path.dirname(p), { recursive: true });
      const tmp = p + '.tmp' + process.pid;
      await fs.writeFile(tmp, buf);
      await fs.rename(tmp, p);
    },
    async get(key) {
      try { return await fs.readFile(full(key)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async del(key) {
      await fs.rm(full(key), { recursive: true, force: true });
    },
  };
}

function gcsStorage(bucket) {
  if (!bucket) throw new Error('GCS_BUCKET is required when STORAGE=gcs');
  let token = null, tokenExp = 0;
  async function auth() {
    if (token && Date.now() < tokenExp - 60_000) return token;
    const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' },
    });
    if (!r.ok) throw new Error('metadata token failed ' + r.status);
    const j = await r.json();
    token = j.access_token; tokenExp = Date.now() + j.expires_in * 1000;
    return token;
  }
  const base = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o`;
  return {
    kind: 'gcs',
    async put(key, buf, contentType = 'application/octet-stream') {
      const r = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + await auth(), 'Content-Type': contentType }, body: buf,
      });
      if (!r.ok) throw new Error('gcs put ' + r.status + ' ' + await r.text());
    },
    async get(key) {
      const r = await fetch(`${base}/${encodeURIComponent(key)}?alt=media`, { headers: { Authorization: 'Bearer ' + await auth() } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('gcs get ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    },
    async del(key) {
      // delete object, or every object under a prefix ending in '/'
      const names = [];
      if (key.endsWith('/')) {
        const r = await fetch(`${base}?prefix=${encodeURIComponent(key)}`, { headers: { Authorization: 'Bearer ' + await auth() } });
        const j = await r.json();
        for (const it of j.items || []) names.push(it.name);
      } else names.push(key);
      for (const n of names) {
        await fetch(`${base}/${encodeURIComponent(n)}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + await auth() } });
      }
    },
  };
}

export async function getJSON(store, key, fallback) {
  const b = await store.get(key);
  if (!b) return fallback;
  try { return JSON.parse(b.toString('utf8')); } catch { return fallback; }
}
export function putJSON(store, key, obj) {
  return store.put(key, Buffer.from(JSON.stringify(obj)), 'application/json');
}
