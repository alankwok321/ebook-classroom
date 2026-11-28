// Issues Vercel Blob client-upload tokens to signed-in teachers only.
import { handleUpload } from '@vercel/blob/client';
import { verifyTeacher } from './_teacher.js';

export async function POST(request) {
  const body = await request.json();
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { idToken } = JSON.parse(clientPayload || '{}');
        const email = await verifyTeacher(idToken);
        if (!/^(books|covers)\//.test(pathname)) throw new Error('bad path');
        return {
          allowedContentTypes: ['application/pdf', 'application/epub+zip', 'application/octet-stream', 'image/png'],
          maximumSizeInBytes: 500 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ email }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }
}
