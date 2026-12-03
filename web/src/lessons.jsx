import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuChevronLeft, LuUsers, LuLock, LuNavigation, LuBookOpen, LuHand, LuCopy, LuX, LuEye, LuEyeOff, LuPlay, LuPause, LuRadio, LuCheck } from 'react-icons/lu';
import { api, auth, clientId, fetchBookFile, Live, CLASS_CODES } from './api.js';
import { AnnStore } from './ink.jsx';
import { Reader } from './Reader.jsx';
import { openPdf } from './docs/pdf.js';
import { openEpub } from './docs/epub.js';
import { nav } from './router.js';

const DRAW = new Set(['sb', 'sp', 'se', 'erase', 'clear', 'restore']);

export function useBook(book, key) {
  const [st, setSt] = useState({ src: null, progress: 0, error: null, step: '' });
  useEffect(() => {
    if (!book || !key) return;
    let dead = false, src = null;
    (async () => {
      setSt({ src: null, progress: 0.05, error: null, step: '下載書本中…' });
      const buf = await fetchBookFile(book.id, key);
      if (dead) return;
      setSt((s) => ({ ...s, progress: 0.35, step: book.format === 'epub' ? '排版中…' : '準備頁面…' }));
      const open = book.format === 'epub' ? openEpub : openPdf;
      src = await open(buf, (p) => !dead && setSt((s) => ({ ...s, progress: 0.35 + 0.65 * p })));
      if (dead) { src.destroy(); return; }
      setSt({ src, progress: 1, error: null, step: '' });
    })().catch((e) => { console.error(e); !dead && setSt({ src: null, progress: 0, error: e.message || '無法開啟書本', step: '' }); });
    return () => { dead = true; try { src?.destroy(); } catch {} };
  }, [book?.id, key]);
  return st;
}

export function Loading({ title, progress, step, error, onBack }) {
  return (
    <div className="center-screen">
      <div className="loading-card">
        <LuBookOpen className="loading-icon" />
        <h2>{title || '載入中…'}</h2>
        {error ? (
          <>
            <p className="error">{error}</p>
            {onBack && <button className="btn" onClick={onBack}>返回</button>}
          </>
        ) : (
          <>
            <div className="progress"><i style={{ width: Math.round((progress || 0.05) * 100) + '%' }} /></div>
            <p className="muted">{step || '請稍候…'}</p>
          </>
        )}
      </div>
    </div>
  );
}

function StatusDot({ status }) {
  const map = { online: ['ok', '已連線'], connecting: ['warn', '連線中…'], offline: ['bad', '已斷線，重新連線中…'] };
  const [c, t] = map[status] || map.connecting;
  return <span className={'status-dot ' + c} title={t}><i />{status !== 'online' && <span>{t}</span>}</span>;
}

