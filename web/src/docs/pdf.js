import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs';

// Opens a PDF and returns a PageSource:
// { kind, count, aspect(i), render(i, el, cssWidth) -> cleanup, toc, destroy }
export async function openPdf(data, onProgress) {
  const task = pdfjs.getDocument({ data, isEvalSupported: false, cMapUrl: './cmaps/', cMapPacked: true, standardFontDataUrl: './standard_fonts/' });
  const doc = await task.promise;
  const count = doc.numPages;
  const aspects = new Array(count + 1).fill(0);
  const pages = new Map();
  const getPage = (i) => { if (!pages.has(i)) pages.set(i, doc.getPage(i)); return pages.get(i); };

  // page sizes (needed for layout before render)
  const first = await getPage(1);
  const v1 = first.getViewport({ scale: 1 });
  aspects.fill(v1.width / v1.height);
  const batch = 16;
  for (let i = 2; i <= count; i += batch) {
    await Promise.all(Array.from({ length: Math.min(batch, count - i + 1) }, (_, k) => getPage(i + k).then((p) => {
      const v = p.getViewport({ scale: 1 }); aspects[i + k] = v.width / v.height;
    })));
    onProgress?.(Math.min(1, i / count));
  }

  let toc = [];
  try {
    const outline = await doc.getOutline();
    const walk = async (items, depth) => {
      for (const it of items || []) {
        let page = null;
        try {
          const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
          if (dest && dest[0]) page = (await doc.getPageIndex(dest[0])) + 1;
        } catch {}
        if (page) toc.push({ label: it.title, page, depth });
        if (depth < 2) await walk(it.items, depth + 1);
      }
    };
    await walk(outline, 0);
  } catch {}

  return {
    kind: 'pdf', count, toc,
    aspect: (i) => aspects[i] || aspects[1],
    async render(i, el, cssWidth, alive = () => true) {
      const page = await getPage(i);
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      let scale = (cssWidth / base.width) * dpr;
      const maxPx = 4096;
      if (base.width * scale > maxPx) scale = maxPx / base.width;
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      canvas.className = 'page-canvas';
      const rt = page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport: vp, canvas });
      try { await rt.promise; } catch (e) { if (e?.name !== 'RenderingCancelledException') console.warn(e); return () => {}; }
      if (alive()) el.replaceChildren(canvas);
      return () => { try { rt.cancel(); } catch {} };
    },
    destroy() { try { (task.destroy || doc.destroy)?.call(task.destroy ? task : doc); } catch (e) { console.warn(e); } },
  };
}
