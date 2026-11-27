// Demo host page: owns the in-memory server and the two device frames.
import { createServer } from './server.js';

{
  const server = createServer();
  window.__demoServer = server;

  const mem = new Map();
  window.__mem_localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
  const store = (() => { try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); return localStorage; } catch { return window.__mem_localStorage; } })();
  // fresh start every visit: teacher signed in, student name filled in
  try { for (let i = store.length - 1; i >= 0; i--) { const k = store.key(i); if (k && k.startsWith('ebook.')) store.removeItem(k); } } catch {}
  store.setItem('ebook.token', server.TEACHER);
  store.setItem('ebook.name', '陳小明');
  store.setItem('ebook.spread', 'auto');

  const ft = document.getElementById('ft'), fs = document.getElementById('fs');
  const steps = [...document.querySelectorAll('#steps li')];
  const done = new Set();
  const mark = (k) => {
    done.add(k);
    let nowSet = false;
    for (const li of steps) {
      li.classList.toggle('done', done.has(li.dataset.k));
      const isNow = !nowSet && !done.has(li.dataset.k);
      li.classList.toggle('now', isNow);
      if (isNow) nowSet = true;
    }
  };
  mark('_');

  const main = document.getElementById('main');
  const tabs = [...document.querySelectorAll('.tabs button')];
  const show = (who) => { main.dataset.show = who; tabs.forEach((b) => b.classList.toggle('on', b.dataset.show === who)); };
  tabs.forEach((b) => b.addEventListener('click', () => show(b.dataset.show)));
  const narrow = () => matchMedia('(max-width:1000px)').matches;

  server.on((ev, data) => {
    if (ev === 'started') {
      mark('started');
      document.getElementById('code').classList.add('on');
      document.getElementById('codev').textContent = data.code.replace(/(\d{3})(\d{3})/, '$1 $2');
      try { const h = fs.contentWindow.location.hash; if (!h || h.startsWith('#/join') || h === '#/') fs.contentWindow.location.hash = '#/join/' + data.code; } catch {}
      if (narrow()) setTimeout(() => show('student'), 1200);
    }
    if (ev === 'joined') { mark('joined'); if (narrow()) setTimeout(() => show('teacher'), 1500); }
    if (ev === 'nav' && done.has('joined')) mark('nav');
    if (ev === 'drew' && done.has('joined')) mark('drew');
    if (ev === 'mode') mark('mode');
    if (ev === 'ended') { mark('ended'); document.getElementById('code').classList.remove('on'); if (narrow()) setTimeout(() => show('student'), 1200); }
  });

  document.getElementById('reset').addEventListener('click', () => location.reload());

  const SAMPLES = [
    { file: 'books/chinese.epub.json', name: 'chinese.epub', cover: 'books/chinese-cover.png', title: '中文 三年級上冊（示範 EPUB）' },
    { file: 'books/changshi.pdf', cover: 'books/changshi-cover.png', title: '常識 五年級上冊（示範 PDF）' },
  ];
  (async () => {
    for (const s of SAMPLES) {
      try {
        let buf;
        if (s.file.endsWith('.json')) { const { b64 } = await (await fetch(s.file)).json(); const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); buf = u.buffer; }
        else buf = await (await fetch(s.file)).arrayBuffer();
        const b = server.addBook(buf, s.name || s.file.split('/').pop(), s.title);
        const blob = await (await fetch(s.cover)).blob();
        server.setCover(b.id, URL.createObjectURL(blob));
      } catch (e) { console.warn('sample', s.file, e); }
    }
    ft.src = 'app.html#/library';
    fs.src = 'app.html#/join';
    ft.addEventListener('load', () => document.getElementById('ld1').remove(), { once: true });
  })();
}
