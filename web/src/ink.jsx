import React, { useEffect, useReducer, useRef } from 'react';

// ---------- annotation store (same rules as the server's applyDraw) ----------
export class AnnStore {
  constructor(data) { this.pages = {}; this.subs = new Map(); this.all = new Set(); if (data) this.replace(data); }
  replace(data) { this.pages = JSON.parse(JSON.stringify(data?.pages || {})); this.notifyAll(); }
  get(page) { return this.pages[page] || EMPTY; }
  toJSON() { return { pages: this.pages }; }
  sub(page, fn) { if (!this.subs.has(page)) this.subs.set(page, new Set()); this.subs.get(page).add(fn); return () => this.subs.get(page)?.delete(fn); }
  subAll(fn) { this.all.add(fn); return () => this.all.delete(fn); }
  notify(page) { this.subs.get(page)?.forEach((f) => f()); this.all.forEach((f) => f(page)); }
  notifyAll() { for (const s of this.subs.values()) s.forEach((f) => f()); this.all.forEach((f) => f(null)); }
  apply(m) {
    const p = m.page;
    const arr = () => (this.pages[p] ||= []);
    switch (m.type) {
      case 'sb': if (arr().some((x) => x.id === m.stroke.id)) return; arr().push({ ...m.stroke, pts: [...(m.stroke.pts || [])] }); break;
      case 'sp': {
        const s = (this.pages[p] || []).find((x) => x.id === m.id); if (!s) return;
        if (s.tool === 'line' || s.tool === 'rect') s.pts = [s.pts[0], m.pts[m.pts.length - 1] || s.pts[0]];
        else s.pts.push(...m.pts);
        break;
      }
      case 'se': return;
      case 'erase': { const ids = new Set(m.ids); if (this.pages[p]) this.pages[p] = this.pages[p].filter((s) => !ids.has(s.id)); break; }
      case 'clear': delete this.pages[p]; break;
      case 'restore': { const have = new Set(arr().map((s) => s.id)); for (const s of m.strokes) if (!have.has(s.id)) arr().push(JSON.parse(JSON.stringify(s))); break; }
      default: return;
    }
    if (this.pages[p]) this.pages[p] = [...this.pages[p]]; // new array identity for React
    this.notify(p);
  }
}
const EMPTY = [];

export function usePageStrokes(store, page) {
  const [, force] = useReducer((x) => x + 1, 0);
  useEffect(() => (store ? store.sub(page, force) : undefined), [store, page]);
  return store ? store.get(page) : EMPTY;
}

