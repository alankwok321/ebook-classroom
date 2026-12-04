// Classes / roles for the backends without accounts (the Node server and the offline demo):
// one built-in "全部書本" class, the signed-in teacher acts as admin, records come from each book.
import { api, auth } from './api.js';

const NA = () => { throw new Error('這個版本不支援帳戶管理（請使用 Firebase 版本）'); };
export async function getMe() { return auth.token ? { email: 'teacher', name: '老師', isAdmin: true, isTeacher: true, key: 'teacher' } : null; }
export async function listClasses() {
  const books = await api('/books');
  return [{ id: 'all', name: '全部書本', teachers: [], books: books.map((b) => b.id), live: Object.fromEntries(books.filter((b) => b.live).map((b) => [b.id, b.live])) }];
}
export async function listAllBooks() { return Object.fromEntries((await api('/books')).map((b) => [b.id, b])); }
export const saveClass = NA, deleteClass = NA, setClassTeacher = NA, setClassBook = NA, addTeacher = NA, removeTeacher = NA, setAdmin = NA;
export async function listTeachers() { return []; }
export async function listRecords() {
  const books = await api('/books');
  const out = [];
  for (const b of books) {
    const recs = await api(`/books/${b.id}/recordings`).catch(() => []);
    for (const r of recs) out.push({ code: r.code, id: r.id, classId: 'all', className: '全部書本', bookId: b.id, bookTitle: b.title, teacherEmail: '', teacherName: '老師', startedAt: r.startedAt, endedAt: r.endedAt, students: r.students || 0, live: !r.endedAt });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}
export async function lessonStudents() { return []; }
export async function deleteRecord(rec) { await api(`/books/${rec.bookId}/recordings/${rec.id || rec.code}`, { method: 'DELETE' }); }
export const CLASSES = false;
export const CLASS_CODES = false;
export const resetClassCode = NA, removeStudent = NA, joinClass = NA, leaveClass = NA;
export async function hasStudentClasses() { return false; }
export async function myStudentClasses() { return []; }
export function watchClassLive() { return () => {}; }
export async function bookTitle() { return ''; }
export const STUDENT_GOOGLE = false;
export async function studentSignIn() { NA(); }
export async function currentAccount() { return null; }

export const CAN_CREATE_CLASS = false;
export async function createMyClass() { NA(); }
export const UNIFIED_LOGIN = false;
export async function signIn() { NA(); }
export async function whoAmI() { return null; }
export const MY_SHELF = false;
export async function getShelfOrder() { try { return JSON.parse(localStorage.getItem('ebook.order') || '[]'); } catch { return []; } }
export async function saveShelfOrder(ids) { localStorage.setItem('ebook.order', JSON.stringify(ids)); }
export const INVITES = false;
export function parseEmails() { return { ok: [], bad: [] }; }
export const inviteStudents = NA, removeInvite = NA;
export const PROFILE = false;
export async function myName() { try { return localStorage.getItem('ebook.name') || ''; } catch { return ''; } }
export const getProfile = NA, saveProfile = NA;
