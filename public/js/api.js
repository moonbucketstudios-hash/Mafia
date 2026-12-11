// fetch wrapper for the RED LEDGER API. Always same-origin with credentials, JSON in and out, and the CSRF header
// on every non-GET. Failures ({ ok:false, error }) surface as toasts unless the caller asks for quiet.
import { toast } from './ui.js';

export class ApiError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const authListeners = new Set();
/** Called when the server says the session is gone (401 code "auth"). */
export const onAuthLost = (fn) => authListeners.add(fn);

/**
 * @param {string} path  e.g. '/state' (prefixed with /api)
 * @param {{ method?: string, body?: object, quiet?: boolean, timeoutMs?: number }} [opts] timeoutMs: give up after
 *   this long (an ApiError with code 'timeout'); none by default
 */
export async function api(path, { method = 'GET', body, quiet = false, timeoutMs = 0 } = {}) {
  const init = { method, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } };
  if (method !== 'GET' && method !== 'HEAD') {
    init.headers['Content-Type'] = 'application/json';
    init.headers['X-Requested-With'] = 'RedLedger';
    init.body = JSON.stringify(body ?? {});
  }
  let timer = 0;
  if (timeoutMs > 0 && typeof AbortController === 'function') {
    const ctl = new AbortController();
    init.signal = ctl.signal;
    timer = setTimeout(() => ctl.abort(), timeoutMs);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, init);
  } catch (e) {
    clearTimeout(timer);
    const err = e?.name === 'AbortError'
      ? new ApiError('The line went quiet. Nobody answered in time.', { code: 'timeout' })
      : new ApiError('The line went dead. Check your connection and try again.', { code: 'network' });
    if (!quiet) toast(err.message, 'error');
    throw err;
  }
  clearTimeout(timer);
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || !data || data.ok !== true) {
    const message = (data && typeof data.error === 'string' && data.error) || `Something went wrong (${res.status}).`;
    const err = new ApiError(message, { status: res.status, code: data?.code || '' });
    if (res.status === 401 && err.code === 'auth') {
      for (const fn of authListeners) fn(err);
    } else if (!quiet) {
      toast(message, 'error');
    }
    throw err;
  }
  return data;
}

export const get = (path, opts) => api(path, { ...opts, method: 'GET' });
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
