/**
 * Resizes and compresses a camera/gallery photo on-device using Canvas
 * (max 1280px longest edge, ~150-250KB WebP/JPEG) so uploads succeed on slow PH prepaid data.
 */
export async function compressSitePhoto(
  file: File,
  maxEdge = 1280,
  quality = 0.75
): Promise<{ blob: Blob; filename: string; sizeKb: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const tryEncode = (mime: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

  let blob = await tryEncode('image/webp');
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await tryEncode('image/jpeg');
    ext = 'jpg';
  }
  if (!blob) throw new Error('Photo compression failed');

  return {
    blob,
    filename: `site-${Date.now()}.${ext}`,
    sizeKb: Math.max(1, Math.round(blob.size / 1024)),
  };
}
