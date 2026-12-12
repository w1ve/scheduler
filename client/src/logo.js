/**
 * Turn any image the browser can decode (PNG, JPEG, GIF, WebP, BMP, SVG,
 * AVIF) into a PNG data URL scaled to fit 276 x 92 px, keeping the aspect
 * ratio on a transparent background. 276 x 92 is twice the 46 px header logo.
 *
 * The file is read as a data: URL (not a blob: URL) because the site's
 * Content-Security-Policy allows img-src data: but not blob:.
 */
export const LOGO_MAX_W = 276;
export const LOGO_MAX_H = 92;
const MAX_BYTES = 300 * 1024;

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('read'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode'));
    img.src = src;
  });
}

/** Resolves to a PNG data URL, or rejects with Error('decode' | 'read' | 'size'). */
export async function imageFileToPngDataUrl(file) {
  const img = await loadImage(await readAsDataUrl(file));
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '');
  const w = img.naturalWidth || LOGO_MAX_W;
  const h = img.naturalHeight || LOGO_MAX_H;
  let scale = Math.min(LOGO_MAX_W / w, LOGO_MAX_H / h);
  if (!isSvg) scale = Math.min(scale, 1); // never enlarge a bitmap
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, cw, ch);
  const dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length * 0.75 > MAX_BYTES) throw new Error('size');
  return dataUrl;
}
