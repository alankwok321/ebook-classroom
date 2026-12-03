import React, { useEffect, useMemo, useState } from 'react';
import { LuPlay, LuTrash2, LuUsers, LuSearch, LuChevronDown, LuChevronUp, LuRadio } from 'react-icons/lu';
import { listRecords, lessonStudents, deleteRecord, listClasses } from './api.js';
import { nav, useRoute } from './router.js';
import { AppNav } from './AppNav.jsx';
import { useMe } from './Library.jsx';
import { fmtCode } from './lessons.jsx';

const fmtDur = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分鐘` : `${m} 分鐘`; };
const dayKey = (t) => new Date(t).toLocaleDateString('zh-HK', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });

// 課堂記錄 — every lesson in the classes this user can see
export function Records() {
  const me = useMe();
  const { query } = useRoute();
  const [recs, setRecs] = useState(null);
  const [classes, setClasses] = useState([]);
  const [cls, setCls] = useState(query.get('c') || 'all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [students, setStudents] = useState({});
  const [err, setErr] = useState('');

  const load = () => Promise.all([listRecords(), listClasses({ all: true })]).then(([r, c]) => { setRecs(r); setClasses(c); }).catch((e) => setErr(e.message));
  useEffect(() => { if (me) load(); }, [me]);

  const list = useMemo(() => (recs || []).filter((r) => (cls === 'all' || r.classId === cls)
    && (!q || `${r.bookTitle} ${r.teacherName} ${r.teacherEmail} ${r.className} ${r.code}`.toLowerCase().includes(q.toLowerCase()))), [recs, cls, q]);
  const groups = useMemo(() => { const g = []; for (const r of list) { const k = dayKey(r.startedAt); if (!g.length || g[g.length - 1][0] !== k) g.push([k, []]); g[g.length - 1][1].push(r); } return g; }, [list]);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const stats = { total: list.length, month: list.filter((r) => r.startedAt >= monthStart).length, attend: list.reduce((s, r) => s + (r.students || 0), 0), minutes: list.reduce((s, r) => s + (r.endedAt ? (r.endedAt - r.startedAt) / 60000 : 0), 0) };

  const toggle = async (r) => {
    if (open === r.code) { setOpen(null); return; }
    setOpen(r.code);
    if (!students[r.code]) setStudents((s) => ({ ...s, [r.code]: null }));
    try { const l = await lessonStudents(r.code); setStudents((s) => ({ ...s, [r.code]: l })); } catch { setStudents((s) => ({ ...s, [r.code]: [] })); }
  };
  const del = async (r) => {
    if (!confirm(`刪除 ${dayKey(r.startedAt)}「${r.bookTitle}」的課堂記錄？學生將不能再重溫這節課。`)) return;
    try { await deleteRecord(r); load(); } catch (e) { alert(e.message); }
  };

  if (me === undefined) return <div className="library" />;
  return (
    <div className="library">
      <AppNav active="records" me={me} />
      <div className="page-head">
        <div>
          <h1 className="lib-title">課堂記錄</h1>
          <p className="lib-sub">{me.isAdmin ? '所有班別' : '你任教的班別'}的課堂，可以重溫老師筆記和查看出席學生。</p>
        </div>
      </div>

      <div className="stats">
        <div><b>{stats.total}</b><span>節課堂</span></div>
        <div><b>{stats.month}</b><span>本月</span></div>
        <div><b>{stats.attend}</b><span>學生出席人次</span></div>
        <div><b>{Math.round(stats.minutes / 60 * 10) / 10}</b><span>上課小時</span></div>
      </div>

      <div className="filters">
        <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="班別">
          <option value="all">全部班別</option>
          {classes.filter((c) => me.isAdmin || c.teachers.includes(me.email) || c.id === 'all').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="search"><LuSearch /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋書名、老師或代碼" /></label>
      </div>

      {err && <p className="error pad">{err}</p>}
      {recs === null && !err && <p className="muted pad center">載入中…</p>}
      {recs && list.length === 0 && <div className="empty"><LuPlay /><h3>還沒有課堂記錄</h3><p>在「我的班別」按「開始上課」，課堂結束後記錄會出現在這裏。</p></div>}

      <div className="records">
        {groups.map(([day, rows]) => (
          <section key={day}>
            <h2 className="group-title">{day}</h2>
            <ul className="grouped">
              {rows.map((r) => (
                <li key={r.code} className={open === r.code ? 'open' : ''}>
                  <div className="rec-row">
                    <div className="rec-time">{new Date(r.startedAt).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' })}</div>
                    <div className="rec-main">
                      <strong>{r.bookTitle}</strong>
                      <span className="muted small">
                        <span className="class-chip">{r.className}</span>
                        {r.teacherName && <> {r.teacherName} · </>}
                        {r.live ? <span className="live-text"><LuRadio /> 上課中</span> : r.endedAt ? fmtDur(r.endedAt - r.startedAt) : '未正常結束'}
                        {' · '}代碼 {fmtCode(r.code)}
                      </span>
                    </div>
                    <button className="pill" onClick={() => toggle(r)} aria-expanded={open === r.code}><LuUsers /> {r.students} {open === r.code ? <LuChevronUp /> : <LuChevronDown />}</button>
                    <button className="btn small primary" onClick={() => nav(`/replay/${r.bookId}/${r.code}`)}><LuPlay /> 重溫</button>
                    <button className="icon-btn danger" title="刪除記錄" aria-label="刪除記錄" onClick={() => del(r)} disabled={r.live}><LuTrash2 /></button>
                  </div>
                  {open === r.code && (
                    <div className="rec-students">
                      {students[r.code] === null || students[r.code] === undefined ? <span className="muted small">載入中…</span>
                        : students[r.code].length === 0 ? <span className="muted small">沒有學生加入</span>
                        : students[r.code].map((s, i) => (
                          <span key={i} className="stu-chip"><span className="avatar sm">{s.name.slice(0, 1)}</span>{s.name}<em>{s.joinedAt ? new Date(s.joinedAt).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' }) : ''}</em></span>
                        ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
