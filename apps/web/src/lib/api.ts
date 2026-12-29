import { storedAuth, useAuth } from './auth';
import { phone, renewFromPhone } from './phone';

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: any) { super(message); }
}

/** Nest returns {message: string | string[]}; some conflicts also carry a machine-readable `code`. */
const messageOf = (b: any, fallback: string) => (Array.isArray(b?.message) ? b.message.join('; ') : b?.message ?? fallback);

let refreshing: Promise<'ok' | 'denied' | 'offline'> | null = null;
/** Only one tab renews at a time; the others wait and then use the code it was given. */
const oneTab = <T>(work: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request('ajay-sign-in', work) as Promise<T> : work());

/** One refresh at a time, shared by every request that hits a 401. */
export function refreshSession() {
  refreshing ??= oneTab(async () => {
    if (phone) {
      const r = await renewFromPhone(useAuth.getState().accessToken);
      if (r.state === 'ok') useAuth.setState({ accessToken: r.accessToken });
      return r.state;
    }
    const mine = useAuth.getState(), saved = storedAuth();
    let code = saved?.user?.id === mine.user?.id && saved?.refreshToken ? saved.refreshToken : mine.refreshToken;
    for (let again = true; ; again = false) {
      if (!code) return 'denied' as const;
      try {
        const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: code }) });
        if (res.status === 401 || res.status === 400) {
          const newer = storedAuth()?.refreshToken;                 // a browser without locks: another tab was faster
          if (again && newer && newer !== code) { code = newer; continue; }
          return 'denied' as const;
        }
        if (!res.ok) return 'offline' as const;
        useAuth.getState().setTokens(await res.json());
        return 'ok' as const;
      } catch { return 'offline' as const; }                      // no network: keep the session and work offline
    }
  }).finally(() => { refreshing = null; });
  return refreshing;
}

type Opts = { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined | null>; timeoutMs?: number };

/** With `timeoutMs`, no answer in time counts as no connection (a TypeError, like fetch's own). */
export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  if (!opts.timeoutMs) return request<T>(path, opts);
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new TypeError('The server did not answer in time')); ctl.abort(); }, opts.timeoutMs); });
  try { return await Promise.race([request<T>(path, opts, ctl.signal), late]); } finally { clearTimeout(timer); }
}

async function request<T>(path: string, opts: Opts, signal?: AbortSignal): Promise<T> {
  const pairs = Object.entries(opts.query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]);
  const qs = pairs.length ? '?' + new URLSearchParams(pairs).toString() : '';
  const isForm = opts.body instanceof FormData;                       // file uploads: the browser sets the multipart header itself
  const call = () => fetch(`${BASE}${path}${qs}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { ...(opts.body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...(useAuth.getState().accessToken ? { Authorization: `Bearer ${useAuth.getState().accessToken}` } : {}) },
    body: opts.body ? (isForm ? (opts.body as FormData) : JSON.stringify(opts.body)) : undefined, signal,
  });
  let res = await call();
  if (res.status === 401 && useAuth.getState().refreshToken && path !== '/auth/login') {
    const r = await refreshSession();
    if (r === 'ok') res = await call();
    else if (r === 'denied') { useAuth.getState().logout(); throw new ApiError(401, 'Your session has ended. Please sign in again.'); }
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? safeJson(text, res) : undefined;
  if (!res.ok) throw new ApiError(res.status, messageOf(body, notFromErp(res.status)), body?.code, body);
  return body as T;
}
const safeJson = (t: string, res: Response) => { try { return JSON.parse(t); } catch { return { message: res.ok ? t : notFromErp(res.status) }; } };
/** An error page of the web server in front of the ERP says nothing to the person at the till. */
const notFromErp = (status: number) => (status >= 502 && status <= 504 ? 'The ERP server is not answering right now. Wait a minute and try again. If it stays like this, the server has to be restarted.'
  : status === 413 ? 'This file is too large' : `Something went wrong (error ${status})`);

/** Authenticated download (PDF etc.): the browser cannot send our bearer token on a plain link, so fetch it as a blob. */
export async function apiBlob(path: string, post?: object): Promise<Blob> {
  const call = () => fetch(`${BASE}${path}`, { ...(post && { method: 'POST', body: JSON.stringify(post) }),
    headers: { ...(post && { 'Content-Type': 'application/json' }), ...(useAuth.getState().accessToken ? { Authorization: `Bearer ${useAuth.getState().accessToken}` } : {}) } });
  let res = await call();
  if (res.status === 401 && useAuth.getState().refreshToken) {
    if ((await refreshSession()) === 'ok') res = await call();
  }
  if (!res.ok) { const t = safeJson(await res.text(), res); throw new ApiError(res.status, messageOf(t, 'Could not open the file')); }
  return res.blob();
}
