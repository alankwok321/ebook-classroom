import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuUpload, LuRadio, LuPencil, LuTrash2, LuEllipsis, LuHistory, LuCircleMinus, LuUsers, LuShieldCheck, LuKeyRound, LuX, LuRefreshCw, LuCopy, LuPlus } from 'react-icons/lu';
import { api, auth, uploadBook, coverUrl, getMe, listClasses, listAllBooks, setClassBook, CLASSES, CLASS_CODES, resetClassCode, removeStudent, CAN_CREATE_CLASS, createMyClass, saveClass, deleteClass } from './api.js';
import { nav } from './router.js';
import { fmtCode } from './lessons.jsx';
import { AppNav } from './AppNav.jsx';
import { openPdf } from './docs/pdf.js';
import { openEpub } from './docs/epub.js';

export async function makeCover(file) {
  const buf = await file.arrayBuffer();
  const canvas = document.createElement('canvas');
  const W = 360;
  if (/\.pdf$/i.test(file.name) || new Uint8Array(buf.slice(0, 4))[0] === 0x25) {
    const src = await openPdf(buf);
    const holder = document.createElement('div');
    await src.render(1, holder, W / (window.devicePixelRatio || 1));
    const c = holder.querySelector('canvas');
    canvas.width = c.width; canvas.height = c.height; canvas.getContext('2d').drawImage(c, 0, 0);
    src.destroy();
  } else {
    const src = await openEpub(buf, null, { coverOnly: true });
    const url = await src.coverUrl();
    if (!url) { src.destroy(); return null; }
    const img = new Image(); img.src = url; await img.decode();
    canvas.width = W; canvas.height = Math.round(W * img.naturalHeight / img.naturalWidth);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    src.destroy();
  }
  return new Promise((r) => canvas.toBlob(r, 'image/png'));
}

export function useMe() {
  const [me, setMe] = useState(undefined);
  useEffect(() => {
    if (!auth.token) { nav('/'); return; }
    getMe().then((m) => { if (!m?.isTeacher) { auth.token = ''; nav('/'); } else setMe(m); }).catch(() => nav('/'));
  }, []);
  return me;
}

