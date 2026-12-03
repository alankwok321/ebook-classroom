import React, { useEffect, useRef, useState } from 'react';
import { LuBookOpen, LuUpload, LuLogOut, LuRadio, LuPencil, LuHistory, LuTrash2, LuX, LuPlay, LuEllipsis } from 'react-icons/lu';
import { api, auth, uploadBook, coverUrl, signOutAll } from './api.js';
import { nav } from './router.js';
import { fmtCode } from './lessons.jsx';
import { openPdf } from './docs/pdf.js';
import { openEpub } from './docs/epub.js';

async function makeCover(file) {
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

export function Library() {
  const [books, setBooks] = useState(null);
  const [err, setErr] = useState('');
  const [uploads, setUploads] = useState([]);
  const [recs, setRecs] = useState(null); // { book, list }
  const [menu, setMenu] = useState(null);
  const fileRef = useRef(null);
  const [drag, setDrag] = useState(false);

  const load = () => api('/books').then(setBooks).catch((e) => { if (e.status === 401) { auth.token = ''; nav('/'); } else setErr(e.message); });
  useEffect(() => { if (!auth.token) nav('/'); else load(); }, []);
  useEffect(() => { const f = () => setMenu(null); window.addEventListener('click', f); return () => window.removeEventListener('click', f); }, []);

  const handleFiles = async (files) => {
    for (const file of files) {
      if (!/\.(pdf|epub)$/i.test(file.name)) { alert(`「${file.name}」不是 PDF 或 EPUB 檔案`); continue; }
      const id = Math.random();
      setUploads((u) => [...u, { id, name: file.name, p: 0 }]);
      try {
        const book = await uploadBook(file, (p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, p } : x))));
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, p: 1, step: '製作封面…' } : x)));
        try { const png = await makeCover(file); if (png) await api(`/books/${book.id}/cover`, { method: 'PUT', body: png, headers: { 'Content-Type': 'image/png' } }); } catch (e) { console.warn('cover', e); }
      } catch (e) { alert(e.message); }
      setUploads((u) => u.filter((x) => x.id !== id));
      load();
    }
  };

  const openRecs = async (book) => { setRecs({ book, list: null }); setRecs({ book, list: await api(`/books/${book.id}/recordings`) }); };
  const rename = async (b) => { const t = prompt('書名', b.title); if (t && t.trim()) { await api(`/books/${b.id}`, { method: 'PATCH', body: { title: t } }); load(); } };
  const remove = async (b) => { if (confirm(`刪除「${b.title}」？書本、老師筆記都會刪除。`)) { await api(`/books/${b.id}`, { method: 'DELETE' }); load(); } };

  return (
    <div className="library" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles([...e.dataTransfer.files]); }}>
      <header className="lib-head">
        <div className="brand"><LuBookOpen /> 課堂電子書</div>
        <h1>我的書櫃</h1>
        <div className="spacer" />
        <button className="btn primary" onClick={() => fileRef.current.click()}><LuUpload /> 上載電子書</button>
        <button className="btn ghost" onClick={async () => { await signOutAll(); nav('/'); }}><LuLogOut /> 登出</button>
        <input ref={fileRef} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" multiple hidden onChange={(e) => { handleFiles([...e.target.files]); e.target.value = ''; }} />
      </header>
      <h1 className="lib-title">書櫃</h1>
      {books && books.length > 0 && <p className="lib-sub">{books.length} 本電子書</p>}
      {err && <p className="error pad">{err}</p>}
      {uploads.map((u) => (
        <div key={u.id} className="upload-row"><span>{u.name}</span><div className="progress"><i style={{ width: u.p * 100 + '%' }} /></div><span className="muted">{u.step || Math.round(u.p * 100) + '%'}</span></div>
      ))}
      {books && books.length === 0 && !uploads.length && (
        <div className="empty" onClick={() => fileRef.current.click()}>
          <LuUpload />
          <h3>上載第一本電子書</h3>
          <p>把出版社提供的 PDF 或 EPUB 檔案拖到這裏，或按此選擇檔案。</p>
        </div>
      )}
      <div className={'shelf' + (drag ? ' drag' : '')}>
        {books?.map((b) => (
          <article key={b.id} className="book-card">
            <div className="cover" onClick={() => nav(`/prep/${b.id}`)}>
              {b.hasCover ? <img src={coverUrl(b)} alt="" /> : <div className="cover-ph"><span>{b.title}</span></div>}
              <span className={'fmt ' + b.format}>{b.format.toUpperCase()}</span>
              {b.live && <span className="live-tag"><LuRadio /> 上課中 {fmtCode(b.live)}</span>}
            </div>
            <div className="book-info">
              <h3 title={b.title}>{b.title}</h3>
              <div className="book-actions">
                <button className="btn primary small" onClick={() => nav(`/teach/${b.id}`)}><LuRadio /> {b.live ? '返回課堂' : '開始上課'}</button>
                <button className="btn small" onClick={() => nav(`/prep/${b.id}`)}><LuPencil /> 備課</button>
                <div className="menu-wrap">
                  <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setMenu(menu === b.id ? null : b.id); }} aria-label="更多"><LuEllipsis /></button>
                  {menu === b.id && (
                    <div className="menu" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => { setMenu(null); openRecs(b); }}><LuHistory /> 課堂記錄</button>
                      <button onClick={() => { setMenu(null); rename(b); }}><LuPencil /> 重新命名</button>
                      <button className="danger" onClick={() => { setMenu(null); remove(b); }}><LuTrash2 /> 刪除</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      {recs && (
        <div className="modal-bg" onClick={() => setRecs(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn close" onClick={() => setRecs(null)} aria-label="關閉"><LuX /></button>
            <h2>課堂記錄</h2>
            <p className="muted">{recs.book.title}</p>
            {!recs.list ? <p className="muted">載入中…</p> : recs.list.length === 0 ? <p className="muted">還沒有課堂記錄。按「開始上課」後，老師的筆記會自動記錄。</p> : (
              <ul className="rec-list">
                {recs.list.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{new Date(r.startedAt).toLocaleString('zh-HK', { dateStyle: 'medium', timeStyle: 'short' })}</strong>
                      <span className="muted small">{r.endedAt ? `${Math.max(1, Math.round((r.endedAt - r.startedAt) / 60000))} 分鐘` : '進行中'} · {r.students} 位學生 · 代碼 {fmtCode(r.code)}</span>
                    </div>
                    <button className="btn small primary" onClick={() => nav(`/replay/${recs.book.id}/${r.id}`)}><LuPlay /> 重溫</button>
                    {r.endedAt && <button className="icon-btn" title="刪除" onClick={async () => { if (confirm('刪除這個課堂記錄？')) { await api(`/books/${recs.book.id}/recordings/${r.id}`, { method: 'DELETE' }); openRecs(recs.book); } }}><LuTrash2 /></button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
