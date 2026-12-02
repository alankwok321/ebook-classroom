// Book files and covers live in Firebase Storage (bucket ebook-classroom.firebasestorage.app).
// Uploads go straight from the teacher's browser; storage.rules allows only teacher accounts to write.
// Downloads go through /fbs/* on our own domain (a Vercel rewrite to firebasestorage.googleapis.com),
// so the browser never needs a CORS setting on the bucket.
import { getApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getStorage, ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';

const storage = () => getStorage(getApp());

export function uploadFile(path, data, { contentType, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(ref(storage(), path), data, { contentType, cacheControl: 'private, max-age=31536000' });
    task.on('state_changed',
      (s) => onProgress?.(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0),
      (e) => reject(new Error(e.code === 'storage/unauthorized' ? '沒有上載權限（只限老師帳戶）' : e.code === 'storage/quota-exceeded' ? 'Firebase Storage 已超出容量' : '上載失敗：' + (e.message || e.code))),
      async () => resolve({ path, url: await getDownloadURL(task.snapshot.ref) }));
  });
}

export async function deleteFile(path) {
  try { await deleteObject(ref(storage(), path)); } catch (e) { if (e.code !== 'storage/object-not-found') console.warn('delete', path, e); }
}

// Same-origin URL for fetch() (pdf.js / JSZip need the bytes, which cross-origin fetch would block)
export const sameOrigin = (url) => (url && url.startsWith('https://firebasestorage.googleapis.com/') ? '/fbs/' + url.slice('https://firebasestorage.googleapis.com/'.length) : url);
