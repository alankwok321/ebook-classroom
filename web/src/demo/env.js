// The demo runs inside a sandboxed frame where confirm/alert/prompt are refused
// and storage may throw. Provide safe stand-ins so the unchanged app code works.
window.confirm = () => true;
window.alert = (m) => console.info('[alert]', m);
window.prompt = (_m, d) => d ?? null;

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
for (const name of ['localStorage', 'sessionStorage']) {
  let ok = false;
  try { const s = window[name]; s.setItem('__t', '1'); s.removeItem('__t'); ok = true; } catch {}
  if (!ok) {
    let shared = null;
    try { shared = window.parent !== window && window.parent['__mem_' + name]; } catch {}
    try { Object.defineProperty(window, name, { value: name === 'localStorage' && shared ? shared : memStore(), configurable: true }); } catch {}
  }
}
