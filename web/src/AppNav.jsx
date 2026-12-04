import React from 'react';
import { LuBookOpen, LuLogOut, LuLibrary, LuHistory, LuShieldCheck } from 'react-icons/lu';
import { signOutAll, PROFILE } from './api.js';
import { nav } from './router.js';

// Top bar shared by the teacher pages: 我的班別 / 課堂記錄 / 管理 (admins only).
export function AppNav({ active, me, children }) {
  const tabs = [['library', '我的班別', LuLibrary], ['records', '課堂記錄', LuHistory], ...(me?.isAdmin ? [['admin', '管理', LuShieldCheck]] : [])];
  return (
    <header className="lib-head app-nav">
      <div className="brand"><LuBookOpen /> <span className="brand-name">課堂電子書</span></div>
      <nav className="seg nav-seg" aria-label="頁面">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} className={active === id ? 'on' : ''} onClick={() => nav('/' + id)} aria-current={active === id ? 'page' : undefined}><Icon /> {label}</button>
        ))}
      </nav>
      <div className="spacer" />
      {children}
      {me && (
        <button type="button" className="me-chip as-btn" title={PROFILE ? '個人資料 · ' + me.email : me.email} onClick={() => PROFILE && nav('/profile')}>
          {me.photo ? <img src={me.photo} alt="" referrerPolicy="no-referrer" /> : <span className="avatar sm">{(me.name || '?').slice(0, 1)}</span>}
          <span className="me-name">{me.name}{me.isAdmin && <em>管理員</em>}</span>
        </button>
      )}
      <button className="btn ghost" onClick={async () => { await signOutAll(); nav('/'); }}><LuLogOut /> <span className="hide-sm">登出</span></button>
    </header>
  );
}
