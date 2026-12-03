import React, { useEffect, useState } from 'react';
import { LuBookOpen, LuGraduationCap, LuUserRound, LuArrowRight } from 'react-icons/lu';
import { api, auth, LOGIN, googleSignIn, signOutAll, CLASS_CODES, joinClass, hasStudentClasses, STUDENT_GOOGLE, studentSignIn, currentAccount, UNIFIED_LOGIN, signIn, whoAmI } from './api.js';
import { nav } from './router.js';

export function Home({ code: initialCode }) {
  if (UNIFIED_LOGIN) return <OneLogin initialCode={initialCode} />;
  return <TwoTabHome initialCode={initialCode} />;
}

function Hero() {
  return (
    <section className="hero">
      <div className="brand"><LuBookOpen /> 課堂電子書</div>
      <h1>同一頁，<br />一起學。</h1>
      <p>老師翻頁，全班同步；老師的筆記即時出現在每位學生的 iPad 上，課後還可以重溫。</p>
      <ul className="hero-points">
        <li>支援出版社 PDF 及 EPUB 電子書</li>
        <li>鎖定 · 跟隨 · 自由閱讀 三種同步模式</li>
        <li>Apple Pencil 書寫、螢光筆、雷射筆</li>
      </ul>
    </section>
  );
}