// =====================================================================
// Teacher: live lesson (live=true) or preparation mode (live=false)
// =====================================================================
export function TeacherLesson({ bookId, live, classId }) {
  const store = useMemo(() => new AnnStore(), []);
  const [book, setBook] = useState(null);
  const [className, setClassName] = useState('');
  const [classCode, setClassCode] = useState('');
  const [ticket, setTicket] = useState(null);
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState('follow');
  const [students, setStudents] = useState([]);
  const [code, setCode] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [ended, setEnded] = useState(false);
  const [err, setErr] = useState(null);
  const [panel, setPanel] = useState(live);
  const [invite, setInvite] = useState(false);
  const [laser, setLaser] = useState(null);
  const liveRef = useRef(null);
  const openedOnce = useRef(false);
  const pageRef = useRef(page); pageRef.current = page;

  useEffect(() => {
    if (!auth.token) { nav('/'); return; }
    const l = new Live(
      (reconnect) => ({ type: 'teacher-open', token: auth.token, bookId, classId, live: live && !reconnect, resume: live }),
      (m) => {
        if (m.type === 'opened') {
          setBook(m.book); setTicket(m.ticket); if (m.className) setClassName(m.className); if (m.classCode) setClassCode(m.classCode);
          store.replace(m.annotations);
          for (const q of l.queue) if (DRAW.has(q.type)) store.apply(q);
          if (m.live) {
            setCode(m.code); setSessionId(m.sessionId); setMode(m.state.mode); setStudents(m.students);
            if (!openedOnce.current && m.state.page > 1) setPage(m.state.page);
            else l.send({ type: 'nav', page: pageRef.current });
            if (viewT.current.v) { viewT.current.sent = ''; l.send({ type: 'view', ...viewT.current.v }); }
            if (!openedOnce.current && m.students.length === 0) setInvite(true);
          } else if (live && openedOnce.current) setEnded(true);
          openedOnce.current = true;
        } else if (m.type === 'students') setStudents(m.list);
        else if (DRAW.has(m.type)) store.apply(m);
        else if (m.type === 'nav') setPage(m.page);
        else if (m.type === 'mode') setMode(m.mode);
        else if (m.type === 'ended') setEnded(true);
        else if (m.type === 'error') { if (m.fatal) setErr(m.error); }
      },
      setStatus,
    );
    liveRef.current = l;
    return () => l.close();
  }, [bookId, live, classId]);

  const bk = useBook(book, ticket);

  useEffect(() => { if (code) liveRef.current?.send({ type: 'nav', page }); }, [page, code]);

  const emit = useCallback((m) => { store.apply(m); liveRef.current?.send(m); }, [store]);
  const onLaser = useCallback((l) => {
    setLaser(l);
    liveRef.current?.send(l ? { type: 'laser', ...l } : { type: 'laseroff' });
  }, []);
  const changeMode = (md) => { setMode(md); liveRef.current?.send({ type: 'mode', mode: md }); };
  // zoom / scroll position, shared with students in follow and lock modes (at most ~5 times a second)
  const viewT = useRef({ last: 0, timer: null, v: null, sent: '' });
  const onView = useCallback((v) => {
    const T = viewT.current; T.v = v;
    const flush = () => {
      T.timer = null; T.last = Date.now();
      const k = `${T.v.z},${T.v.x},${T.v.y}`; if (k === T.sent) return;
      T.sent = k; liveRef.current?.send({ type: 'view', ...T.v });
    };
    if (T.timer) return;
    const wait = 200 - (Date.now() - T.last);
    if (wait <= 0) flush(); else T.timer = setTimeout(flush, wait);
  }, []);
  useEffect(() => () => clearTimeout(viewT.current.timer), []);
  const endLesson = () => {
    if (!confirm('結束課堂？學生會離開課堂，今天的筆記會儲存為課堂記錄。')) return;
    liveRef.current?.send({ type: 'end' });
  };

  if (err) return <Loading title="無法開啟" error={err} onBack={() => nav('/library')} />;
  if (ended) {
    return (
      <div className="center-screen">
        <div className="loading-card">
          <LuCheck className="loading-icon ok" />
          <h2>課堂已結束</h2>
          <p className="muted">{CLASS_CODES ? `筆記已儲存為課堂記錄。${className || '班別'}的學生可以在「我的班別」重溫這節課。` : <>筆記已儲存為課堂記錄。學生可以用代碼 <b>{fmtCode(code)}</b> 重溫這節課。</>}</p>
          <div className="row gap">
            {sessionId && <button className="btn" onClick={() => nav(`/replay/${bookId}/${sessionId}`)}>重溫課堂</button>}
            <button className="btn" onClick={() => nav('/records' + (classId ? '?c=' + classId : ''))}>課堂記錄</button>
            <button className="btn primary" onClick={() => nav('/library')}>返回班別</button>
          </div>
        </div>
      </div>
    );
  }
  if (!bk.src) return <Loading title={book?.title} {...bk} onBack={() => nav('/library')} />;

  const online = students.filter((s) => s.online);
  const hands = students.filter((s) => s.hand && s.online);
  const onMyPage = online.filter((s) => s.page === page).length;

  const header = (
    <>
      <button className="back-btn" onClick={() => nav('/library')}><LuChevronLeft /><span>{className || '班別'}</span></button>
      <div className="title">{book.title}</div>
      <div className="top-right">
        <StatusDot status={status} />
        {code ? (
          <>
            <button className="live-badge" onClick={() => setInvite(true)} title="邀請學生"><LuRadio /> 上課中 {CLASS_CODES ? (classCode && <b>{fmtCode(classCode)}</b>) : <b>{fmtCode(code)}</b>}</button>
            <div className="seg dark" role="group" aria-label="同步模式">
              <button className={mode === 'lock' ? 'on' : ''} onClick={() => changeMode('lock')} title="學生只能看老師的頁面"><LuLock /> 鎖定</button>
              <button className={mode === 'follow' ? 'on' : ''} onClick={() => changeMode('follow')} title="學生跟隨老師翻頁，也可自行翻頁"><LuNavigation /> 跟隨</button>
              <button className={mode === 'free' ? 'on' : ''} onClick={() => changeMode('free')} title="學生自由閱讀"><LuBookOpen /> 自由</button>
            </div>
            <button className={'top-btn' + (panel ? ' on' : '')} onClick={() => setPanel(!panel)}>
              <LuUsers /> {online.length}{hands.length > 0 && <span className="hand-badge"><LuHand /> {hands.length}</span>}
            </button>
            <button className="top-btn danger" onClick={endLesson}>結束課堂</button>
          </>
        ) : (
          <>
            <span className="mode-chip">備課模式</span>
            <button className="top-btn accent" onClick={() => nav(`/teach/${bookId}${classId ? '?c=' + classId : ''}`)}><LuRadio /> 開始上課</button>
          </>
        )}
      </div>
    </>
  );

  const rightPanel = code && panel && (
    <aside className="drawer right">
      <div className="drawer-head">
        <strong>學生（{online.length}/{students.length}）</strong>
        <button className="icon-btn" onClick={() => setPanel(false)} aria-label="關閉"><LuX /></button>
      </div>
      <div className="summary">
        <span><b>{onMyPage}</b> 人在第 {page} 頁</span>
        {hands.length > 0 && <button className="btn small" onClick={() => liveRef.current?.send({ type: 'lower-hands' })}>放下所有舉手</button>}
      </div>
      <ul className="students">
        {students.length === 0 && <li className="muted pad">等待學生加入…<br />請學生輸入代碼 <b>{fmtCode(code)}</b></li>}
        {[...students].sort((a, b) => (b.hand - a.hand) || (b.online - a.online) || a.name.localeCompare(b.name, 'zh-Hant')).map((s) => (
          <li key={s.id} className={(s.online ? '' : 'offline ') + (s.hand ? 'hand' : '')}>
            <span className="avatar">{s.name.slice(0, 1)}</span>
            <span className="sname">{s.name}</span>
            {s.hand && <LuHand className="hand-ico" />}
            <span className={'pchip' + (s.page === page ? ' same' : '')}>{s.online ? `P.${s.page}` : '離線'}</span>
          </li>
        ))}
      </ul>
    </aside>
  );

  return (
    <>
      <Reader
        src={bk.src} page={page} onPage={setPage}
        layers={[{ store, target: true }]} drawTarget="teacher" emit={emit}
        onLaser={code ? onLaser : null} laser={laser}
        onView={code ? onView : undefined}
        header={header} rightPanel={rightPanel}
      />
      {invite && code && (
        <div className="modal-bg" onClick={() => setInvite(false)}>
          <div className="modal invite" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn close" onClick={() => setInvite(false)} aria-label="關閉"><LuX /></button>
            {CLASS_CODES ? (
              <>
                <p className="muted">已加入{className}的學生，打開「我的班別」就會看到「進入課堂」。<br />新同學請在首頁輸入班別代碼加入：</p>
                <div className="big-code">{classCode ? fmtCode(classCode) : '—'}</div>
                {classCode && (
                  <div className="join-url">
                    <span>{location.origin}/#/join/{classCode}</span>
                    <button className="btn small" onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/join/${classCode}`)}><LuCopy /> 複製連結</button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="muted">請學生打開以下網址，輸入課堂代碼</p>
                <div className="big-code">{fmtCode(code)}</div>
                <div className="join-url">
                  <span>{location.origin}/#/join/{code}</span>
                  <button className="btn small" onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/join/${code}`)}><LuCopy /> 複製連結</button>
                </div>
              </>
            )}
            <p className="muted small">已加入：{online.length} 人</p>
            <button className="btn primary wide" onClick={() => setInvite(false)}>開始</button>
          </div>
        </div>
      )}
    </>
  );
}

