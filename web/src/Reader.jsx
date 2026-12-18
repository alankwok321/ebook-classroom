import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LuHand, LuPen, LuHighlighter, LuEraser, LuUndo2, LuTrash2, LuChevronLeft, LuChevronRight, LuZoomIn, LuZoomOut, LuLayoutGrid, LuList, LuSlash, LuSquare, LuCrosshair, LuX, LuBookOpen, LuFile, LuMaximize, LuSparkles } from 'react-icons/lu';
import { InkLayer } from './ink.jsx';

const PEN_COLORS = ['#e53935', '#1e63d6', '#222222', '#2e9d4b', '#f08c00', '#8e44ad'];
const HL_COLORS = ['#ffd400', '#7ae35a', '#ff7eb6', '#5ec8ff'];
const SIZES = [2, 3.5, 6.5];

// One rendered book page. Renders at a bucketed width and scales with CSS, so resizing is smooth.
export function PageView({ src, i, w, h, lazy, children, className = '' }) {
  const target = useRef(null);
  const box = useRef(null);
  const [visible, setVisible] = useState(!lazy);
  const [ready, setReady] = useState(false);
  const bw = Math.min(2400, Math.max(100, Math.ceil(w / 120) * 120));

  useEffect(() => {
    if (!lazy) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setVisible(true)), { rootMargin: '200px' });
    io.observe(box.current); return () => io.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!visible || !src) return;
    let dead = false, cleanup;
    src.render(i, target.current, bw, () => !dead).then((c) => { if (dead) c?.(); else { cleanup = c; setReady(true); } }).catch((e) => console.warn('render', e));
    return () => { dead = true; cleanup?.(); };
  }, [src, i, bw, visible]);
  useEffect(() => setReady(false), [src, i]);

  return (
    <div ref={box} className={'page ' + className + (ready ? ' ready' : '')} style={{ width: w, height: h }}>
      <div className="page-render" ref={target} style={{ width: bw, height: bw * (h / w), transform: `scale(${w / bw})` }} />
      {!ready && <div className="page-loading" />}
      {children}
    </div>
  );
}

export function visiblePages(page, count, double) {
  if (!double || page === 1) return [page];
  const left = page % 2 === 0 ? page : page - 1;
  return left + 1 <= count ? [left, left + 1] : [left];
}

