// Deletes a book's files from Vercel Blob (teachers only).
import { del } from '@vercel/blob';
import { verifyTeacher } from './_teacher.js';

export async function POST(request) {
  try {
    const { urls, idToken } = await request.json();
    await verifyTeacher(idToken);
    const list = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === 'string' && u.includes('.blob.vercel-storage.com/'));
    if (list.length) await del(list);
    return Response.json({ ok: true, deleted: list.length });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }
}
