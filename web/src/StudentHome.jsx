import React, { useEffect, useMemo, useState } from 'react';
import { LuBookOpen, LuPlay, LuRadio, LuPlus, LuLogOut, LuArrowRight } from 'react-icons/lu';
import { myStudentClasses, watchClassLive, leaveClass, bookTitle, currentAccount, signOutAll } from './api.js';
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

  const load = () => myStudentClasses().then((c) => { setClasses(c); if (!c.length) nav('/join'); }).catch((e) => setErr(e.message));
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
  const groups = useMemo(() => { const g = []; for (const l of past) { const k = dayKey(l.startedAt); if (!g.length || g[g.length - 1][0] !== k) g.push([k, []]); g[g.length - 1][1].push(l); } return g; }, [cls, classes]);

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
        <button className="btn ghost" onClick={() => nav('/join')}><LuPlus /> <span className="hide-sm">加入班別</span></button>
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

          {groups.map(([day, rows]) => (
            <section key={day}>
              <h2 className="group-title">{day}</h2>
              <ul className="grouped">
                {rows.map((l) => (
                  <li key={l.code}>
                    <div className="rec-row">
                      <div className="rec-time">{timeOf(l.startedAt)}</div>
                      <div className="rec-main">
                        <strong>{l.bookTitle}</strong>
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
    </div>
  );
}
