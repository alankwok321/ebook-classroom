// Shared check for the Vercel functions: is this Firebase ID token a signed-in, allow-listed teacher?
const API_KEY = 'AIzaSyC_7Vj2wM35LHyJKgpxiA0lffYBrPypMpc';
const DB = 'https://ebook-classroom-default-rtdb.asia-southeast1.firebasedatabase.app';

export async function verifyTeacher(idToken) {
  if (!idToken || typeof idToken !== 'string') throw new Error('not signed in');
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  const j = await r.json();
  const user = j.users?.[0];
  if (!r.ok || !user?.email || !user.emailVerified) throw new Error('invalid sign-in');
  const key = user.email.toLowerCase().replace(/\./g, ',');
  const t = await fetch(`${DB}/teacherEmails/${encodeURIComponent(key)}.json?auth=${encodeURIComponent(idToken)}`);
  if (!t.ok || (await t.json()) !== true) throw new Error('not a teacher');
  return user.email;
}
