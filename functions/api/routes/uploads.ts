import { Hono } from 'hono';
import type { AuthContext, Env, ProjectRow } from '../env';
import { requireProjectAccess } from '../middleware/auth';

export const uploadsRoutes = new Hono<{
  Bindings: Env;
  Variables: { auth: AuthContext; project: ProjectRow };
}>();

const ALLOWED_CATEGORIES = new Set(['dr', 'site', 'payment']);

/**
 * Inspects file magic bytes to verify the upload is a genuine JPEG, PNG, or WebP image
 * (blocks spoofed HTML/SVG/script uploads).
 */
function detectImageType(buf: ArrayBuffer): { mime: string; ext: string } | null {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

uploadsRoutes.post('/:projectId', requireProjectAccess, async (c) => {
  const auth = c.get('auth');
  const project = c.get('project');

  const form = await c.req.formData();
  const file = form.get('file');
  const category = String(form.get('category') || 'site');

  if (!ALLOWED_CATEGORIES.has(category)) {
    return c.json({ error: 'Invalid upload category' }, 400);
  }
  if (auth.role === 'foreman' && category === 'payment') {
    return c.json({ error: 'Forbidden' }, 403);
  }
  if (auth.role === 'owner' && category !== 'payment') {
    return c.json({ error: 'Forbidden' }, 403);
  }
  if (!(file instanceof File)) {
    return c.json({ error: 'Missing file upload' }, 400);
  }
  if (file.size > 3 * 1024 * 1024) {
    return c.json({ error: 'File exceeds 3MB limit after compression' }, 400);
  }

  const bytes = await file.arrayBuffer();
  const detected = detectImageType(bytes);
  if (!detected) {
    return c.json(
      { error: 'Unsupported file format. Only JPEG, PNG, and WebP photos are allowed.' },
      400
    );
  }

  if (!c.env.PHOTOS) {
    return c.json({ error: 'Photo storage (R2) is not enabled yet.' }, 503);
  }

  const r2Key = `projects/${project.id}/${category}/${crypto.randomUUID()}.${detected.ext}`;
  await c.env.PHOTOS.put(r2Key, bytes, {
    httpMetadata: { contentType: detected.mime },
  });

  return c.json({ r2Key }, 201);
});

uploadsRoutes.get('/:projectId/*', requireProjectAccess, async (c) => {
  if (!c.env.PHOTOS) {
    return c.json({ error: 'Photo storage (R2) is not enabled yet.' }, 503);
  }
  const auth = c.get('auth');
  const project = c.get('project');
  const rawKey = c.req.path.split(`/uploads/${project.id}/`)[1];
  if (!rawKey) return c.json({ error: 'Not found' }, 404);

  const r2Key = decodeURIComponent(rawKey);
  if (!r2Key.startsWith(`projects/${project.id}/`) || r2Key.includes('..')) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  if (
    r2Key.includes('/dr/') &&
    auth.role === 'owner' &&
    project.share_materials_with_owner !== 1
  ) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const obj = await c.env.PHOTOS.get(r2Key);
  if (!obj) return c.json({ error: 'Photo not found' }, 404);

  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
});
