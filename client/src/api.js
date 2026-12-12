/**
 * Thin fetch wrapper for the scheduler API (DESIGN.md sections 5 and 6).
 *
 * Every request carries X-Requested-With, which the server requires as its
 * CSRF defence. Club calls go to /<CALL>/api, global calls to /api.
 */

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    // Server error code, e.g. "hours_taken"; 'network' when no reply arrived.
    this.code = data?.error || (status ? `http_${status}` : 'network');
  }
}

async function request(base, method, path, body) {
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Network error', 0, null);
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    throw new ApiError(data?.message || data?.error || `Request failed (${res.status})`, res.status, data);
  }
  return data;
}

/** Global API: /api/... */
export const globalApi = {
  health: () => request('/api', 'GET', '/health'),
  checkCallsign: (callsign) =>
    request('/api', 'GET', `/clubs/check?callsign=${encodeURIComponent(callsign)}`),
  createClub: (payload) => request('/api', 'POST', '/clubs', payload),
};

/** Club API: /<CALL>/api/... */
export function clubApi(callsign) {
  const base = `/${encodeURIComponent(callsign)}/api`;
  const r = (method, path, body) => request(base, method, path, body);
  return {
    club: () => r('GET', '/club'),
    updateClub: (payload) => r('PATCH', '/club', payload),
    deleteClub: (confirm) => r('DELETE', '/club', { confirm }),
    health: () => r('GET', '/health'),

    me: () => r('GET', '/me'),
    login: (login, password) => r('POST', '/login', { login, password }),
    tokenLogin: (token) => r('POST', '/token-login', { token }),
    forgot: (login) => r('POST', '/forgot', { login }),
    logout: () => r('POST', '/logout'),
    changePassword: (currentPassword, newPassword) =>
      r('PATCH', '/me/password', currentPassword ? { currentPassword, newPassword } : { newPassword }),

    listRadios: (all = false) => r('GET', `/radios${all ? '?all=1' : ''}`),
    createRadio: (payload) => r('POST', '/radios', payload),
    updateRadio: (id, payload) => r('PATCH', `/radios/${id}`, payload),
    setRadioStatus: (id, status) => r('PUT', `/radios/${id}/status`, { status }),
    deleteRadio: (id, force = false) => r('DELETE', `/radios/${id}${force ? '?force=1' : ''}`),

    listReservations: (start, end, radioId) =>
      r('GET', `/reservations?start=${start}&end=${end}${radioId ? `&radioId=${radioId}` : ''}`),
    // opts: { hours = 1, description = '' }. All hours are booked or none.
    reserve: (radioId, startUtc, opts = {}) => r('POST', '/reservations', { radioId, startUtc, ...opts }),
    release: (id) => r('DELETE', `/reservations/${id}`),

    listUsers: () => r('GET', '/users'),
    createUser: (payload) => r('POST', '/users', payload),
    updateUser: (id, payload) => r('PATCH', `/users/${id}`, payload),
    resetPassword: (id) => r('POST', `/users/${id}/reset-password`),
    deleteUser: (id) => r('DELETE', `/users/${id}`),
  };
}
