import React, { useState } from 'react';
import { LuBookOpen, LuGraduationCap, LuUserRound, LuArrowRight } from 'react-icons/lu';
import { api, auth } from './api.js';
import { nav } from './router.js';

export function Home({ code: initialCode }) {
  const [tab, setTab] = useState(initialCode !== undefined ? 'student' : (auth.token ? 'teacher' : 'student'));
  const [code, setCode] = useState(initialCode || '');
  const [name, setName] = useState(() => localStorage.getItem('ebook.name') || '');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const join = async (e) => {
    e.preventDefault(); setMsg('');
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
        {tab === 'student' ? (
          <form onSubmit={join}>
            <label>課堂代碼</label>
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" autoFocus={!initialCode} />
            <label>姓名</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：陳小明" maxLength={30} autoFocus={!!initialCode} />
            {msg && <p className="error">{msg}</p>}
            <button className="btn primary wide" disabled={busy}>進入課堂 <LuArrowRight /></button>
            <p className="muted small center">課堂結束後，用同一個代碼可以重溫老師的筆記。</p>
          </form>
        ) : auth.token ? (
          <div className="form">
            <p>你已登入。</p>
            <button className="btn primary wide" onClick={() => nav('/library')}>進入我的書櫃 <LuArrowRight /></button>
            <button className="btn wide ghost" onClick={() => { auth.token = ''; setTab('teacher'); setPw(''); setMsg('已登出'); }}>登出</button>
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