export const fmtCode = (c) => (c ? String(c).replace(/(\d{3})(\d{3})/, '$1 $2') : '');

function usePersistentStore(key) {
  const store = useMemo(() => {
    let data = null; try { data = key ? JSON.parse(localStorage.getItem(key) || 'null') : null; } catch {}
    return new AnnStore(data);
  }, [key]);
  useEffect(() => {
    if (!key) return;
    let t; const off = store.subAll(() => { clearTimeout(t); t = setTimeout(() => { try { localStorage.setItem(key, JSON.stringify(store.toJSON())); } catch {} }, 500); });
    return () => { off(); clearTimeout(t); try { localStorage.setItem(key, JSON.stringify(store.toJSON())); } catch {} };
  }, [store, key]);
  return store;
}

// =====================================================================
// Student: join a live lesson
// =====================================================================
export function StudentLesson({ code }) {
  const name = localStorage.getItem('ebook.name') || '';
  const teacher = useMemo(() => new AnnStore(), []);
  const [book, setBook] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [page, setPage] = useState(1);
  const [tPage, setTPage] = useState(1);
  const [mode, setMode] = useState('follow');
  const [status, setStatus] = useState('connecting');
  const [hand, setHand] = useState(false);
  const [laser, setLaser] = useState(null);
  const [ended, setEnded] = useState(null);
  const [err, setErr] = useState(null);
  const [showT, setShowT] = useState(true);
  const [showMine, setShowMine] = useState(true);
  const liveRef = useRef(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const [view, setView] = useState(null); // the teacher's zoom/scroll, followed outside free mode
  const tViewRef = useRef(null);
  const [vis, setVis] = useState([1]);
  const visRef = useRef(vis); visRef.current = vis;
  const opened = useRef(false);

  useEffect(() => {
    if (!name) { nav(CLASS_CODES ? '/student' : '/join/' + code); return; }
    const l = new Live(
      () => ({ type: 'join', code, name, clientId: clientId(code) }),
      (m) => {
        if (m.type === 'opened') {
          setBook(m.book); setTicket(m.ticket); teacher.replace(m.annotations);
          setMode(m.state.mode); setTPage(m.state.page);
          if (m.state.view) { tViewRef.current = m.state.view; if (m.state.mode !== 'free') setView(m.state.view); }
          if (!opened.current || m.state.mode !== 'free') setPage(m.state.page);
          opened.current = true; setErr(null);
        } else if (m.type === 'nav') {
          setTPage(m.page); if (modeRef.current !== 'free') setPage(m.page);
        } else if (m.type === 'view') {
          const v = { z: m.z, x: m.x, y: m.y }; tViewRef.current = v;
          if (modeRef.current !== 'free') setView(v);
        } else if (m.type === 'mode') {
          setMode(m.mode); if (m.mode !== 'free' && m.page) { setTPage(m.page); setPage(m.page); }
          if (m.mode !== 'free' && tViewRef.current) setView({ ...tViewRef.current });
        } else if (DRAW.has(m.type)) {
          teacher.apply(m);
          if (m.type === 'sb' && modeRef.current !== 'free' && !visRef.current.includes(m.page)) setPage(m.page);
        } else if (m.type === 'laser') setLaser({ page: m.page, x: m.x, y: m.y });
        else if (m.type === 'laseroff') setLaser(null);
        else if (m.type === 'hands-lowered') setHand(false);
        else if (m.type === 'ended') { setEnded(true); l.close(); }
        else if (m.type === 'error' && m.fatal) {
          l.close();
          if (m.code === 'not-live') api('/code/' + code, { key: '' }).then((r) => setEnded(r)).catch(() => setErr(m.error));
          else setErr(m.error);
        }
      },
      setStatus,
    );
    liveRef.current = l;
    return () => l.close();
  }, [code]);

  const mine = usePersistentStore(book ? `ebook.notes.${book.id}` : null);
  const bk = useBook(book, ticket);

  useEffect(() => { liveRef.current?.send({ type: 'presence', page }); }, [page]);
  const emitMine = useCallback((m) => mine.apply(m), [mine]);

  if (err) return <Loading title="無法加入課堂" error={err} onBack={() => nav(CLASS_CODES ? '/student' : '/join/' + code)} />;
  if (ended) {
    const openReview = async () => {
      try {
        const r = ended === true ? await api('/code/' + code, { key: '' }) : ended;
        nav(`/replay/${r.book.id}/${r.sessionId}?k=${r.ticket}`);
      } catch (e) { alert(e.message); }
    };
    return (
      <div className="center-screen">
        <div className="loading-card">
          <LuCheck className="loading-icon ok" />
          <h2>課堂已結束</h2>
          <p className="muted">你可以重溫老師在這節課的筆記。你自己的筆記已儲存在這部裝置。</p>
          <div className="row gap">
            <button className="btn" onClick={() => nav(CLASS_CODES ? '/student' : '/')}>{CLASS_CODES ? '我的班別' : '返回首頁'}</button>
            <button className="btn primary" onClick={openReview}><LuPlay /> 重溫課堂</button>
          </div>
        </div>
      </div>
    );
  }
  if (!bk.src) return <Loading title={book?.title || '正在加入課堂…'} {...bk} step={bk.step || (status === 'online' ? '' : '連線中…')} />;

  const locked = mode === 'lock';
  const away = !vis.includes(tPage);
  const header = (
    <>
      <button className="back-btn" onClick={() => { if (confirm('離開課堂？')) nav(CLASS_CODES ? '/student' : '/'); }}><LuChevronLeft /><span>離開</span></button>
      <div className="title">{book.title}</div>
      <div className="top-right">
        <StatusDot status={status} />
        <span className={'mode-chip ' + mode}>
          {locked ? <><LuLock /> 老師已鎖定頁面</> : mode === 'follow' ? <><LuNavigation /> 跟隨老師</> : <><LuBookOpen /> 自由閱讀</>}
        </span>
        <button className={'top-btn keep-label' + (showT ? ' on' : '')} onClick={() => setShowT(!showT)} title="顯示／隱藏老師筆記">{showT ? <LuEye /> : <LuEyeOff />} 老師</button>
        <button className={'top-btn keep-label' + (showMine ? ' on' : '')} onClick={() => setShowMine(!showMine)} title="顯示／隱藏我的筆記">{showMine ? <LuEye /> : <LuEyeOff />} 我的</button>
        <button className={'top-btn hand-btn' + (hand ? ' raised' : '')} onClick={() => { setHand(!hand); liveRef.current?.send({ type: 'hand', up: !hand }); }}>
          <LuHand /> {hand ? '已舉手' : '舉手'}
        </button>
        <span className="me">{name}</span>
      </div>
    </>
  );
  const floating = !locked && away && (
    <button className="float-btn" onClick={() => { setPage(tPage); if (tViewRef.current) setView({ ...tViewRef.current }); }}><LuNavigation /> 回到老師的頁面（第 {tPage} 頁）</button>
  );

  return (
    <Reader
      src={bk.src} page={page} onPage={setPage} navLocked={locked}
      layers={[{ store: teacher, hidden: !showT }, { store: mine, target: true, hidden: !showMine }]}
      drawTarget="mine" emit={emitMine} laser={laser} view={view}
      onVisible={(v) => setVis((o) => (o.join() === v.join() ? o : v))}
      header={header} floating={floating}
    />
  );
}

// =====================================================================
// Replay a recorded lesson (teacher or student with the lesson code)
// =====================================================================
export function Replay({ bookId, sid, k }) {
  const key = k || auth.token;
  const [rec, setRec] = useState(null);
  const [book, setBook] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [err, setErr] = useState(null);
  const store = useMemo(() => new AnnStore(), []);
  const [page, setPage] = useState(1);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [skipIdle, setSkipIdle] = useState(true);
  const [follow, setFollow] = useState(true);
  const [laser, setLaser] = useState(null);
  const eng = useRef({ idx: 0, time: 0 });
  const visRef = useRef([1]);
  const followRef = useRef(follow); followRef.current = follow;
  const [rView, setRView] = useState(null); // the teacher's recorded zoom/scroll

  useEffect(() => {
    (async () => {
      const r = await api(`/recordings/${bookId}/${sid}`, { key });
      const c = await api('/code/' + r.code, { key: '' });
      setRec(r); setBook(c.book); setTicket(c.ticket);
    })().catch((e) => setErr(e.message));
  }, [bookId, sid, key]);

  // virtual timeline: long pauses compressed when skipIdle is on
  const vt = useMemo(() => {
    if (!rec) return { times: [], total: 0 };
    const times = []; let v = 0, prev = 0;
    for (const e of rec.events) { const gap = e.t - prev; v += skipIdle && gap > 2500 ? 700 : gap; prev = e.t; times.push(v); }
    return { times, total: (times[times.length - 1] || 0) + 800 };
  }, [rec, skipIdle]);

  const seek = useCallback((time) => {
    if (!rec) return;
    const E = eng.current;
    if (time < E.time || E.time < 0) {
      store.replace(rec.snapshot); E.idx = 0; setLaser(null);
      if (followRef.current) { setPage(rec.initialState?.page || 1); setRView({ z: 1, x: 0.5, y: 0.5 }); }
    }
    let lastPage = null, lastLaser, lastView = null;
    while (E.idx < rec.events.length && vt.times[E.idx] <= time) {
      const e = rec.events[E.idx++];
      if (DRAW.has(e.type)) { store.apply(e); if (e.type === 'sb' && !visRef.current.includes(e.page)) lastPage = e.page; }
      else if (e.type === 'nav') lastPage = e.page;
      else if (e.type === 'view') lastView = { z: e.z, x: e.x, y: e.y };
      else if (e.type === 'laser') lastLaser = { page: e.page, x: e.x, y: e.y };
      else if (e.type === 'laseroff') lastLaser = null;
    }
    if (lastPage && followRef.current) setPage(lastPage);
    if (lastView && followRef.current) setRView(lastView);
    if (lastLaser !== undefined) setLaser(lastLaser);
    E.time = time; setT(time);
  }, [rec, vt, store]);

  useEffect(() => { if (rec) { eng.current = { idx: 0, time: -1 }; seek(0); } }, [rec, vt]); // eslint-disable-line

  useEffect(() => {
    if (!playing) return;
    let raf, last = performance.now();
    const tick = (now) => {
      const nt = Math.min(vt.total, eng.current.time + (now - last) * speed); last = now;
      seek(nt);
      if (nt >= vt.total) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, seek, vt.total]);

  const mine = usePersistentStore(book ? `ebook.notes.${book.id}` : null);
  const bk = useBook(book, ticket);
  if (err) return <Loading title="無法開啟課堂記錄" error={err} onBack={() => history.back()} />;
  if (!bk.src) return <Loading title={book?.title} {...bk} />;

  const header = (
    <>
      <button className="back-btn" onClick={() => nav(auth.token && !k ? '/records' : CLASS_CODES ? '/student' : '/')}><LuChevronLeft /><span>{auth.token && !k ? '課堂記錄' : CLASS_CODES ? '我的班別' : '返回'}</span></button>
      <div className="title">{book.title}</div>
      <div className="top-right">
        <span className="mode-chip"><LuPlay /> 課堂重溫 · {new Date(rec.startedAt).toLocaleString('zh-HK', { dateStyle: 'medium', timeStyle: 'short' })}</span>
      </div>
    </>
  );
  const floating = (
    <div className="timeline">
      <button className="play" onClick={() => { if (t >= vt.total) seek(0); setPlaying(!playing); }} aria-label={playing ? '暫停' : '播放'}>{playing ? <LuPause /> : <LuPlay />}</button>
      <span className="time">{fmtT(t)} / {fmtT(vt.total)}</span>
      <input type="range" min={0} max={vt.total} step={100} value={Math.min(t, vt.total)} onChange={(e) => seek(+e.target.value)} aria-label="時間" />
      <select value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="速度">
        <option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option><option value={8}>8×</option>
      </select>
      <label className="chk"><input type="checkbox" checked={skipIdle} onChange={(e) => setSkipIdle(e.target.checked)} /> 跳過停頓</label>
      <label className="chk"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> 跟隨翻頁</label>
    </div>
  );
  return (
    <Reader
      src={bk.src} page={page} onPage={(p) => { setPage(p); }}
      layers={[{ store }, { store: mine, target: true }]} drawTarget="mine" emit={(m) => mine.apply(m)}
      laser={laser} view={rView} onVisible={(v) => { visRef.current = v; }}
      header={header} floating={floating}
    />
  );
}
const fmtT = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
