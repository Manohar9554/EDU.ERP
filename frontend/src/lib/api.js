const CONFIGURED_API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

if (!CONFIGURED_API_BASE) {
  throw new Error(
    'VITE_API_URL is not set. Copy frontend/.env.example to frontend/.env and restart the dev server.'
  );
}

function resolveApiBase() {
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (protocol === 'https:' || !isLocalHost) {
      return '';
    }
  }
  return CONFIGURED_API_BASE;
}

const API_BASE = resolveApiBase();

export const SESSION_EXPIRED_EVENT = 'erp:session-expired';

// Short-lived JWT access token stored in memory only (never localStorage).
let accessToken = null;
let refreshInFlight = null;

export function notifySessionExpired() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
}

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token || null;
}

export function clearAccessToken() {
  accessToken = null;
}

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseResponse(res) {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  const text = await res.text();
  return text ? { message: text } : null;
}

export async function refreshSessionToken() {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });

    const data = await parseResponse(res);
    if (!res.ok) {
      clearAccessToken();
      if (res.status === 401 || res.status === 403) {
        notifySessionExpired();
      }
      const err = data?.error;
      throw new ApiError(res.status, err?.code || 'REFRESH_FAILED', err?.message || 'Session expired.');
    }

    setAccessToken(data.accessToken);
    return data;
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function fetchWithAuth(path, { method = 'GET', body, headers = {}, skipRefresh = false } = {}) {
  const reqHeaders = { ...headers };
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }

  let res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers: reqHeaders,
    body,
  });

  if (res.status === 401 && !skipRefresh && path !== '/api/auth/login' && path !== '/api/auth/refresh') {
    try {
      await refreshSessionToken();
      if (accessToken) {
        reqHeaders.Authorization = `Bearer ${accessToken}`;
      }
      res = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: 'include',
        headers: reqHeaders,
        body,
      });

      if (res.status === 401) {
        clearAccessToken();
        notifySessionExpired();
      }
    } catch (refreshErr) {
      clearAccessToken();
      throw refreshErr;
    }
  }

  return res;
}

export async function apiFetch(path, { method = 'GET', body, headers = {}, skipRefresh = false } = {}) {
  const reqHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const res = await fetchWithAuth(path, {
    method,
    headers: reqHeaders,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    skipRefresh,
  });

  const data = await parseResponse(res);
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(
      res.status,
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed with status ${res.status}`,
      err?.details || null
    );
  }

  return data;
}

/** Uploads a single file as multipart/form-data with the in-memory Bearer token. */
export async function apiUpload(path, file, extraFields = {}, fieldName = 'file') {
  const body = new FormData();
  body.append(fieldName, file);
  for (const [key, value] of Object.entries(extraFields || {})) {
    if (value === undefined || value === null) continue;
    body.append(key, value);
  }
  return apiFetch(path, { method: 'POST', body });
}

/** Downloads a protected binary file using the in-memory Bearer token and triggers browser save. */
export async function apiDownload(path, fallbackFilename = 'download') {
  const res = await fetchWithAuth(path, { method: 'GET' });
  if (!res.ok) {
    const data = await parseResponse(res);
    const err = data?.error;
    throw new ApiError(
      res.status,
      err?.code || 'DOWNLOAD_FAILED',
      err?.message || `Download failed with status ${res.status}`
    );
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  const filename = match ? decodeURIComponent(match[1]) : fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