// One Google sign-in for everyone. Teachers and admins (on the teacher/admin lists) go to their classes;
// everyone else is a student and joins a class with its class code.
function OneLogin({ initialCode }) {
  const [me, setMe] = useState(undefined); // undefined = checking, null = signed out
  const [code, setCode] = useState(initialCode || '');
  const [name, setName] = useState('');
  const [joined, setJoined] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const route = async (m, auto) => {
    setMe(m); if (!m) return;
    setName((n) => n || m.name || '');
    const j = await hasStudentClasses(); setJoined(j);
    if (initialCode) return; // came from a class link: stay to join
    if (m.role === 'teacher') nav('/library');
    else if (j) nav('/student');
    else if (!auto) setMsg('');
  };
  useEffect(() => { whoAmI().then((m) => route(m, true)).catch(() => setMe(null)); }, []);
  const login = async () => {
    setMsg(''); setBusy(true);
    try { await route(await signIn(), false); }
    catch (err) { setMsg(/popup-closed|cancelled/.test(err.code || err.message) ? '' : err.message); }
    finally { setBusy(false); }
  };
  const logout = async () => { await signOutAll(); setMe(null); setJoined(false); setName(''); setMsg(''); };
  const join = async (e) => {
    e.preventDefault(); setMsg(''); setBusy(true);
    try { await joinClass(code, name); nav('/student'); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="home">
      <Hero />
      <section className="login-card">
        {me === undefined ? <p className="muted center pad">載入中…</p> : !me ? (
          <div className="form one-login">
            <h2>登入</h2>
            <p className="muted">老師和學生都用學校的 Google 帳戶登入。{code ? ` 登入後會用班別代碼 ${code} 加入班別。` : ''}</p>
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" onClick={login} disabled={busy}><GoogleG /> 使用 Google 帳戶登入</button>
          </div>
        ) : (
          <form onSubmit={join}>
            <div className="acct-row">
              {me.photo ? <img src={me.photo} alt="" referrerPolicy="no-referrer" /> : <span className="acct-ph">{(me.name || me.email || '?').slice(0, 1)}</span>}
              <div><b>{me.name || me.email}</b><span>{me.email}{me.role === 'teacher' ? (me.isAdmin ? ' · 管理員' : ' · 老師') : ''}</span></div>
              <button type="button" className="btn small ghost" onClick={logout}>登出</button>
            </div>
            {me.role === 'teacher' && <button type="button" className="btn primary wide" onClick={() => nav('/library')}>進入我的班別 <LuArrowRight /></button>}
            {me.role !== 'teacher' && joined && <button type="button" className="btn wide" onClick={() => nav('/student')}>進入我的班別 <LuArrowRight /></button>}
            {(me.role !== 'teacher' || code) && (
              <>
                <p className="muted small center">{joined || me.role === 'teacher' ? '用班別代碼加入另一個班別：' : '輸入老師給你的班別代碼加入班別：'}</p>
                <label>班別代碼</label>
                <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" autoFocus={!code} />
                <label>姓名</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：陳小明" maxLength={30} />
                {msg && <p className="error">{msg}</p>}
                <button className={'btn wide ' + (me.role === 'teacher' ? '' : 'primary')} disabled={busy}>加入班別 <LuArrowRight /></button>
              </>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

function TwoTabHome({ initialCode }) {
  const [tab, setTab] = useState(initialCode !== undefined ? 'student' : (auth.token ? 'teacher' : 'student'));
  const [code, setCode] = useState(initialCode || '');
  const [name, setName] = useState(() => localStorage.getItem('ebook.name') || '');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [joined, setJoined] = useState(false);
  const [acct, setAcct] = useState(null);
  const [acctReady, setAcctReady] = useState(!STUDENT_GOOGLE);
  const refreshAcct = async () => {
    if (STUDENT_GOOGLE) {
      const a = await currentAccount();
      setAcct(a); setAcctReady(true);
      if (a) setName((n) => n || a.name);
    }
    if (CLASS_CODES) setJoined(await hasStudentClasses());
  };
  useEffect(() => { refreshAcct(); }, []);
  const studentGoogle = async () => {
    setMsg(''); setBusy(true);
    try {
      const a = await studentSignIn();
      if (a?.name) setName(a.name);
      await refreshAcct();
    } catch (err) { setMsg(/popup-closed|cancelled/.test(err.code || err.message) ? '' : err.message); }
    finally { setBusy(false); }
  };
  const studentOut = async () => { await signOutAll(); setAcct(null); setJoined(false); setName(''); };
  const join = async (e) => {
    e.preventDefault(); setMsg('');
    if (CLASS_CODES) {
      setBusy(true);
      try { await joinClass(code, name); nav('/student'); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
      return;
    }
    const c = code.replace(/\D/g, '');
    if (c.length !== 6) return setMsg('請輸入 6 位數字的課堂代碼');
    if (!name.trim()) return setMsg('請輸入你的姓名');
    setBusy(true);
    try {
      const r = await api('/code/' + c, { key: '' });
      localStorage.setItem('ebook.name', name.trim());
      if (r.live) nav('/c/' + c);
      else if (confirm('這節課已經結束。要重溫老師的筆記嗎？')) nav(`/replay/${r.book.id}/${r.sessionId}?k=${r.ticket}`);
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  };
  const google = async () => {
    setMsg(''); setBusy(true);
    try { await googleSignIn(); nav('/library'); }
    catch (err) { setMsg(/popup-closed|cancelled/.test(err.code || err.message) ? '' : err.message); } finally { setBusy(false); }
  };
  const login = async (e) => {
    e.preventDefault(); setMsg(''); setBusy(true);
    try { const r = await api('/login', { method: 'POST', body: { password: pw }, key: '' }); auth.token = r.token; nav('/library'); }
    catch (err) { setMsg(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="home">
      <section className="hero">
        <div className="brand"><LuBookOpen /> 課堂電子書</div>
        <h1>同一頁，<br />一起學。</h1>
        <p>老師翻頁，全班同步；老師的筆記即時出現在每位學生的 iPad 上，課後還可以重溫。</p>
        <ul className="hero-points">
          <li>支援出版社 PDF 及 EPUB 電子書</li>
          <li>鎖定 · 跟隨 · 自由閱讀 三種同步模式</li>
          <li>Apple Pencil 書寫、螢光筆、雷射筆</li>
        </ul>
      </section>
      <section className="login-card">
        <div className="seg big">
          <button className={tab === 'student' ? 'on' : ''} onClick={() => { setTab('student'); setMsg(''); }}><LuUserRound /> 學生</button>
          <button className={tab === 'teacher' ? 'on' : ''} onClick={() => { setTab('teacher'); setMsg(''); }}><LuGraduationCap /> 老師</button>
        </div>
        {tab === 'student' && STUDENT_GOOGLE && !acct ? (
          <div className="form">
            <p className="muted">學生請先用學校的 Google 帳戶登入，然後輸入老師給你的班別代碼。</p>
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" onClick={studentGoogle} disabled={busy || !acctReady}>
              <GoogleG /> 使用 Google 帳戶登入
            </button>
            {code && <p className="muted small center">登入後會用班別代碼 {code} 加入班別。</p>}
          </div>
        ) : tab === 'student' ? (
          <form onSubmit={join}>
            {STUDENT_GOOGLE && acct && (
              <div className="acct-row">
                {acct.photo ? <img src={acct.photo} alt="" referrerPolicy="no-referrer" /> : <span className="acct-ph">{(acct.name || acct.email || '?').slice(0, 1)}</span>}
                <div><b>{acct.name || '學生'}</b><span>{acct.email}</span></div>
                <button type="button" className="btn small ghost" onClick={studentOut}>登出</button>
              </div>
            )}
            {CLASS_CODES && joined && (
              <button type="button" className="btn wide" onClick={() => nav('/student')}>進入我的班別 <LuArrowRight /></button>
            )}
            {CLASS_CODES && joined && <p className="muted small center">或者用新的班別代碼加入另一個班別：</p>}
            <label>{CLASS_CODES ? '班別代碼' : '課堂代碼'}</label>
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" autoFocus={!initialCode} />
            <label>姓名</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：陳小明" maxLength={30} autoFocus={!!initialCode} />
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" disabled={busy}>{CLASS_CODES ? '加入班別' : '進入課堂'} <LuArrowRight /></button>
            <p className="muted small center">{CLASS_CODES ? '班別代碼只需輸入一次。加入後，老師上課時會自動出現，舊的課堂也可以隨時重溫。' : '課堂結束後，用同一個代碼可以重溫老師的筆記。'}</p>
          </form>
        ) : auth.token ? (
          <div className="form">
            <p>你已登入。</p>
            <button className="btn primary wide" onClick={() => nav('/library')}>進入我的書櫃 <LuArrowRight /></button>
            <button className="btn wide ghost" onClick={async () => { await signOutAll(); setTab('teacher'); setPw(''); setMsg('已登出'); }}>登出</button>
          </div>
        ) : LOGIN === 'google' ? (
          <div className="form">
            <p className="muted">老師請用學校或已登記的 Google 帳戶登入。</p>
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" onClick={google} disabled={busy}>
              <GoogleG />
              使用 Google 帳戶登入
            </button>
          </div>
        ) : (
          <form onSubmit={login}>
            <label>老師密碼</label>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus placeholder="••••••••" />
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" disabled={busy}>登入 <LuArrowRight /></button>
          </form>
        )}
      </section>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.7-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z"/></svg>
  );
}
