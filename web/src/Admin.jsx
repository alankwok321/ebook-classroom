import React, { useEffect, useMemo, useState } from 'react';
import { LuChevronRight, LuPlus, LuTrash2, LuPencil, LuX, LuUserPlus, LuBookOpen, LuRefreshCw } from 'react-icons/lu';
import { listClasses, listAllBooks, listTeachers, resetClassCode, removeStudent, CLASS_CODES, saveClass, deleteClass, setClassTeacher, setClassBook, addTeacher, removeTeacher, setAdmin, api, coverUrl, CLASSES } from './api.js';
import { nav } from './router.js';
import { AppNav } from './AppNav.jsx';
import { useMe } from './Library.jsx';

function Switch({ checked, onChange, label, disabled }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={'switch' + (checked ? ' on' : '')} onClick={() => onChange(!checked)} disabled={disabled}><i /></button>
  );
}

// 管理 — admins manage teachers, classes and books
export function Admin() {
  const me = useMe();
  const [tab, setTab] = useState(() => localStorage.getItem('ebook.adminTab') || 'classes');
  const [classes, setClasses] = useState([]);
  const [books, setBooks] = useState({});
  const [teachers, setTeachers] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [newClass, setNewClass] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newAdmin, setNewAdmin] = useState(false);
  const [openId, setOpenId] = useState(null);

  useEffect(() => { localStorage.setItem('ebook.adminTab', tab); }, [tab]);
  useEffect(() => { if (me && !me.isAdmin) nav('/library'); }, [me]);
  const load = async () => {
    try {
      const [c, b, t] = await Promise.all([listClasses({ all: true }), listAllBooks(), listTeachers()]);
      setClasses(c); setBooks(b); setTeachers(t); setErr('');
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { if (me?.isAdmin) load(); }, [me]);
  const run = async (fn) => { setBusy(true); try { await fn(); await load(); } catch (e) { alert(e.message); } finally { setBusy(false); } };

  const bookList = useMemo(() => Object.values(books).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), [books]);
  const classesOf = (bookId) => classes.filter((c) => c.books.includes(bookId));

  if (!me?.isAdmin) return <div className="library" />;
  return (
    <div className="library">
      <AppNav active="admin" me={me} />
      <div className="page-head">
        <div>
          <h1 className="lib-title">管理</h1>
          <p className="lib-sub">{classes.length} 個班別 · {teachers.length} 位老師 · {bookList.length} 本書</p>
        </div>
        <div className="seg big admin-seg" role="tablist">
          {[['classes', '班別'], ['teachers', '老師'], ['books', '書本']].map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}
        </div>
      </div>
      {!CLASSES && <p className="notice">這個版本沒有帳戶系統，管理功能只在 Firebase 版本提供。</p>}
      {err && <p className="error pad">{err}</p>}

      {tab === 'classes' && (
        <div className="admin-body">
          <form className="add-row" onSubmit={(e) => { e.preventDefault(); if (newClass.trim()) run(async () => { await saveClass(null, { name: newClass.trim() }); setNewClass(''); }); }}>
            <input value={newClass} onChange={(e) => setNewClass(e.target.value)} placeholder="新班別名稱，例如：5A 常識" maxLength={60} />
            <button className="btn primary" disabled={busy || !newClass.trim()}><LuPlus /> 新增班別</button>
          </form>
          {classes.length === 0 && <p className="muted center pad">還沒有班別。</p>}
          <div className="class-cards">
            {classes.map((c) => {
              const freeTeachers = teachers.filter((t) => !c.teachers.includes(t.email));
              const freeBooks = bookList.filter((b) => !c.books.includes(b.id));
              return (
                <section key={c.id} className={'card' + (openId === c.id ? ' open' : '')}>
                  <div className="card-head">
                    <button type="button" className="card-toggle" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                      <LuChevronRight className="chev" />
                      <h3>{c.name}</h3>
                      {Object.keys(c.live).length > 0 && <span className="live-text">● 上課中</span>}
                      <span className="muted small card-meta">{c.students.length} 位學生 · {c.teachers.length} 位老師 · {c.books.length} 本書</span>
                    </button>
                    <button className="icon-btn" title="重新命名" aria-label="重新命名" onClick={() => { const n = prompt('班別名稱', c.name); if (n && n.trim()) run(() => saveClass(c.id, { name: n.trim() })); }}><LuPencil /></button>
                    <button className="icon-btn danger" title="刪除班別" aria-label="刪除班別" onClick={() => { if (confirm(`刪除班別「${c.name}」？班內的老師筆記會刪除；書本和課堂記錄會保留。`)) run(() => deleteClass(c.id)); }}><LuTrash2 /></button>
                  </div>
                  {openId !== c.id && <div className="card-preview muted small">{c.students.length ? c.students.map((x) => x.name).join('、') : '未有學生加入'}{c.invites?.length > 0 && ` · ${c.invites.length} 位等待加入`}</div>}
                  {openId === c.id && <div className="card-body">
                  {CLASS_CODES && (
                    <div className="card-sec">
                      <span className="sec-label">代碼</span>
                      <div className="chips">
                        {c.joinCode ? <b className="code-mono">{c.joinCode.replace(/(\d{3})(\d{3})/, '$1 $2')}</b> : <span className="muted small">未有</span>}
                        <button className="btn small" onClick={() => { if (!c.joinCode || confirm('換一個新的班別代碼？舊代碼會失效，已加入的學生不受影響。')) run(() => resetClassCode(c.id)); }}><LuRefreshCw /> {c.joinCode ? '更換' : '產生'}</button>
                      </div>
                    </div>
                  )}
                  {CLASS_CODES && (
                    <div className="card-sec">
                      <span className="sec-label">學生</span>
                      <div className="chips">
                        {c.students.length === 0 && !c.invites?.length && <span className="muted small">未有學生加入</span>}
                        {c.students.map((s) => <span key={s.uid} className="chip" title={s.email || ''}>{s.classNo && <span className="class-no">{s.classNo}</span>}{s.name}{s.email && <span className="roster-email">{s.email}</span>}<button aria-label={'移出 ' + s.name} onClick={() => { if (confirm(`把 ${s.name} 移出 ${c.name}？`)) run(() => removeStudent(c.id, s.uid)); }}><LuX /></button></span>)}
                        {(c.invites || []).map((v) => <span key={v.email} className="chip pending" title="等待學生第一次登入">{v.email}<span className="roster-email">等待加入</span></span>)}
                      </div>
                    </div>
                  )}
                  <div className="card-sec">
                    <span className="sec-label">老師</span>
                    <div className="chips">
                      {c.teachers.length === 0 && <span className="muted small">未分配</span>}
                      {c.teachers.map((e) => {
                        const t = teachers.find((x) => x.email === e);
                        return <span key={e} className="chip">{t?.name || e}<button aria-label={'移除 ' + e} onClick={() => run(() => setClassTeacher(c.id, e, false))}><LuX /></button></span>;
                      })}
                      {freeTeachers.length > 0 && (
                        <select className="chip-add" value="" onChange={(ev) => ev.target.value && run(() => setClassTeacher(c.id, ev.target.value, true))} aria-label="加入老師">
                          <option value="">＋ 加入老師</option>
                          {freeTeachers.map((t) => <option key={t.email} value={t.email}>{t.name ? `${t.name}（${t.email}）` : t.email}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                  <div className="card-sec">
                    <span className="sec-label">書本</span>
                    <div className="chips">
                      {c.books.length === 0 && <span className="muted small">未有書本</span>}
                      {c.books.map((id) => books[id] && <span key={id} className="chip book">{books[id].title}<button aria-label={'移除 ' + books[id].title} onClick={() => run(() => setClassBook(c.id, id, false))}><LuX /></button></span>)}
                      {freeBooks.length > 0 && (
                        <select className="chip-add" value="" onChange={(ev) => ev.target.value && run(() => setClassBook(c.id, ev.target.value, true))} aria-label="加入書本">
                          <option value="">＋ 加入書本</option>
                          {freeBooks.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                  </div>}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'teachers' && (
        <div className="admin-body">
          <form className="add-row" onSubmit={(e) => { e.preventDefault(); run(async () => { await addTeacher(newEmail, { admin: newAdmin }); setNewEmail(''); setNewAdmin(false); }); }}>
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="老師的 Google 電郵，例如 chan@school.edu.hk" />
            <label className="inline-switch"><Switch checked={newAdmin} onChange={setNewAdmin} label="設為管理員" /> 管理員</label>
            <button className="btn primary" disabled={busy || !newEmail.trim()}><LuUserPlus /> 加入老師</button>
          </form>
          <p className="muted small hint-line">加入後，老師用該 Google 帳戶在首頁「老師」登入即可。管理員可以管理所有班別、老師和書本；一般老師只可以管理被分配的班別。</p>
          <ul className="grouped">
            {teachers.map((t) => (
              <li key={t.email} className="t-row">
                <span className="avatar">{(t.name || t.email).slice(0, 1).toUpperCase()}</span>
                <div className="rec-main">
                  <strong>{t.name || t.email}{t.email === me.email && <em className="you">（你）</em>}</strong>
                  <span className="muted small">{t.email} · {t.signedIn ? '已登入過' : '未登入過'} · {classes.filter((c) => c.teachers.includes(t.email)).map((c) => c.name).join('、') || '未分配班別'}</span>
                </div>
                <label className="inline-switch small">管理員 <Switch checked={t.isAdmin} disabled={t.email === me.email} onChange={(on) => run(() => setAdmin(t.email, on))} label={'管理員 ' + t.email} /></label>
                <button className="icon-btn danger" title="移除老師" aria-label={'移除 ' + t.email} disabled={t.email === me.email} onClick={() => { if (confirm(`移除老師 ${t.email}？他將不能再登入，也會從所有班別移除。`)) run(() => removeTeacher(t.email)); }}><LuTrash2 /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'books' && (
        <div className="admin-body">
          <p className="muted small hint-line">書本由老師在「我的班別」上載。這裏可以看到所有書本，並重新命名或刪除。</p>
          {bookList.length === 0 && <p className="muted center pad">還沒有書本。</p>}
          <ul className="grouped">
            {bookList.map((b) => (
              <li key={b.id} className="t-row">
                <span className="mini-cover">{b.hasCover ? <img src={coverUrl(b)} alt="" /> : <LuBookOpen />}</span>
                <div className="rec-main">
                  <strong>{b.title}</strong>
                  <span className="muted small">{b.format.toUpperCase()} · {(b.size / 1048576).toFixed(1)} MB{b.owner && <> · 上載：{b.owner}</>} · {classesOf(b.id).map((c) => c.name).join('、') || '未加入班別'}</span>
                </div>
                <button className="icon-btn" title="重新命名" aria-label="重新命名" onClick={() => { const t = prompt('書名', b.title); if (t && t.trim()) run(() => api(`/books/${b.id}`, { method: 'PATCH', body: { title: t } })); }}><LuPencil /></button>
                <button className="icon-btn danger" title="刪除書本" aria-label="刪除書本" onClick={() => { if (confirm(`刪除「${b.title}」？會從所有班別移除，老師筆記都會刪除。`)) run(() => api(`/books/${b.id}`, { method: 'DELETE' })); }}><LuTrash2 /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
