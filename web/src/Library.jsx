import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuUpload, LuRadio, LuPencil, LuTrash2, LuEllipsis, LuHistory, LuCircleMinus, LuUsers, LuShieldCheck, LuKeyRound, LuX, LuRefreshCw, LuCopy, LuPlus, LuLibrary, LuArrowUpDown, LuCheck, LuGripVertical, LuMail, LuUserPlus, LuClock } from 'react-icons/lu';
import { api, auth, uploadBook, coverUrl, getMe, listClasses, listAllBooks, setClassBook, CLASSES, CLASS_CODES, resetClassCode, removeStudent, CAN_CREATE_CLASS, createMyClass, saveClass, deleteClass, MY_SHELF, getShelfOrder, saveShelfOrder, INVITES, parseEmails, inviteStudents, removeInvite } from './api.js';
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

const SHELF = '__shelf';

// 我的班別 — the teacher's own bookshelf, their classes and each class's books
export function Library() {
  const me = useMe();
  const [classes, setClasses] = useState(null);
  const [books, setBooks] = useState({});
  const [sel, setSel] = useState(() => localStorage.getItem('ebook.class') || '');
  const [err, setErr] = useState('');
  const [uploads, setUploads] = useState([]);
  const [menu, setMenu] = useState(null);
  const [drag, setDrag] = useState(false);
  const [roster, setRosterRaw] = useState(() => localStorage.getItem('ebook.view') === 'people');
  const setRoster = (v) => { setRosterRaw(v); try { localStorage.setItem('ebook.view', v ? 'people' : 'books'); } catch {} };
  const [newCls, setNewCls] = useState(null); // null = closed, string = name being typed
  const [newErr, setNewErr] = useState('');
  const [order, setOrder] = useState([]); // the teacher's own book order
  const [editing, setEditing] = useState(null); // ids being rearranged, or null
  const [inviteText, setInviteText] = useState('');
  const [inviteMsg, setInviteMsg] = useState('');
  const doInvite = async () => {
    const { ok, bad } = parseEmails(inviteText);
    const already = new Set([...cls.students.map((x) => x.email), ...cls.invites.map((x) => x.email)]);
    const fresh = ok.filter((e) => !already.has(e));
    if (!ok.length) { setInviteMsg(bad.length ? `電郵格式不正確：${bad.slice(0, 3).join('、')}` : '請輸入學生的 Google 電郵'); return; }
    try {
      await inviteStudents(cls.id, fresh);
      setInviteText('');
      setInviteMsg([fresh.length ? `已加入 ${fresh.length} 位學生。他們用這個電郵登入後就會在班內。` : '', ok.length - fresh.length ? `${ok.length - fresh.length} 個電郵已在名單內。` : '', bad.length ? `略過格式不正確的：${bad.slice(0, 3).join('、')}${bad.length > 3 ? '…' : ''}` : ''].filter(Boolean).join(' '));
      await load();
    } catch (e) { setInviteMsg(e.message); }
  };
  const [pick, setPick] = useState(null); // { book, mode: 'teach' | 'prep' | 'assign' } — choose a class from 我的書櫃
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
      const [c, b, o] = await Promise.all([listClasses(), listAllBooks(), getShelfOrder().catch(() => [])]);
      setClasses(c); setBooks(b); setOrder(o);
    } catch (e) { if (e.status === 401) { auth.token = ''; nav('/'); } else setErr(e.message); }
  };
  useEffect(() => { if (me) load(); }, [me]);
  useEffect(() => { const f = () => setMenu(null); window.addEventListener('click', f); return () => window.removeEventListener('click', f); }, []);

  const onShelf = MY_SHELF && (sel === SHELF || (classes && classes.length === 0));
  const cls = useMemo(() => (onShelf ? null : classes?.find((c) => c.id === sel) || classes?.[0] || null), [classes, sel, onShelf]);
  useEffect(() => { if (cls) localStorage.setItem('ebook.class', cls.id); else if (onShelf) localStorage.setItem('ebook.class', SHELF); }, [cls?.id, onShelf]);
  // books in the teacher's order; books not placed yet come first, newest first
  const sortByOrder = (list) => {
    const pos = new Map(order.map((id, i) => [id, i]));
    return [...list].sort((a, b) => {
      const pa = pos.has(a.id) ? pos.get(a.id) : -1, pb = pos.has(b.id) ? pos.get(b.id) : -1;
      if (pa === -1 && pb === -1) return (b.createdAt || 0) - (a.createdAt || 0);
      return pa - pb;
    });
  };
  const myBooks = useMemo(() => (classes ? Object.values(books).filter((b) => (b.owner && b.owner === me?.email) || classes.some((c) => c.books.includes(b.id))) : []), [books, classes, me]);
  const classesOf = (b) => (classes || []).filter((c) => c.books.includes(b.id));
  const baseShelf = onShelf ? sortByOrder(myBooks) : cls ? sortByOrder(cls.books.map((id) => books[id]).filter(Boolean)) : [];
  const shelf = editing ? editing.map((id) => books[id]).filter(Boolean) : baseShelf;

  // ---- rearranging (drag with mouse, finger or Apple Pencil) ----
  const startEdit = () => { setMenu(null); setEditing(baseShelf.map((b) => b.id)); };
  const finishEdit = async () => {
    const ids = editing; setEditing(null); if (!ids) return;
    // merge this shelf's new order into the teacher's whole order
    const all = sortByOrder(myBooks.length ? myBooks : Object.values(books)).map((b) => b.id);
    const set_ = new Set(ids); const slots = all.map((id, i) => (set_.has(id) ? i : -1)).filter((i) => i >= 0);
    const merged = [...all]; slots.forEach((slot, k) => { merged[slot] = ids[k]; });
    for (const id of ids) if (!merged.includes(id)) merged.push(id);
    setOrder(merged);
    try { await saveShelfOrder(merged); } catch (e) { alert(e.message); }
  };
  const dragRef = useRef(null);
  const cardRefs = useRef({});
  const [dragging, setDragging] = useState(null);
  const onCardDown = (e, id) => {
    if (!editing || e.button > 0) return;
    e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = id; setDragging(id);
  };
  const onCardMove = (e) => {
    const id = dragRef.current; if (!id) return;
    for (const [oid, el] of Object.entries(cardRefs.current)) {
      if (!el || oid === id) continue;
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        setEditing((ids) => {
          const from = ids.indexOf(id), to = ids.indexOf(oid); if (from < 0 || to < 0 || from === to) return ids;
          const n = [...ids]; n.splice(from, 1); n.splice(to, 0, id); return n;
        });
        break;
      }
    }
  };
  const onCardUp = () => { dragRef.current = null; setDragging(null); };
  const moveBy = (id, k) => setEditing((ids) => { const i = ids.indexOf(id), j = i + k; if (j < 0 || j >= ids.length) return ids; const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]; return n; });

  // from 我的書櫃: open a book in one of the teacher's classes
  const openIn = async (b, mode, c) => {
    if (mode === 'assign') { await setClassBook(c.id, b.id, !c.books.includes(b.id)).catch((e) => alert(e.message)); await load(); return; }
    if (!c.books.includes(b.id)) { try { await setClassBook(c.id, b.id, true); } catch (e) { alert(e.message); return; } }
    nav(`/${mode}/${b.id}?c=${c.id}`);
  };
  const shelfGo = (b, mode) => {
    const cs = classesOf(b);
    if (cs.length === 1) nav(`/${mode}/${b.id}?c=${cs[0].id}`);
    else setPick({ book: b, mode });
  };

  const handleFiles = async (files) => {
    if (!cls && !onShelf) return;
    setRoster(false);
    for (const file of files) {
      if (!/\.(pdf|epub)$/i.test(file.name)) { alert(`「${file.name}」不是 PDF 或 EPUB 檔案`); continue; }
      const id = Math.random();
      setUploads((u) => [...u, { id, name: file.name, p: 0 }]);
      try {
        const book = await uploadBook(file, (p) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, p } : x))), cls ? cls.id : '');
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
          <h1 className="lib-title">{onShelf ? '我的書櫃' : cls ? cls.name : '我的班別'}</h1>
          {onShelf && <p className="lib-sub">{shelf.length} 本電子書 · 你上載的書和你班別的書{editing ? ' · 拖動書本排列次序' : ''}</p>}
          {cls && <p className="lib-sub">{shelf.length} 本電子書{CLASS_CODES && <> · {cls.students.length} 位學生</>}{CLASSES && cls.teachers.length > 0 && <> · 老師：{cls.teachers.join('、')}</>}</p>}
        </div>
        {(cls || onShelf) && (editing ? (
          <div className="head-actions">
            <span className="muted small hide-sm">拖動書本，或用箭咀移動</span>
            <button className="btn primary" onClick={finishEdit}><LuCheck /> 完成</button>
          </div>
        ) : (
          <div className="head-actions">
            {cls && <button className="btn" onClick={() => nav('/records?c=' + cls.id)}><LuHistory /> 課堂記錄</button>}
            {shelf.length > 1 && !(roster && cls) && <button className="btn" onClick={startEdit}><LuArrowUpDown /> 整理次序</button>}
            <button className="btn primary" onClick={() => fileRef.current.click()}><LuUpload /> 上載電子書</button>
          </div>
        ))}
      </div>

      {classes && (MY_SHELF || classes.length > 1 || (CAN_CREATE_CLASS && classes.length > 0)) && !editing && (
        <div className="class-tabs" role="tablist" aria-label="班別">
          {MY_SHELF && <button role="tab" aria-selected={onShelf} className={'class-tab shelf-tab' + (onShelf ? ' on' : '')} onClick={() => setSel(SHELF)}><LuLibrary /> 我的書櫃</button>}
          {classes.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === cls?.id} className={'class-tab' + (c.id === cls?.id ? ' on' : '')} onClick={() => setSel(c.id)}>
              {c.name}
              {Object.keys(c.live || {}).length > 0 && <i className="live-dot" title="上課中" />}
            </button>
          ))}
          {CAN_CREATE_CLASS && <button className="class-tab add" onClick={() => { setNewErr(''); setNewCls(''); }}><LuPlus /> 新增班別</button>}
        </div>
      )}

      {cls && CLASS_CODES && !editing && (
        <div className="view-tabs" role="tablist" aria-label="班別內容">
          <button role="tab" aria-selected={!roster} className={!roster ? 'on' : ''} onClick={() => setRoster(false)}><LuLibrary /> 書本 <span className="count">{shelf.length}</span></button>
          <button role="tab" aria-selected={roster} className={roster ? 'on' : ''} onClick={() => setRoster(true)}><LuUsers /> 學生 <span className="count">{cls.students.length}</span></button>
        </div>
      )}

      {err && <p className="error pad">{err}</p>}
      {uploads.map((u) => (
        <div key={u.id} className="upload-row"><span>{u.name}</span><div className="progress"><i style={{ width: u.p * 100 + '%' }} /></div><span className="muted">{u.step || Math.round(u.p * 100) + '%'}</span></div>
      ))}

      {onShelf && classes && shelf.length === 0 && !uploads.length && (
        <div className="empty" onClick={() => fileRef.current.click()}>
          <LuUpload />
          <h3>你的書櫃還沒有書</h3>
          <p>把出版社提供的 PDF 或 EPUB 檔案拖到這裏，或按此選擇檔案。上載後可以把書加入你的班別。{classes.length === 0 && CAN_CREATE_CLASS && ' 你亦需要先「新增班別」才可以上課。'}</p>
        </div>
      )}
      {classes && classes.length === 0 && !MY_SHELF && (
        <div className="empty">
          <LuUsers />
          <h3>你還未有任何班別</h3>
          {CAN_CREATE_CLASS ? <><p>建立你的第一個班別，然後上載電子書，再把班別代碼給學生。</p><button className="btn primary" style={{ marginTop: 16 }} onClick={() => { setNewErr(''); setNewCls(''); }}><LuPlus /> 新增班別</button></>
            : me.isAdmin ? <><p>先在「管理」頁建立班別，並把自己加入為老師。</p><button className="btn primary" style={{ marginTop: 16 }} onClick={() => nav('/admin')}><LuShieldCheck /> 前往管理</button></>
            : <p>請聯絡管理員把你加入班別。</p>}
        </div>
      )}
      {cls && !roster && shelf.length === 0 && !uploads.length && (
        <div className="empty" onClick={() => fileRef.current.click()}>
          <LuUpload />
          <h3>{cls.name} 還沒有電子書</h3>
          <p>把出版社提供的 PDF 或 EPUB 檔案拖到這裏，或按此選擇檔案。{me.isAdmin && CLASSES && ' 你也可以在「管理」頁把現有的書本加入這個班別。'}</p>
        </div>
      )}

      {roster && cls && !editing && (
        <section className="people-page">
          <div className="people-col">
            {INVITES && (
              <div className="invite-box">
                <h3 className="sub-h"><LuUserPlus /> 用電郵加入學生</h3>
                <p className="muted small">輸入學生的 Google 電郵（可以一次貼上多個，每行一個，或由試算表複製一整欄）。學生用這個電郵登入後，就會自動在這個班別內，不用輸入班別代碼。</p>
                <textarea value={inviteText} onChange={(e) => { setInviteText(e.target.value); setInviteMsg(''); }} rows={3} placeholder={'chan.siuming@school.edu.hk\nwong.taiman@school.edu.hk'} />
                <div className="invite-row">
                  <span className="muted small">{inviteText.trim() ? `${parseEmails(inviteText).ok.length} 個電郵` : ''}</span>
                  <button className="btn primary small" disabled={!inviteText.trim()} onClick={doInvite}><LuUserPlus /> 加入學生</button>
                </div>
                {inviteMsg && <p className="notice small">{inviteMsg}</p>}
              </div>
            )}
            <h3 className="sub-h">學生（{cls.students.length}{INVITES && cls.invites.length ? ` · 另有 ${cls.invites.length} 位未登入` : ''}）</h3>
            {cls.students.length === 0 && !(INVITES && cls.invites.length) ? <p className="muted small">還沒有學生。</p> : (
              <ul className="rec-list">
                {cls.students.map((s) => (
                  <li key={s.uid}>
                    <span className="avatar sm">{s.name.slice(0, 1)}</span>
                    <div><strong>{s.name}</strong><span className="muted small">{[s.email, s.joinedAt ? '加入於 ' + new Date(s.joinedAt).toLocaleDateString('zh-HK') : ''].filter(Boolean).join(' · ')}</span></div>
                    <button className="icon-btn danger" title="移出班別" aria-label={'移出 ' + s.name} onClick={async () => { if (confirm(`把 ${s.name} 移出 ${cls.name}？`)) { try { await removeStudent(cls.id, s.uid); await load(); } catch (e) { alert(e.message); } } }}><LuTrash2 /></button>
                  </li>
                ))}
                {INVITES && cls.invites.map((v) => (
                  <li key={'i' + v.email} className="pending">
                    <span className="avatar sm ghost"><LuMail /></span>
                    <div><strong>{v.email}</strong><span className="muted small"><LuClock /> 已加入名單，等待學生第一次登入</span></div>
                    <button className="icon-btn danger" title="從名單移除" aria-label={'移除 ' + v.email} onClick={async () => { try { await removeInvite(cls.id, v.email); await load(); } catch (e) { alert(e.message); } }}><LuTrash2 /></button>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="sub-h">班別代碼</h3>
            <p className="muted small">學生亦可以自己登入，再輸入班別代碼加入。</p>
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
            {CAN_CREATE_CLASS && (
              <div className="modal-foot">
                <button className="btn small" onClick={renameCls}><LuPencil /> 重新命名班別</button>
                {(me.isAdmin || cls.createdBy === me.email) && <button className="btn small danger" onClick={removeCls}><LuTrash2 /> 刪除班別</button>}
              </div>
            )}
          </div>
        </section>
      )}

      {pick && (
        <div className="modal-bg" onClick={() => setPick(null)}>
          <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn close" onClick={() => setPick(null)} aria-label="關閉"><LuX /></button>
            <h2>{pick.mode === 'assign' ? '加入／移出班別' : pick.mode === 'teach' ? '在哪一班上課？' : '在哪一班備課？'}</h2>
            <p className="muted">「{pick.book.title}」{pick.mode === 'assign' ? '：按班別加入或移出。' : '：選擇班別。未有這本書的班別會自動加入這本書。'}</p>
            {(classes || []).length === 0 ? <p className="notice">你還未有班別。{CAN_CREATE_CLASS && '請先按「新增班別」。'}</p> : (
              <ul className="pick-list">
                {classes.map((c) => {
                  const has = c.books.includes(pick.book.id);
                  return (
                    <li key={c.id}>
                      <button onClick={async () => { await openIn(pick.book, pick.mode, c); if (pick.mode === 'assign') setPick((p) => p && { ...p }); else setPick(null); }}>
                        <span><b>{c.name}</b>{c.live?.[pick.book.id] && <span className="live-tag inline"><LuRadio /> 上課中</span>}</span>
                        {pick.mode === 'assign' ? <span className={'pill ' + (has ? 'on' : '')}>{has ? <><LuCheck /> 已加入</> : '加入'}</span> : <span className="muted small">{has ? '' : '會加入這本書'}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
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

      <div className={'shelf' + (drag ? ' drag' : '') + (editing ? ' editing' : '')} hidden={!!(roster && cls && !editing)}>
        {shelf.map((b, i) => {
          const live = cls ? cls.live?.[b.id] : classesOf(b).map((c) => c.live?.[b.id]).find(Boolean);
          const q = cls ? `?c=${cls.id}` : '';
          const inCls = onShelf ? classesOf(b) : [];
          if (editing) {
            return (
              <article key={b.id} ref={(el) => { cardRefs.current[b.id] = el; }} className={'book-card edit' + (dragging === b.id ? ' dragging' : '')}
                onPointerDown={(e) => onCardDown(e, b.id)} onPointerMove={onCardMove} onPointerUp={onCardUp} onPointerCancel={onCardUp}>
                <div className="cover">
                  {b.hasCover ? <img src={coverUrl(b)} alt="" draggable={false} /> : <div className="cover-ph"><span>{b.title}</span></div>}
                  <span className="grip"><LuGripVertical /></span>
                  <span className="order-no">{i + 1}</span>
                </div>
                <div className="book-info">
                  <h3 title={b.title}>{b.title}</h3>
                  <div className="book-actions">
                    <button className="btn small" disabled={i === 0} onPointerDown={(e) => e.stopPropagation()} onClick={() => moveBy(b.id, -1)} aria-label="向前移">←</button>
                    <button className="btn small" disabled={i === shelf.length - 1} onPointerDown={(e) => e.stopPropagation()} onClick={() => moveBy(b.id, 1)} aria-label="向後移">→</button>
                  </div>
                </div>
              </article>
            );
          }
          return (
            <article key={b.id} className="book-card">
              <div className="cover" onClick={() => (cls ? nav(`/prep/${b.id}${q}`) : shelfGo(b, 'prep'))}>
                {b.hasCover ? <img src={coverUrl(b)} alt="" /> : <div className="cover-ph"><span>{b.title}</span></div>}
                <span className={'fmt ' + b.format}>{b.format.toUpperCase()}</span>
                {live && <span className="live-tag"><LuRadio /> 上課中 {fmtCode(live)}</span>}
              </div>
              <div className="book-info">
                <h3 title={b.title}>{b.title}</h3>
                {onShelf && <p className="in-classes">{inCls.length ? inCls.map((c) => c.name).join('、') : '未加入班別'}</p>}
                <div className="book-actions">
                  <button className="btn primary small" onClick={() => (cls ? nav(`/teach/${b.id}${q}`) : shelfGo(b, 'teach'))}><LuRadio /> {live ? '返回課堂' : '開始上課'}</button>
                  <button className="btn small" onClick={() => (cls ? nav(`/prep/${b.id}${q}`) : shelfGo(b, 'prep'))}><LuPencil /> 備課</button>
                  <div className="menu-wrap">
                    <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setMenu(menu === b.id ? null : b.id); }} aria-label="更多"><LuEllipsis /></button>
                    {menu === b.id && (
                      <div className="menu" onClick={(e) => e.stopPropagation()}>
                        {canEdit(b) && <button onClick={() => { setMenu(null); rename(b); }}><LuPencil /> 重新命名</button>}
                        {onShelf && <button onClick={() => { setMenu(null); setPick({ book: b, mode: 'assign' }); }}><LuUsers /> 加入／移出班別</button>}
                        {CLASSES && cls && <button onClick={() => { setMenu(null); unassign(b); }}><LuCircleMinus /> 從這個班別移除</button>}
                        {shelf.length > 1 && <button onClick={() => { setMenu(null); startEdit(); }}><LuArrowUpDown /> 整理次序</button>}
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