// 我的班別 — the teacher's classes and each class's books
export function Library() {
  const me = useMe();
  const [classes, setClasses] = useState(null);
  const [books, setBooks] = useState({});
  const [sel, setSel] = useState(() => localStorage.getItem('ebook.class') || '');
  const [err, setErr] = useState('');
  const [uploads, setUploads] = useState([]);
  const [menu, setMenu] = useState(null);
  const [drag, setDrag] = useState(false);
  const [roster, setRoster] = useState(false);
  const [newCls, setNewCls] = useState(null); // null = closed, string = name being typed
  const [newErr, setNewErr] = useState('');
  const createCls = async (e) => {
    e.preventDefault(); setNewErr('');
    try { const id = await createMyClass(newCls); setNewCls(null); setSel(id); await load(); }
    catch (er) { setNewErr(er.message); }
  };
  const renameCls = async () => {
    const n = prompt('班別名稱', cls.name); if (!n || !n.trim()) return;
    try { await saveClass(cls.id, { name: n.trim() }); await load(); } catch (e) { alert(e.message); }
  };
  const removeCls = async () => {
    if (!confirm(`刪除班別「${cls.name}」？學生會離開這個班別，班內的老師筆記會刪除；書本和課堂記錄會保留。`)) return;
    try { await deleteClass(cls.id); setRoster(false); setSel(''); await load(); } catch (e) { alert(e.message); }
  };
  const fileRef = useRef(null);

  const load = async () => {
    try {
      const [c, b] = await Promise.all([listClasses(), listAllBooks()]);
      setClasses(c); setBooks(b);
    } catch (e) { if (e.status === 401) { auth.token = ''; nav('/'); } else setErr(e.message); }
  };
  useEffect(() => { if (me) load(); }, [me]);
  useEffect(() => { const f = () => setMenu(null); window.addEventListener('click', f); return () => window.removeEventListener('click', f); }, []);

  const cls = useMemo(() => classes?.find((c) => c.id === sel) || classes?.[0] || null, [classes, sel]);
  useEffect(() => { if (cls) localStorage.setItem('ebook.class', cls.id); }, [cls?.id]);
  const shelf = cls ? cls.books.map((id) => books[id]).filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)) : [];

  const handleFiles = async (files) => {
    if (!cls) return;
    for (const file of files) {
      if (!/\.(pdf|epub)$/i.test(file.name)) { alert(`「${file.name}」不是 PDF 或 EPUB 檔案`); continue; }
      const id = Math.random();
      setUploads((u) => [...u, { id, name: file.name, p: 0 }]);
      try {
        const book = await uploadBook(file, (p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, p } : x))), cls.id);
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, p: 1, step: '製作封面…' } : x)));
        try { const png = await makeCover(file); if (png) await api(`/books/${book.id}/cover`, { method: 'PUT', body: png, headers: { 'Content-Type': 'image/png' } }); } catch (e) { console.warn('cover', e); }
      } catch (e) { alert(e.message); }
      setUploads((u) => u.filter((x) => x.id !== id));
      load();
    }
  };

  const canEdit = (b) => me?.isAdmin || !CLASSES || (b.owner && b.owner === me?.email);
  const rename = async (b) => { const t = prompt('書名', b.title); if (t && t.trim()) { await api(`/books/${b.id}`, { method: 'PATCH', body: { title: t } }).catch((e) => alert(e.message)); load(); } };
  const remove = async (b) => { if (confirm(`刪除「${b.title}」？書本會從所有班別移除，老師筆記都會刪除。`)) { await api(`/books/${b.id}`, { method: 'DELETE' }).catch((e) => alert(e.message)); load(); } };
  const unassign = async (b) => { if (confirm(`把「${b.title}」從 ${cls.name} 移除？書本本身不會刪除。`)) { await setClassBook(cls.id, b.id, false).catch((e) => alert(e.message)); load(); } };

  if (me === undefined) return <div className="library" />;
  return (
    <div className="library" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles([...e.dataTransfer.files]); }}>
      <AppNav active="library" me={me} />
      <input ref={fileRef} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" multiple hidden onChange={(e) => { handleFiles([...e.target.files]); e.target.value = ''; }} />
      <div className="page-head">
        <div>
          <h1 className="lib-title">{cls ? cls.name : '我的班別'}</h1>
          {cls && <p className="lib-sub">{shelf.length} 本電子書{CLASS_CODES && <> · {cls.students.length} 位學生</>}{CLASSES && cls.teachers.length > 0 && <> · 老師：{cls.teachers.join('、')}</>}</p>}
        </div>
        {cls && (
          <div className="head-actions">
            {CLASS_CODES && <button className="btn" onClick={() => setRoster(true)}><LuKeyRound /> 班別代碼及學生</button>}
            <button className="btn" onClick={() => nav('/records?c=' + cls.id)}><LuHistory /> 課堂記錄</button>
            <button className="btn primary" onClick={() => fileRef.current.click()}><LuUpload /> 上載電子書</button>
          </div>
        )}
      </div>

      {classes && (classes.length > 1 || (CAN_CREATE_CLASS && classes.length > 0)) && (
        <div className="class-tabs" role="tablist" aria-label="班別">
          {classes.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === cls?.id} className={'class-tab' + (c.id === cls?.id ? ' on' : '')} onClick={() => setSel(c.id)}>
              {c.name}
              {Object.keys(c.live || {}).length > 0 && <i className="live-dot" title="上課中" />}
            </button>
          ))}
          {CAN_CREATE_CLASS && <button className="class-tab add" onClick={() => { setNewErr(''); setNewCls(''); }}><LuPlus /> 新增班別</button>}
        </div>
      )}

      {err && <p className="error pad">{err}</p>}
      {uploads.map((u) => (
        <div key={u.id} className="upload-row"><span>{u.name}</span><div className="progress"><i style={{ width: u.p * 100 + '%' }} /></div><span className="muted">{u.step || Math.round(u.p * 100) + '%'}</span></div>
      ))}

      {classes && classes.length === 0 && (
        <div className="empty">
          <LuUsers />
          <h3>你還未有任何班別</h3>
          {CAN_CREATE_CLASS ? <><p>建立你的第一個班別，然後上載電子書，再把班別代碼給學生。</p><button className="btn primary" style={{ marginTop: 16 }} onClick={() => { setNewErr(''); setNewCls(''); }}><LuPlus /> 新增班別</button></>
            : me.isAdmin ? <><p>先在「管理」頁建立班別，並把自己加入為老師。</p><button className="btn primary" style={{ marginTop: 16 }} onClick={() => nav('/admin')}><LuShieldCheck /> 前往管理</button></>
            : <p>請聯絡管理員把你加入班別。</p>}
        </div>
      )}
      {cls && shelf.length === 0 && !uploads.length && (
        <div className="empty" onClick={() => fileRef.current.click()}>
          <LuUpload />
          <h3>{cls.name} 還沒有電子書</h3>
          <p>把出版社提供的 PDF 或 EPUB 檔案拖到這裏，或按此選擇檔案。{me.isAdmin && CLASSES && ' 你也可以在「管理」頁把現有的書本加入這個班別。'}</p>
        </div>
      )}

      {roster && cls && (
        <div className="modal-bg" onClick={() => setRoster(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn close" onClick={() => setRoster(false)} aria-label="關閉"><LuX /></button>
            <h2>{cls.name}</h2>
            <p className="muted">學生在首頁選「學生」，用 Google 帳戶登入，再輸入班別代碼就會加入這個班別。之後老師上課時，課堂會自動出現在學生的「我的班別」。</p>
            {cls.joinCode ? (
              <>
                <div className="big-code">{fmtCode(cls.joinCode)}</div>
                <div className="join-url">
                  <span>{location.origin}/#/join/{cls.joinCode}</span>
                  <button className="btn small" onClick={() => navigator.clipboard?.writeText(`${location.origin}/#/join/${cls.joinCode}`)}><LuCopy /> 複製連結</button>
                </div>
              </>
            ) : <p className="notice">這個班別還沒有班別代碼。</p>}
            <p className="center"><button className="btn small" onClick={async () => { if (!cls.joinCode || confirm('換一個新的班別代碼？舊代碼會失效，但已加入的學生不受影響。')) { try { await resetClassCode(cls.id); await load(); } catch (e) { alert(e.message); } } }}><LuRefreshCw /> {cls.joinCode ? '更換代碼' : '產生班別代碼'}</button></p>
            <h3 className="sub-h">學生（{cls.students.length}）</h3>
            {cls.students.length === 0 ? <p className="muted small">還沒有學生加入。</p> : (
              <ul className="rec-list">
                {cls.students.map((s) => (
                  <li key={s.uid}>
                    <span className="avatar sm">{s.name.slice(0, 1)}</span>
                    <div><strong>{s.name}</strong><span className="muted small">{[s.email, s.joinedAt ? '加入於 ' + new Date(s.joinedAt).toLocaleDateString('zh-HK') : ''].filter(Boolean).join(' · ')}</span></div>
                    <button className="icon-btn danger" title="移出班別" aria-label={'移出 ' + s.name} onClick={async () => { if (confirm(`把 ${s.name} 移出 ${cls.name}？`)) { try { await removeStudent(cls.id, s.uid); await load(); } catch (e) { alert(e.message); } } }}><LuTrash2 /></button>
                  </li>
                ))}
              </ul>
            )}
            {CAN_CREATE_CLASS && (
              <div className="modal-foot">
                <button className="btn small" onClick={renameCls}><LuPencil /> 重新命名班別</button>
                {(me.isAdmin || cls.createdBy === me.email) && <button className="btn small danger" onClick={removeCls}><LuTrash2 /> 刪除班別</button>}
              </div>
            )}
          </div>
        </div>
      )}

      {newCls !== null && (
        <div className="modal-bg" onClick={() => setNewCls(null)}>
          <form className="modal narrow" onClick={(e) => e.stopPropagation()} onSubmit={createCls}>
            <button type="button" className="icon-btn close" onClick={() => setNewCls(null)} aria-label="關閉"><LuX /></button>
            <h2>新增班別</h2>
            <p className="muted">你會自動成為這個班別的老師。建立後會產生一個 6 位數班別代碼給學生加入。</p>
            <label className="sub-h">班別名稱</label>
            <input value={newCls} onChange={(e) => setNewCls(e.target.value)} placeholder="例如：5A 常識" maxLength={60} autoFocus />
            {newErr && <p className="error">{newErr}</p>}
            <div className="modal-foot"><button type="button" className="btn" onClick={() => setNewCls(null)}>取消</button><button className="btn primary" disabled={!newCls.trim()}>建立班別</button></div>
          </form>
        </div>
      )}

      <div className={'shelf' + (drag ? ' drag' : '')}>
        {shelf.map((b) => {
          const live = cls.live?.[b.id];
          const q = `?c=${cls.id}`;
          return (
            <article key={b.id} className="book-card">
              <div className="cover" onClick={() => nav(`/prep/${b.id}${q}`)}>
                {b.hasCover ? <img src={coverUrl(b)} alt="" /> : <div className="cover-ph"><span>{b.title}</span></div>}
                <span className={'fmt ' + b.format}>{b.format.toUpperCase()}</span>
                {live && <span className="live-tag"><LuRadio /> 上課中 {fmtCode(live)}</span>}
              </div>
              <div className="book-info">
                <h3 title={b.title}>{b.title}</h3>
                <div className="book-actions">
                  <button className="btn primary small" onClick={() => nav(`/teach/${b.id}${q}`)}><LuRadio /> {live ? '返回課堂' : '開始上課'}</button>
                  <button className="btn small" onClick={() => nav(`/prep/${b.id}${q}`)}><LuPencil /> 備課</button>
                  <div className="menu-wrap">
                    <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setMenu(menu === b.id ? null : b.id); }} aria-label="更多"><LuEllipsis /></button>
                    {menu === b.id && (
                      <div className="menu" onClick={(e) => e.stopPropagation()}>
                        {canEdit(b) && <button onClick={() => { setMenu(null); rename(b); }}><LuPencil /> 重新命名</button>}
                        {CLASSES && <button onClick={() => { setMenu(null); unassign(b); }}><LuCircleMinus /> 從這個班別移除</button>}
                        {canEdit(b) && <button className="danger" onClick={() => { setMenu(null); remove(b); }}><LuTrash2 /> 刪除書本</button>}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
