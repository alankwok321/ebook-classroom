import React, { useEffect, useMemo, useState } from 'react';
import { LuBookOpen, LuPlay, LuRadio, LuPlus, LuLogOut, LuArrowRight, LuChevronLeft, LuChevronRight, LuX, LuUsers } from 'react-icons/lu';
import { myStudentClasses, watchClassLive, leaveClass, bookTitle, currentAccount, signOutAll, joinClass } from './api.js';
import { nav } from './router.js';

const dayKey = (t) => new Date(t).toLocaleDateString('zh-HK', { month: 'long', day: 'numeric', weekday: 'short' });
const timeOf = (t) => new Date(t).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' });

// 學生「我的班別」: classes joined with a class code; live lesson banner + all past lessons
export function StudentHome() {
  const [classes, setClasses] = useState(null);
  const [sel, setSel] = useState(() => localStorage.getItem('ebook.sclass') || '');
  const [live, setLive] = useState({});
  const [titles, setTitles] = useState({});
  const [err, setErr] = useState('');
  const [acct, setAcct] = useState(null);
  useEffect(() => { currentAccount().then(setAcct).catch(() => {}); }, []);
  const logout = async () => { await signOutAll(); try { localStorage.removeItem('ebook.sclass'); } catch {} nav('/join'); };

  const load = () => myStudentClasses().then(async (c) => {
    setClasses(c);
    if (!c.length) { if (await currentAccount()) openJoin(); else nav('/'); }
  }).catch((e) => setErr(e.message));

  // 加入班別 pop-up
  const [joinOpen, setJoinOpen] = useState(false);
  const [jCode, setJCode] = useState('');
  const [jName, setJName] = useState('');
  const [jErr, setJErr] = useState('');
  const [jBusy, setJBusy] = useState(false);
  const openJoin = () => { setJCode(''); setJErr(''); setJoinOpen(true); };
  const doJoin = async (e) => {
    e.preventDefault(); setJErr(''); setJBusy(true);
    try {
      const cid = await joinClass(jCode, jName || cls?.myName || acct?.name || '');
      setJoinOpen(false); setSel(cid); localStorage.setItem('ebook.sclass', cid);
      await load();
    } catch (er) { setJErr(er.message); } finally { setJBusy(false); }
  };
  useEffect(() => { if (!jName) setJName(cls?.myName || acct?.name || ''); }, [cls?.myName, acct?.name]); // eslint-disable-line
  useEffect(() => { load(); }, []);
  const cls = useMemo(() => classes?.find((c) => c.id === sel) || classes?.[0] || null, [classes, sel]);
  useEffect(() => { if (cls) localStorage.setItem('ebook.sclass', cls.id); }, [cls?.id]);

  // live lessons update by themselves when the teacher starts or ends a lesson
  useEffect(() => {
    if (!cls) return undefined;
    setLive({});
    let first = true;
    const off = watchClassLive(cls.id, (l) => {
      setLive(l);
      Object.keys(l).forEach((bid) => { if (!titles[bid]) bookTitle(bid).then((t) => setTitles((x) => ({ ...x, [bid]: t }))); });
      if (!first) load(); // refresh the list when a lesson starts/ends
      first = false;
    });
    return off;
  }, [cls?.id]);

  const enter = (code) => { try { localStorage.setItem('ebook.name', cls.myName); } catch {} nav('/c/' + code); };
  const past = (cls?.lessons || []).filter((l) => l.endedAt);
  // records are picked by book first, then by lesson
  const [book, setBookRaw] = useState(() => { try { return sessionStorage.getItem('ebook.sbook') || ''; } catch { return ''; } });
  const setBook = (b) => { setBookRaw(b); try { sessionStorage.setItem('ebook.sbook', b); } catch {} };
  const books = useMemo(() => {
    const m = new Map();
    for (const l of past) {
      if (!m.has(l.bookId)) m.set(l.bookId, { id: l.bookId, title: l.bookTitle, cover: l.bookCover, format: l.bookFormat, lessons: [] });
      m.get(l.bookId).lessons.push(l);
    }
    return [...m.values()]; // past is newest first, so books are ordered by their latest lesson
  }, [cls, classes]);
  const curBook = books.find((b) => b.id === book) || null;
  const shown = curBook ? curBook.lessons : [];
  const groups = useMemo(() => { const g = []; for (const l of shown) { const k = dayKey(l.startedAt); if (!g.length || g[g.length - 1][0] !== k) g.push([k, []]); g[g.length - 1][1].push(l); } return g; }, [curBook]);

  return (
    <div className="library">
      <header className="lib-head app-nav">
        <div className="brand"><LuBookOpen /> <span className="brand-name">課堂電子書</span></div>
        <div className="spacer" />
        {cls && (
          <span className="me-chip" title={acct?.email || ''}>
            {acct?.photo ? <img className="avatar sm" src={acct.photo} alt="" referrerPolicy="no-referrer" /> : <span className="avatar sm">{cls.myName.slice(0, 1)}</span>}
            <span className="me-name">{cls.myName}</span>
          </span>
        )}
        <button className="btn ghost" onClick={openJoin}><LuPlus /> <span className="hide-sm">加入班別</span></button>
        <button className="btn ghost" onClick={logout}><LuLogOut /> <span className="hide-sm">登出</span></button>
      </header>

      <div className="page-head">
        <div>
          <h1 className="lib-title">{cls ? cls.name : '我的班別'}</h1>
          {cls && <p className="lib-sub">{past.length} 節課堂可以重溫</p>}
        </div>
      </div>

      {classes && classes.length > 1 && (
        <div className="class-tabs" role="tablist" aria-label="班別">
          {classes.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === cls?.id} className={'class-tab' + (c.id === cls?.id ? ' on' : '')} onClick={() => setSel(c.id)}>{c.name}</button>
          ))}
        </div>
      )}
      {err && <p className="error pad">{err}</p>}
      {classes === null && !err && <p className="muted pad center">載入中…</p>}

      {cls && (
        <div className="records">
          {Object.entries(live).map(([bid, code]) => (
            <button key={code} className="live-banner" onClick={() => enter(code)}>
              <span className="live-icon"><LuRadio /></span>
              <span className="lb-text"><b>老師正在上課</b><span>{titles[bid] || '課堂進行中'}</span></span>
              <span className="lb-go">進入課堂 <LuArrowRight /></span>
            </button>
          ))}
          {Object.keys(live).length === 0 && <div className="quiet-card"><LuRadio /> 現在沒有課堂進行中。老師開始上課時，這裏會自動出現「進入課堂」。</div>}

          {!curBook && books.length > 0 && (
            <>
              <h2 className="group-title">課堂記錄 · 選擇書本</h2>
              <div className="shelf student-shelf">
                {books.map((b) => (
                  <article key={b.id} className="book-card" onClick={() => setBook(b.id)}>
                    <div className="cover">
                      {b.cover ? <img src={b.cover} alt="" /> : <div className="cover-ph"><span>{b.title}</span></div>}
                      {b.format && <span className={'fmt ' + b.format}>{b.format.toUpperCase()}</span>}
                    </div>
                    <div className="book-title">{b.title}</div>
                    <div className="muted small">{b.lessons.length} 節課堂 · 最近 {new Date(b.lessons[0].startedAt).toLocaleDateString('zh-HK', { month: 'numeric', day: 'numeric' })}</div>
                  </article>
                ))}
              </div>
            </>
          )}
          {curBook && (
            <div className="book-head">
              <button className="btn ghost small" onClick={() => setBook('')}><LuChevronLeft /> 全部書本</button>
              <div className="book-head-main">
                {curBook.cover ? <img src={curBook.cover} alt="" /> : <span className="cover-ph mini" />}
                <div><b>{curBook.title}</b><span className="muted small">{curBook.lessons.length} 節課堂可以重溫</span></div>
              </div>
            </div>
          )}
          {groups.map(([day, rows]) => (
            <section key={day}>
              <h2 className="group-title">{day}</h2>
              <ul className="grouped">
                {rows.map((l) => (
                  <li key={l.code}>
                    <div className="rec-row">
                      <div className="rec-time">{timeOf(l.startedAt)}</div>
                      <div className="rec-main">
                        <strong>第 {curBook.lessons.length - curBook.lessons.indexOf(l)} 節</strong>
                        <span className="muted small">{l.teacherName}{l.teacherName && ' · '}{Math.max(1, Math.round((l.endedAt - l.startedAt) / 60000))} 分鐘</span>
                      </div>
                      <button className="btn small primary" onClick={() => nav(`/replay/${l.bookId}/${l.code}?k=fb`)}><LuPlay /> 重溫</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {past.length === 0 && <p className="muted center pad">還沒有已完成的課堂。</p>}

          <p className="center" style={{ marginTop: 28 }}>
            <button className="btn ghost small" onClick={async () => { if (confirm(`離開「${cls.name}」？之後要用班別代碼才可以再加入。`)) { await leaveClass(cls.id); setSel(''); load(); } }}><LuLogOut /> 離開這個班別</button>
          </p>
        </div>
      )}
      {classes && classes.length === 0 && !joinOpen && (
        <div className="empty" onClick={openJoin}>
          <LuUsers />
          <h3>你還未加入任何班別</h3>
          <p>按這裏輸入老師給你的班別代碼。如果老師已用你的電郵把你加入班別，請稍後再重新整理。</p>
        </div>
      )}
      {joinOpen && (
        <div className="modal-bg" onClick={() => classes?.length && setJoinOpen(false)}>
          <form className="modal narrow join-modal" onClick={(e) => e.stopPropagation()} onSubmit={doJoin}>
            {classes?.length > 0 && <button type="button" className="icon-btn close" onClick={() => setJoinOpen(false)} aria-label="關閉"><LuX /></button>}
            <h2>加入班別</h2>
            <p className="muted">輸入老師給你的 6 位數班別代碼。</p>
            <label className="sub-h">班別代碼</label>
            <input className="code-input" value={jCode} onChange={(e) => { setJCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setJErr(''); }} inputMode="numeric" placeholder="000000" autoFocus />
            <label className="sub-h">姓名</label>
            <input value={jName} onChange={(e) => setJName(e.target.value)} placeholder="例如：陳小明" maxLength={30} />
            {jErr && <p className="error">{jErr}</p>}
            <div className="modal-foot">
              {classes?.length > 0 && <button type="button" className="btn" onClick={() => setJoinOpen(false)}>取消</button>}
              <button className="btn primary" disabled={jBusy || jCode.length !== 6}>{jBusy ? '加入中…' : '加入班別'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
