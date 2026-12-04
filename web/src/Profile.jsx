import React, { useEffect, useState } from 'react';
import { LuChevronLeft, LuLogOut, LuCheck, LuBookOpen } from 'react-icons/lu';
import { PROFILE, getProfile, saveProfile, signOutAll } from './api.js';
import { nav } from './router.js';

const ROLE = { admin: '管理員', teacher: '老師', student: '學生' };

// 個人資料: everyone can set the name shown to teachers and classmates; students can add a class number
export function Profile() {
  const [p, setP] = useState(null);
  const [name, setName] = useState('');
  const [classNo, setClassNo] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!PROFILE) { setErr('這個版本沒有個人資料頁。'); return; }
    getProfile().then((x) => { setP(x); setName(x.name || ''); setClassNo(x.classNo || ''); })
      .catch((e) => { if (e.status === 401) nav('/'); else setErr(e.message); });
  }, []);

  const home = () => nav(p && p.role !== 'student' ? '/library' : '/student');
  const dirty = p && name.trim() !== (p.name || '');
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setErr(''); setBusy(true);
    try {
      const me = await saveProfile({ name, classNo });
      setP((x) => ({ ...x, ...me })); setName(me.name); setClassNo(me.classNo || '');
      setMsg('已儲存。你在所有班別的名稱都已更新。');
    } catch (er) { setErr(er.message); } finally { setBusy(false); }
  };

  return (
    <div className="library">
      <header className="lib-head app-nav">
        <div className="brand"><LuBookOpen /> <span className="brand-name">課堂電子書</span></div>
        <div className="spacer" />
        <button className="btn ghost" onClick={async () => { await signOutAll(); nav('/'); }}><LuLogOut /> <span className="hide-sm">登出</span></button>
      </header>
      <div className="profile-page">
        <button className="btn ghost small back" onClick={home}><LuChevronLeft /> 返回我的班別</button>
        <h1 className="lib-title">個人資料</h1>
        {err && <p className="error">{err}</p>}
        {!p ? (!err && <p className="muted">載入中…</p>) : (
          <form className="profile-card" onSubmit={save}>
            <div className="profile-top">
              {p.photo ? <img className="profile-photo" src={p.photo} alt="" referrerPolicy="no-referrer" /> : <span className="profile-photo ph">{(name || p.email || '?').slice(0, 1)}</span>}
              <div>
                <b>{name || p.name}</b>
                <span>{p.email}</span>
                <span className={'role-badge ' + p.role}>{ROLE[p.role]}</span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="pf-name">顯示名稱</label>
              <input id="pf-name" value={name} onChange={(e) => { setName(e.target.value); setMsg(''); }} maxLength={30} placeholder="例如：陳小明" />
              {p.googleName && name.trim() !== p.googleName && <p className="hint"><button type="button" className="link" onClick={() => setName(p.googleName)}>改回 Google 名稱（{p.googleName}）</button></p>}
            </div>

            <div className="field readonly">
              <label>{p.role === 'student' ? '我的班別' : '任教班別'}</label>
              {(() => {
                const list = p.role === 'student' ? p.joined : p.teach;
                const extra = p.role !== 'student' ? p.joined : [];
                if (!list.length && !extra.length) return <p className="muted">{p.role === 'student' ? '還未加入任何班別。' : '還未有任教班別。'}</p>;
                return (
                  <div className="class-chips">
                    {list.map((c) => <button type="button" key={c.id} className="class-chip" onClick={() => nav(p.role === 'student' ? '/student' : '/library')}>{c.name}</button>)}
                    {extra.map((c) => <span key={'j' + c.id} className="class-chip ghost" title="以學生身份加入">{c.name}（學生）</span>)}
                  </div>
                );
              })()}
            </div>

            <div className="field readonly">
              <label>Google 帳戶</label>
              <p>{p.email}<span className="hint"> · 頭像和電郵來自 Google 帳戶，不能在這裏更改。</span></p>
            </div>

            {msg && <p className="notice">{msg}</p>}
            <div className="profile-actions">
              <button className="btn primary" disabled={busy || !dirty || !name.trim()}><LuCheck /> {busy ? '儲存中…' : '儲存'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
