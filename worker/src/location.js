/**
 * Radio location parsing. Admins enter either a Maidenhead grid square
 * ("KH67", "KH67rt", "KH67rt12") or decimal "latitude, longitude"
 * ("-12.1667, 33.4667", south and west negative). The desktop display uses the
 * coordinates to show sunrise and sunset.
 */

const GRID_RE = /^([A-R]{2})([0-9]{2})(?:([A-X]{2})([0-9]{2})?)?$/i;
const LATLON_RE = /^\s*([+-]?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d{1,3}(?:\.\d+)?)\s*$/;

/** Centre of a Maidenhead locator, or null if it is not one. */
export function gridToLatLon(grid) {
  const m = GRID_RE.exec(String(grid).trim());
  if (!m) return null;
  const [, field, square, sub, ext] = m;
  const f = field.toUpperCase();
  let lon = -180 + (f.charCodeAt(0) - 65) * 20 + Number(square[0]) * 2;
  let lat = -90 + (f.charCodeAt(1) - 65) * 10 + Number(square[1]);
  let lonSize = 2;
  let latSize = 1;
  if (sub) {
    const s = sub.toLowerCase();
    lonSize = 2 / 24;
    latSize = 1 / 24;
    lon += (s.charCodeAt(0) - 97) * lonSize;
    lat += (s.charCodeAt(1) - 97) * latSize;
    if (ext) {
      lonSize /= 10;
      latSize /= 10;
      lon += Number(ext[0]) * lonSize;
      lat += Number(ext[1]) * latSize;
    }
  }
  return { latitude: round(lat + latSize / 2), longitude: round(lon + lonSize / 2) };
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Parse an admin-entered location.
 *
 * @returns {{latitude: number, longitude: number} | null | undefined}
 *   coordinates, null for an empty value, or undefined when the text is not
 *   a valid grid square or latitude/longitude pair.
 */
export function parseLocation(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  const grid = gridToLatLon(value);
  if (grid) return grid;
  const m = LATLON_RE.exec(value);
  if (!m) return undefined;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return { latitude: round(latitude), longitude: round(longitude) };
}
