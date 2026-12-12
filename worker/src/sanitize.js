/** HTML allowlist for the station information page (docs/DESIGN.md section 4). */
import xss from 'xss';

const NONE = [];
const whiteList = {
  p: NONE, br: NONE, strong: NONE, b: NONE, em: NONE, i: NONE, u: NONE, s: NONE,
  h2: NONE, h3: NONE, h4: NONE, ul: NONE, ol: NONE, li: NONE,
  a: ['href', 'title'],
  blockquote: NONE, code: NONE, pre: NONE, hr: NONE,
  img: ['src', 'alt', 'width', 'height'],
  table: NONE, thead: NONE, tbody: NONE, tr: NONE, th: NONE, td: NONE,
  span: NONE, div: NONE,
};

/** Remove whitespace and control characters browsers ignore inside a scheme. */
function normaliseUrl(value) {
  // eslint-disable-next-line no-control-regex
  return String(value).replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
}

const filter = new xss.FilterXSS({
  whiteList,
  stripIgnoreTag: false, // other tags are escaped, not dropped
  stripIgnoreTagBody: false,
  onTagAttr(tag, name, value) {
    if (tag === 'a' && name === 'href') {
      return /^(https?:|mailto:)/i.test(normaliseUrl(value)) ? `href="${xss.escapeAttrValue(value)}"` : '';
    }
    if (tag === 'img' && name === 'src') {
      return /^https:/i.test(normaliseUrl(value)) ? `src="${xss.escapeAttrValue(value)}"` : '';
    }
    if (tag === 'img' && (name === 'width' || name === 'height')) {
      return /^\d{1,4}$/.test(String(value).trim()) ? `${name}="${String(value).trim()}"` : '';
    }
    return undefined;
  },
});

/** Clean HTML. Links get rel="noopener noreferrer" target="_blank". */
export function sanitizeHtml(input) {
  const out = filter.process(String(input ?? ''));
  // Text is entity-escaped by xss, so every literal "<a" in the output is a real, filtered tag.
  return out.replace(/<a(\s[^>]*)?>/gi, (m, attrs = '') => `<a${attrs} rel="noopener noreferrer" target="_blank">`);
}

export const LOGO_MAX_BYTES = 300 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Decode "data:image/png;base64,..." into bytes.
 * @returns {Uint8Array|null} null when it is not a PNG data URL within the size limit.
 */
export function parseLogoDataUrl(value) {
  if (typeof value !== 'string') return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!m || m[1].length > Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 4) return null;
  let bin;
  try {
    bin = atob(m[1]);
  } catch {
    return null;
  }
  if (bin.length > LOGO_MAX_BYTES || bin.length < PNG_SIGNATURE.length) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b) ? bytes : null;
}

/** Visible text of an HTML fragment, for moderation. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&lt;|&gt;|&amp;|&quot;|&#39;|&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
