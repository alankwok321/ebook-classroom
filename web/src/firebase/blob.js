// Uploads straight from the browser to Vercel Blob (no 4.5 MB function limit).
// /api/blob-upload checks the teacher's Firebase sign-in before issuing an upload token.
import { upload } from '@vercel/blob/client';

export async function uploadToBlob(pathname, data, { contentType, idToken, onProgress } = {}) {
  const res = await upload(pathname, data, {
    access: 'public',
    handleUploadUrl: '/api/blob-upload',
    clientPayload: JSON.stringify({ idToken }),
    contentType,
    multipart: (data.size || 0) > 8 * 1024 * 1024,
    onUploadProgress: onProgress ? (e) => onProgress((e.percentage ?? 0) / 100) : undefined,
  });
  return { url: res.url, pathname: res.pathname };
}
