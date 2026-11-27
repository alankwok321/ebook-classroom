import JSZip from 'jszip';

// EPUB PageSource.
// - Fixed-layout (pre-paginated) EPUB: one spine item = one page, rendered at its own viewport.
// - Reflowable EPUB: laid out in a fixed virtual page (VW x VH) using CSS columns, then scaled.
//   Because every device lays out the same virtual page, page numbers match between teacher and
//   students, so "go to page 12" and annotation positions line up.
export const VW = 640, VH = 900;
const MIME = { xhtml: 'application/xhtml+xml', html: 'text/html', htm: 'text/html', css: 'text/css', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', mp3: 'audio/mpeg', mp4: 'video/mp4', m4a: 'audio/mp4' };

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
function resolve(base, href) {
  if (!href || /^(data:|blob:|https?:|mailto:|#)/i.test(href)) return null;
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0]);
  const parts = (dirOf(base) + clean).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}

export async function openEpub(data, onProgress, opts = {}) {
  const zip = await JSZip.loadAsync(data);
  const file = (p) => zip.file(p) || zip.file(Object.keys(zip.files).find((k) => k.toLowerCase() === p.toLowerCase()) || '\0');
  const text = async (p) => { const f = file(p); return f ? f.async('string') : null; };
  const xml = (s, type = 'application/xml') => new DOMParser().parseFromString(s, type);

  const container = xml(await text('META-INF/container.xml'));
  const opfPath = container.querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB 格式錯誤（找不到 OPF）');
  const opf = xml(await text(opfPath));
  const manifest = new Map();
  for (const it of opf.querySelectorAll('manifest > item')) {
    manifest.set(it.getAttribute('id'), { href: resolve(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type'), props: it.getAttribute('properties') || '' });
  }
  const metaProp = (name) => [...opf.querySelectorAll('metadata > meta')].find((m) => m.getAttribute('property') === name)?.textContent?.trim();
  const globalFixed = metaProp('rendition:layout') === 'pre-paginated';
  let globalViewport = parseViewport(metaProp('rendition:viewport') || '');
  const spine = [];
  for (const ir of opf.querySelectorAll('spine > itemref')) {
    const m = manifest.get(ir.getAttribute('idref'));
    if (!m || ir.getAttribute('linear') === 'no') continue;
    const props = ir.getAttribute('properties') || '';
    const fixed = props.includes('rendition:layout-pre-paginated') || (globalFixed && !props.includes('rendition:layout-reflowable'));
    spine.push({ href: m.href, fixed });
  }
  if (!spine.length) throw new Error('EPUB 沒有內容');

  // ---- resources as blob URLs, with url() rewriting inside CSS ----
  const urls = new Map();
  const blobs = [];
  async function urlFor(p) {
    if (urls.has(p)) return urls.get(p);
    const pr = (async () => {
      const f = file(p); if (!f) return '';
      const ext = p.split('.').pop().toLowerCase();
      let blob;
      if (ext === 'css') blob = new Blob([await rewriteCss(await f.async('string'), p)], { type: 'text/css' });
      else blob = new Blob([await f.async('uint8array')], { type: MIME[ext] || 'application/octet-stream' });
      const u = URL.createObjectURL(blob); blobs.push(u); return u;
    })();
    urls.set(p, pr); return pr;
  }
  async function rewriteCss(css, base) {
    const reps = [];
    css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => { reps.push(u); return m; });
    css.replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, u) => { reps.push(u); return m; });
    const map = {};
    for (const u of reps) { const r = resolve(base, u); if (r) map[u] = await urlFor(r); }
    return css
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => (map[u] ? `url("${map[u]}")` : m))
      .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, u) => (map[u] ? `@import "${map[u]}"` : m));
  }

  // ---- chapter documents ----
  const chapterCache = new Map();
  async function chapterDoc(idx, extraCss) {
    const key = idx + '|' + extraCss.length;
    if (chapterCache.has(key)) return chapterCache.get(key);
    const pr = (async () => {
      const { href } = spine[idx];
      const src = await text(href) || '<html><body></body></html>';
      let doc = xml(src, 'application/xhtml+xml');
      let isX = true;
      if (doc.querySelector('parsererror')) { doc = xml(src, 'text/html'); isX = false; }
      doc.querySelectorAll('script').forEach((s) => s.remove());
      const XL = 'http://www.w3.org/1999/xlink';
      const jobs = [];
      for (const el of doc.querySelectorAll('[src],[href],image,[poster]')) {
        for (const attr of ['src', 'href', 'poster']) {
          const v = el.getAttribute(attr);
          if (!v || (attr === 'href' && el.localName === 'a')) continue;
          const r = resolve(href, v); if (r) jobs.push(urlFor(r).then((u) => u && el.setAttribute(attr, u)));
        }
        const xv = el.getAttributeNS(XL, 'href');
        if (xv) { const r = resolve(href, xv); if (r) jobs.push(urlFor(r).then((u) => u && el.setAttributeNS(XL, 'href', u))); }
      }
      for (const st of doc.querySelectorAll('style')) jobs.push(rewriteCss(st.textContent, href).then((c) => { st.textContent = c; }));
      for (const el of doc.querySelectorAll('[style*="url("]')) jobs.push(rewriteCss(el.getAttribute('style'), href).then((c) => el.setAttribute('style', c)));
      await Promise.all(jobs);
      const head = doc.querySelector('head') || doc.documentElement;
      const style = doc.createElementNS(isX ? 'http://www.w3.org/1999/xhtml' : null, 'style');
      style.textContent = extraCss;
      head.appendChild(style);
      for (const a of doc.querySelectorAll('a')) a.removeAttribute('target');
      const out = isX ? new XMLSerializer().serializeToString(doc) : '<!DOCTYPE html>' + doc.documentElement.outerHTML;
      const u = URL.createObjectURL(new Blob([out], { type: isX ? 'application/xhtml+xml' : 'text/html' }));
      blobs.push(u);
      const vp = parseViewport(doc.querySelector('meta[name="viewport"]')?.getAttribute('content') || '');
      return { url: u, viewport: vp };
    })();
    chapterCache.set(key, pr); return pr;
  }

  async function coverUrl() {
    const c = [...manifest.values()].find((m) => m.props.includes('cover-image'))
      || manifest.get([...opf.querySelectorAll('metadata > meta')].find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content'));
    if (c && c.type?.startsWith('image/')) return urlFor(c.href);
    // fall back to the first image in the first spine document
    const first = await text(spine[0].href);
    const m = first && /<(?:img[^>]+src|image[^>]+href)\s*=\s*["']([^"']+)["']/i.exec(first);
    const r = m && resolve(spine[0].href, m[1]);
    return r ? urlFor(r) : null;
  }
  if (opts.coverOnly) return { coverUrl, destroy() { blobs.forEach((u) => URL.revokeObjectURL(u)); } };

  const FIXED_CSS = 'html,body{margin:0;overflow:hidden}';
  const FLOW_CSS = `
    html{width:${VW}px!important;height:${VH}px!important;overflow:hidden!important;margin:0!important;padding:0!important;background:#fff}
    body{margin:0!important;padding:56px 52px!important;box-sizing:border-box!important;width:${VW}px!important;height:${VH}px!important;
      column-width:${VW - 104}px!important;column-gap:104px!important;column-fill:auto!important;
      font-family:"PingFang TC","Heiti TC","Noto Sans TC","Microsoft JhengHei",sans-serif;font-size:21px;line-height:1.8;color:#222;
      -webkit-text-size-adjust:none;text-size-adjust:none;overflow-wrap:break-word}
    img,svg,video{max-width:100%!important;max-height:${VH - 140}px!important;height:auto;object-fit:contain;break-inside:avoid}
    table{max-width:100%}`;

  // ---- layout ----
  const pageMap = []; // index (page-1) -> { ch, col, w, h }
  const loadFrame = (url, w, h, host) => new Promise((res) => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin');
    f.setAttribute('scrolling', 'no');
    f.style.cssText = `width:${w}px;height:${h}px;border:0;display:block;background:#fff`;
    f.onload = () => res(f);
    f.src = url;
    host.appendChild(f);
  });
  const settle = async (f) => {
    const d = f.contentDocument; if (!d) return;
    const imgs = [...d.images].filter((i) => !i.complete);
    await Promise.race([Promise.all(imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; }))), new Promise((r) => setTimeout(r, 2500))]);
    try { await Promise.race([d.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]); } catch {}
  };

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none';
  document.body.appendChild(host);
  try {
    for (let c = 0; c < spine.length; c++) {
      if (spine[c].fixed) {
        const { viewport } = await chapterDoc(c, FIXED_CSS);
        let vp = viewport || globalViewport;
        if (!vp) { // measure the content if no viewport is declared
          const { url } = await chapterDoc(c, FIXED_CSS);
          const f = await loadFrame(url, 768, 1024, host); await settle(f);
          const el = f.contentDocument.querySelector('img,svg,body > *');
          const r = el?.getBoundingClientRect();
          vp = r && r.width > 50 ? { w: Math.round(r.width), h: Math.round(r.height) } : { w: 768, h: 1024 };
          f.remove();
        }
        pageMap.push({ ch: c, col: 0, w: vp.w, h: vp.h });
      } else {
        const { url } = await chapterDoc(c, FLOW_CSS);
        const f = await loadFrame(url, VW, VH, host);
        await settle(f);
        const d = f.contentDocument;
        const sw = Math.max(d.body?.scrollWidth || 0, d.documentElement.scrollWidth);
        const cols = Math.max(1, Math.round(sw / VW));
        for (let k = 0; k < cols; k++) pageMap.push({ ch: c, col: k, w: VW, h: VH });
        f.remove();
      }
      onProgress?.((c + 1) / spine.length);
    }
  } finally { host.remove(); }

  // ---- table of contents ----
  const chapterFirstPage = new Map();
  pageMap.forEach((p, i) => { if (!chapterFirstPage.has(p.ch)) chapterFirstPage.set(p.ch, i + 1); });
  const hrefToPage = (h) => { const i = spine.findIndex((s) => s.href === h); return i >= 0 ? chapterFirstPage.get(i) : null; };
  const toc = [];
  try {
    const navItem = [...manifest.values()].find((m) => m.props.includes('nav'));
    if (navItem) {
      const nd = xml(await text(navItem.href), 'application/xhtml+xml');
      const nav = [...nd.getElementsByTagName('nav')].find((n) => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '').includes('toc')) || nd.getElementsByTagName('nav')[0];
      for (const a of nav ? nav.getElementsByTagName('a') : []) {
        const page = hrefToPage(resolve(navItem.href, a.getAttribute('href')));
        let depth = 0; for (let p = a.parentElement; p && p !== nav; p = p.parentElement) if (p.localName === 'ol') depth++;
        if (page) toc.push({ label: a.textContent.trim(), page, depth: Math.max(0, depth - 1) });
      }
    } else {
      const ncxItem = [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
      if (ncxItem) {
        const nd = xml(await text(ncxItem.href));
        for (const np of nd.querySelectorAll('navPoint')) {
          const page = hrefToPage(resolve(ncxItem.href, np.querySelector('content')?.getAttribute('src')));
          let depth = 0; for (let p = np.parentElement; p && p.localName === 'navPoint'; p = p.parentElement) depth++;
          if (page) toc.push({ label: np.querySelector('navLabel text')?.textContent.trim(), page, depth });
        }
      }
    }
  } catch (e) { console.warn('toc', e); }

  return {
    kind: 'epub', count: pageMap.length, toc, coverUrl,
    title: opf.querySelector('metadata > title, metadata > *|title')?.textContent?.trim(),
    aspect: (i) => { const p = pageMap[i - 1] || pageMap[0]; return p.w / p.h; },
    async render(i, el, cssWidth, alive = () => true) {
      const p = pageMap[i - 1]; if (!p) return () => {};
      const fixed = spine[p.ch].fixed;
      const { url } = await chapterDoc(p.ch, fixed ? FIXED_CSS : FLOW_CSS);
      const wrap = document.createElement('div');
      wrap.className = 'epub-page';
      wrap.style.cssText = `width:${p.w}px;height:${p.h}px;transform:scale(${cssWidth / p.w});transform-origin:0 0;overflow:hidden;position:absolute;left:0;top:0`;
      if (!fixed && p.col) wrap.style.visibility = 'hidden';
      if (!alive()) return () => {};
      el.replaceChildren(wrap);
      const f = await loadFrame(url, p.w, p.h, wrap);
      if (!fixed && p.col) {
        await settle(f);
        const b = f.contentDocument?.body;
        if (b) b.style.setProperty('transform', `translateX(${-p.col * VW}px)`);
        wrap.style.visibility = '';
      }
      return () => {};
    },
    destroy() { blobs.forEach((u) => URL.revokeObjectURL(u)); },
  };
}

function parseViewport(s) {
  const w = /width\s*=\s*(\d+)/i.exec(s), h = /height\s*=\s*(\d+)/i.exec(s);
  return w && h ? { w: +w[1], h: +h[1] } : null;
}