export function Reader({
  src, page, onPage, navLocked = false,
  layers, drawTarget, emit, onLaser, laser,
  canDraw = true, header, banner, rightPanel, footerExtra, floating, onVisible,
  view, onView, // view = { z, x, y }: zoom and the point (0–1 of the page area) at the centre of the screen
}) {
  const stageRef = useRef(null);
  const [size, setSize] = useState({ W: 1000, H: 700 });
  const [spread, setSpread] = useState(() => localStorage.getItem('ebook.spread') || 'auto');
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState('hand');
  const [popOpen, setPopOpen] = useState(false);
  const [flipFx, setFlipFx] = useState(() => localStorage.getItem('ebook.flipfx') !== '0');
  const spreadRef = useRef(null);
  const prevPage = useRef(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [hlColor, setHlColor] = useState(HL_COLORS[0]);
  const [sizeIdx, setSizeIdx] = useState(1);
  const [panel, setPanel] = useState(null); // 'thumbs' | 'toc'
  const undo = useRef([]);
  const [undoLen, setUndoLen] = useState(0);
  const count = src?.count || 1;

  useLayoutEffect(() => {
    const el = stageRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => { localStorage.setItem('ebook.spread', spread); }, [spread]);
  useEffect(() => { if (!canDraw && tool !== 'hand') setTool('hand'); }, [canDraw, tool]);

  const a1 = src ? src.aspect(Math.min(page, count)) : 0.72;
  const double = spread === 'double' || (spread === 'auto' && size.W > size.H * 1.15 && a1 < 1);
  const pages = visiblePages(Math.min(Math.max(1, page), count), count, double);

  const visKey = pages.join(',');
  useEffect(() => { onVisible?.(pages); }, [visKey]); // eslint-disable-line
  useEffect(() => { localStorage.setItem('ebook.flipfx', flipFx ? '1' : '0'); }, [flipFx]);
  // page-turn animation: the new page swings in from the spine side (no remount, so pages are not re-rendered)
  useEffect(() => {
    const first = pages[0], was = prevPage.current; prevPage.current = first;
    const el = spreadRef.current;
    if (!flipFx || was == null || was === first || !el?.animate) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const fwd = first > was;
    const persp = 'perspective(1600px)';
    el.style.transformOrigin = fwd ? 'left center' : 'right center';
    const a = el.animate([
      { transform: `${persp} rotateY(${fwd ? -42 : 42}deg) translateX(${fwd ? 6 : -6}%)`, opacity: .15, filter: 'brightness(.8)' },
      { transform: `${persp} rotateY(${fwd ? -10 : 10}deg)`, opacity: .9, filter: 'brightness(.95)', offset: .6 },
      { transform: `${persp} rotateY(0deg)`, opacity: 1, filter: 'none' },
    ], { duration: 520, easing: 'cubic-bezier(.2,.7,.2,1)' });
    return () => a.cancel();
  }, [visKey, flipFx]); // eslint-disable-line

  const go = useCallback((p) => {
    if (navLocked) return;
    const n = Math.max(1, Math.min(count, p));
    onPage(n);
  }, [navLocked, count, onPage]);
  const next = () => go(pages[pages.length - 1] + 1);
  const prev = () => go(double && pages[0] > 2 ? pages[0] - 2 : pages[0] - 1);

  useEffect(() => {
    const k = (e) => {
      if (e.target.closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); next(); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); doUndo(); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  // pinch / ctrl-wheel zoom
  useEffect(() => {
    const el = stageRef.current; let base = 1;
    let acc = 0, coolUntil = 0, resetT;
    const wheel = (e) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom((z) => clampZ(z * Math.exp(-e.deltaY / 200))); return; }
      if (zoomRef.current > 1.01) return; // zoomed: let the page scroll normally
      e.preventDefault();
      // trackpad / mouse-wheel scroll turns pages (one page per gesture)
      const now = Date.now();
      if (now < coolUntil) return;
      acc += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      clearTimeout(resetT); resetT = setTimeout(() => { acc = 0; }, 250);
      if (Math.abs(acc) > 60) { navRef.current.turn(acc > 0 ? 1 : -1); acc = 0; coolUntil = now + 450; }
    };
    const gs = (e) => { e.preventDefault(); base = zoomRef.current; pinching.current = true; swipe.current = null; };
    const gc = (e) => { e.preventDefault(); setZoom(clampZ(base * e.scale)); };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('gesturestart', gs); el.addEventListener('gesturechange', gc);
    const ge = () => { pinching.current = false; };
    el.addEventListener('gestureend', ge);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', gs); el.removeEventListener('gesturechange', gc); el.removeEventListener('gestureend', ge); clearTimeout(resetT); };
  }, []);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const pinching = useRef(false);
  const [hint, setHint] = useState(null);
  const hintT = useRef(null);
  const flash = (msg) => { setHint(msg); clearTimeout(hintT.current); hintT.current = setTimeout(() => setHint(null), 1600); };
  const navRef = useRef(null);
  navRef.current = { turn: (d) => { if (navLocked) { flash('老師已鎖定頁面'); return; } (d > 0 ? next : prev)(); } };

  // ---- shared view (follow mode): report ours, or apply the teacher's ----
  const readView = () => {
    const el = stageRef.current; if (!el) return null;
    const r = (v) => Math.round(v * 1000) / 1000;
    return { z: r(zoomRef.current), x: r((el.scrollLeft + el.clientWidth / 2) / el.scrollWidth), y: r((el.scrollTop + el.clientHeight / 2) / el.scrollHeight) };
  };
  const onViewRef = useRef(onView); onViewRef.current = onView;
  useEffect(() => {
    const el = stageRef.current; if (!el || !onView) return undefined;
    const report = () => { const v = readView(); if (v) onViewRef.current?.(v); };
    el.addEventListener('scroll', report, { passive: true });
    return () => el.removeEventListener('scroll', report);
  }, [!!onView]); // eslint-disable-line
  useEffect(() => { if (onView) { const v = readView(); if (v) onView(v); } }, [zoom, visKey, size.W, size.H]); // eslint-disable-line
  const pendingView = useRef(null);
  const applyView = () => {
    const v = pendingView.current, el = stageRef.current;
    if (!v || !el || Math.abs(clampZ(v.z) - zoomRef.current) > 0.001) return;
    pendingView.current = null;
    el.scrollLeft = Math.max(0, v.x * el.scrollWidth - el.clientWidth / 2);
    el.scrollTop = Math.max(0, v.y * el.scrollHeight - el.clientHeight / 2);
  };
  useLayoutEffect(() => {
    if (!view) return;
    pendingView.current = view;
    const z = clampZ(view.z || 1);
    if (Math.abs(z - zoomRef.current) > 0.001) setZoom(z); else applyView();
  }, [view]); // eslint-disable-line
  useLayoutEffect(() => { applyView(); }, [zoom, visKey]); // eslint-disable-line

  // swipe to turn pages (hand tool, not zoomed): left/right or up/down, like flicking through a book
  const swipe = useRef(null);
  const sDown = (e) => {
    if (tool !== 'hand' || zoom > 1.01 || !e.isPrimary || pinching.current) { swipe.current = null; return; }
    swipe.current = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
  };
  const sUp = (e) => {
    const s = swipe.current; swipe.current = null;
    if (!s || s.id !== e.pointerId || pinching.current) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, adx = Math.abs(dx), ady = Math.abs(dy);
    if (Date.now() - s.t > 1500) return;
    if (adx > 50 && adx >= ady) navRef.current.turn(dx < 0 ? 1 : -1);
    else if (ady > 50) navRef.current.turn(dy < 0 ? 1 : -1);
  };
  const sCancel = () => { swipe.current = null; };

  // layout
  const pad = 20, gap = 0;
  const sumA = pages.reduce((s, p) => s + (src ? src.aspect(p) : 0.72), 0) || 0.72;
  const fitH = Math.max(100, Math.min(size.H - pad * 2, (size.W - pad * 2 - gap) / sumA));
  const ph = fitH * zoom;

  // drawing + undo
  const activeTool = canDraw ? tool : 'hand';
  const handleEmit = useCallback((m) => {
    if (m.type === 'sb') { undo.current.push({ k: 'add', page: m.page, id: m.stroke.id }); setUndoLen(undo.current.length); }
    if (m.type === 'erase') { undo.current.push({ k: 'del', page: m.page, strokes: m.strokes }); setUndoLen(undo.current.length); }
    const { strokes, ...wire } = m;
    if (m.type === 'erase') wire.ids = m.ids;
    emit(wire);
  }, [emit]);
  const doUndo = () => {
    const u = undo.current.pop(); setUndoLen(undo.current.length); if (!u) return;
    if (u.k === 'add') emit({ type: 'erase', page: u.page, ids: [u.id] });
    else emit({ type: 'restore', page: u.page, strokes: u.strokes });
  };
  const clearPages = () => {
    const target = layers.find((l) => l.target)?.store; if (!target) return;
    const all = pages.flatMap((p) => target.get(p).map((s) => ({ p, s })));
    if (!all.length) return;
    if (!confirm('清除這一頁的所有筆記？')) return;
    for (const p of pages) {
      const strokes = target.get(p);
      if (strokes.length) { undo.current.push({ k: 'del', page: p, strokes: [...strokes] }); emit({ type: 'clear', page: p }); }
    }
    setUndoLen(undo.current.length);
  };
  useEffect(() => { undo.current = []; setUndoLen(0); }, [drawTarget]);

  const color = tool === 'hl' ? hlColor : penColor;
  const tools = [
    ['hand', LuHand, '翻頁'], ['pen', LuPen, '筆'], ['hl', LuHighlighter, '螢光筆'], ['line', LuSlash, '直線'], ['rect', LuSquare, '方框'], ['eraser', LuEraser, '橡皮擦'],
    ...(onLaser ? [['laser', LuCrosshair, '雷射筆']] : []),
  ];

  return (
    <div className="reader">
      <header className="topbar">{header}</header>
      {banner}
      <div className="reader-body">
        {panel && (
          <aside className="drawer left">
            <div className="drawer-head">
              <div className="seg">
                <button className={panel === 'thumbs' ? 'on' : ''} onClick={() => setPanel('thumbs')}>頁面</button>
                <button className={panel === 'toc' ? 'on' : ''} onClick={() => setPanel('toc')}>目錄</button>
              </div>
              <button className="icon-btn" onClick={() => setPanel(null)} aria-label="關閉"><LuX /></button>
            </div>
            {panel === 'thumbs' ? (
              <div className="thumbs">
                {Array.from({ length: count }, (_, k) => k + 1).map((p) => {
                  const a = src.aspect(p); const tw = 96;
                  return (
                    <button key={p} className={'thumb' + (pages.includes(p) ? ' on' : '')} onClick={() => go(p)} disabled={navLocked}>
                      <PageView src={src} i={p} w={a > 1 ? tw * 1.4 : tw} h={(a > 1 ? tw * 1.4 : tw) / a} lazy />
                      <span>{p}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="toc">
                {src.toc?.length ? src.toc.map((t, k) => (
                  <button key={k} style={{ paddingLeft: 14 + t.depth * 14 }} onClick={() => go(t.page)} disabled={navLocked}>
                    <span>{t.label}</span><em>{t.page}</em>
                  </button>
                )) : <p className="muted pad">這本書沒有目錄</p>}
              </div>
            )}
          </aside>
        )}

        <div className="stage-wrap">
        <main className={'stage' + (zoom > 1.01 ? ' zoomed' : '')} ref={stageRef} onPointerDown={sDown} onPointerUp={sUp} onPointerCancel={sCancel}>
          <div className="spread" ref={spreadRef} style={{ minHeight: '100%', padding: pad }}>
            {pages.map((p, k) => {
              const w = ph * src.aspect(p);
              return (
                <PageView key={p} src={src} i={p} w={w} h={ph} className={pages.length === 2 ? (k === 0 ? 'left' : 'right') : 'single'}>
                  <InkLayer page={p} w={w} h={ph} layers={layers} interactive={activeTool !== 'hand'} tool={activeTool}
                    color={color} size={SIZES[sizeIdx]} emit={handleEmit} laser={laser} onLaser={onLaser} />
                </PageView>
              );
            })}
          </div>
        </main>

        {canDraw && (
          <nav className="toolrail" aria-label="工具">
            {tools.map(([id, Icon, label]) => (
              <button key={id} className={'tool' + (tool === id ? ' on' : '')} onClick={() => { if (tool === id) setPopOpen((o) => !o); else { setTool(id); setPopOpen(true); } }} title={label} aria-label={label}>
                <Icon />
                {id !== 'hand' && (id === 'pen' || id === 'hl' || id === 'line' || id === 'rect') && tool === id && <i className="dot" style={{ background: id === 'hl' ? hlColor : penColor }} />}
              </button>
            ))}
            <div className="rail-sep" />
            <button className="tool" onClick={doUndo} disabled={!undoLen} title="復原" aria-label="復原"><LuUndo2 /></button>
            <button className="tool" onClick={clearPages} title="清除本頁" aria-label="清除本頁"><LuTrash2 /></button>
            {popOpen && ['pen', 'hl', 'line', 'rect'].includes(tool) && (
              <div className="tool-pop">
                <div className="swatches">
                  {(tool === 'hl' ? HL_COLORS : PEN_COLORS).map((c) => (
                    <button key={c} className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} onClick={() => { tool === 'hl' ? setHlColor(c) : setPenColor(c); setPopOpen(false); }} aria-label={'顏色 ' + c} />
                  ))}
                </div>
                <div className="sizes">
                  {SIZES.map((s, k) => (
                    <button key={k} className={'sz' + (sizeIdx === k ? ' on' : '')} onClick={() => { setSizeIdx(k); setPopOpen(false); }} aria-label={'粗幼 ' + (k + 1)}>
                      <i style={{ width: 4 + k * 4, height: 4 + k * 4, background: color }} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </nav>
        )}
        {floating}
        {hint && <div className="hint-toast" role="status">{hint}</div>}
        </div>

        {rightPanel}
      </div>

      <footer className="bottombar">
        <div className="bb-group">
          <button className={'icon-btn' + (panel === 'thumbs' ? ' on' : '')} onClick={() => setPanel(panel === 'thumbs' ? null : 'thumbs')} title="頁面縮圖"><LuLayoutGrid /></button>
          <button className={'icon-btn' + (panel === 'toc' ? ' on' : '')} onClick={() => setPanel(panel === 'toc' ? null : 'toc')} title="目錄"><LuList /></button>
        </div>
        <div className="bb-nav">
          <button className="nav-btn" onClick={prev} disabled={navLocked || pages[0] <= 1} aria-label="上一頁"><LuChevronLeft /></button>
          <input type="range" min={1} max={count} value={pages[0]} disabled={navLocked} onChange={(e) => go(+e.target.value)} aria-label="頁數" />
          <PageInput pages={pages} count={count} disabled={navLocked} go={go} />
          <button className="nav-btn" onClick={next} disabled={navLocked || pages[pages.length - 1] >= count} aria-label="下一頁"><LuChevronRight /></button>
        </div>
        {footerExtra}
        <div className="bb-group">
          <button className={'icon-btn bb-hide-phone' + (flipFx ? ' on' : '')} onClick={() => setFlipFx((v) => !v)} aria-pressed={flipFx} title={flipFx ? '翻頁動畫：開（按一下關閉）' : '翻頁動畫：關（按一下開啟）'}><LuSparkles /></button>
          <button className="icon-btn bb-hide-phone" onClick={() => setSpread(double ? 'single' : 'double')} title={double ? '單頁' : '雙頁'}>{double ? <LuFile /> : <LuBookOpen />}</button>
          <button className="icon-btn" onClick={() => setZoom((z) => clampZ(z / 1.25))} disabled={zoom <= 1} title="縮小"><LuZoomOut /></button>
          <button className="zoom-val" onClick={() => setZoom(1)} title="符合螢幕">{zoom <= 1.001 ? <LuMaximize /> : Math.round(zoom * 100) + '%'}</button>
          <button className="icon-btn" onClick={() => setZoom((z) => clampZ(z * 1.25))} title="放大"><LuZoomIn /></button>
        </div>
      </footer>
    </div>
  );
}
const clampZ = (z) => Math.max(1, Math.min(4, z));

function PageInput({ pages, count, disabled, go }) {
  const [v, setV] = useState(null);
  const label = pages.length === 2 ? `${pages[0]}-${pages[1]}` : String(pages[0]);
  return (
    <span className="page-num">
      <input value={v ?? label} disabled={disabled} inputMode="numeric"
        onFocus={(e) => { setV(String(pages[0])); setTimeout(() => e.target.select()); }}
        onChange={(e) => setV(e.target.value.replace(/\D/g, ''))}
        onBlur={() => { if (v) go(+v); setV(null); }}
        onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} aria-label="跳到頁數" />
      <span>/ {count}</span>
    </span>
  );
}