// ---------- geometry ----------
function pathFor(s, w, h) {
  const P = s.pts.map(([x, y]) => [x * w, y * h]);
  if (!P.length) return '';
  if (s.tool === 'line') { const a = P[0], b = P[P.length - 1]; return `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`; }
  if (s.tool === 'rect') { const a = P[0], b = P[P.length - 1]; return `M${a[0]} ${a[1]}H${b[0]}V${b[1]}H${a[0]}Z`; }
  if (P.length < 3) return `M${P[0][0]} ${P[0][1]}L${P[P.length - 1][0] + 0.01} ${P[P.length - 1][1]}`;
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 1; i < P.length - 1; i++) {
    const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
    d += `Q${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const L = P[P.length - 1];
  return d + `L${L[0].toFixed(1)} ${L[1].toFixed(1)}`;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay; const l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx - px, cy = ay + t * dy - py; return Math.sqrt(cx * cx + cy * cy);
}
function hit(s, x, y, w, h, r) {
  let P = s.pts.map(([a, b]) => [a * w, b * h]);
  if (s.tool === 'rect' && P.length >= 2) { const [a, b] = [P[0], P[P.length - 1]]; P = [a, [b[0], a[1]], b, [a[0], b[1]], a]; }
  const rr = r + (s.width * w) / 2000;
  if (P.length === 1) return Math.hypot(P[0][0] - x, P[0][1] - y) < rr;
  for (let i = 0; i < P.length - 1; i++) if (distSeg(x, y, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]) < rr) return true;
  return false;
}

let penSeen = false; // Apple Pencil palm rejection: once a pen is used, fingers don't draw
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- one page's ink overlay ----------
// layers: [{ store, faded? }]; target: store that receives drawing when interactive.
export function InkLayer({ page, w, h, layers, interactive, tool, color, size, emit, laser, onLaser }) {
  const svgRef = useRef(null);
  const st = useRef(null);
  const strokesPerLayer = layers.map((l) => usePageStrokes(l.store, page)); // eslint-disable-line react-hooks/rules-of-hooks

  const pos = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
  };
  const flush = () => {
    const s = st.current; if (!s || !s.buf.length) return;
    emit({ type: 'sp', page, id: s.id, pts: s.buf }); s.buf = []; s.raf = 0;
  };
  const eraseAt = (e) => {
    const [x, y] = pos(e); const target = layers.find((l) => l.target)?.store; if (!target) return;
    const hits = target.get(page).filter((s) => hit(s, x * w, y * h, w, h, 10));
    if (hits.length) emit({ type: 'erase', page, ids: hits.map((s) => s.id), strokes: hits });
  };

  const down = (e) => {
    if (!interactive) return;
    if (e.pointerType === 'pen') penSeen = true;
    if (e.pointerType === 'touch' && penSeen) return;
    if (e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    svgRef.current.setPointerCapture(e.pointerId);
    if (tool === 'eraser') { st.current = { eraser: true, pid: e.pointerId }; eraseAt(e); return; }
    if (tool === 'laser') { st.current = { laser: true, pid: e.pointerId, last: 0 }; const [x, y] = pos(e); onLaser?.({ page, x, y }); return; }
    const p = pos(e);
    const id = uid();
    const hl = tool === 'hl';
    const stroke = { id, tool, color: hl ? (color === '#222222' ? '#ffd400' : color) : color, width: hl ? size * 4.5 : size, pts: [p] };
    st.current = { id, buf: [], pid: e.pointerId, raf: 0 };
    emit({ type: 'sb', page, stroke });
  };
  const move = (e) => {
    const s = st.current; if (!s || s.pid !== e.pointerId) return;
    e.preventDefault();
    if (s.eraser) return eraseAt(e);
    if (s.laser) { const now = performance.now(); if (now - s.last > 35) { s.last = now; const [x, y] = pos(e); onLaser?.({ page, x, y }); } return; }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ce of evs.length ? evs : [e]) s.buf.push(pos(ce));
    if (!s.raf) s.raf = requestAnimationFrame(flush);
  };
  const up = (e) => {
    const s = st.current; if (!s || s.pid !== e.pointerId) return;
    if (s.laser) onLaser?.(null);
    if (!s.eraser && !s.laser) { cancelAnimationFrame(s.raf); flush(); emit({ type: 'se', page, id: s.id }); }
    st.current = null;
  };

  return (
    <svg
      ref={svgRef}
      className={'ink' + (interactive ? ' ink-active tool-' + tool : '')}
      width={w} height={h} viewBox={`0 0 ${w} ${h}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    >
      {strokesPerLayer.map((strokes, li) => (
        <g key={li} opacity={layers[li].faded ? 0.55 : 1} display={layers[li].hidden ? 'none' : undefined}>
          {strokes.map((s) => (
            <path key={s.id} d={pathFor(s, w, h)} fill="none" stroke={s.color}
              strokeWidth={Math.max(0.8, (s.width * w) / 1000)}
              strokeLinecap={s.tool === 'hl' ? 'square' : 'round'} strokeLinejoin="round"
              opacity={s.tool === 'hl' ? 0.38 : 1}
              style={s.tool === 'hl' ? { mixBlendMode: 'multiply' } : undefined} />
          ))}
        </g>
      ))}
      {laser && laser.page === page && (
        <g className="laser" transform={`translate(${laser.x * w} ${laser.y * h})`}>
          <circle r="16" fill="rgba(255,40,40,.18)" />
          <circle r="7" fill="#ff2a2a" stroke="#fff" strokeWidth="2" />
        </g>
      )}
    </svg>
  );
}
