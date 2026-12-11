// frontend/src/api/client.js
const STORAGE_KEYS = {
  baseUrl: 'indicops_api_url',
  token: 'indicops_token',
  user: 'indicops_user',
};

const DEFAULT_API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

export function getApiConfig() {
  const baseUrl = sessionStorage.getItem(STORAGE_KEYS.baseUrl) || DEFAULT_API_URL;
  const token = sessionStorage.getItem(STORAGE_KEYS.token) || '';
  let user = null;
  try {
    const rawUser = sessionStorage.getItem(STORAGE_KEYS.user);
    user = rawUser ? JSON.parse(rawUser) : null;
  } catch {
    user = null;
  }
  return { baseUrl, token, user };
}

export function setAuthSession({ baseUrl, token, user }) {
  if (baseUrl !== undefined) {
    sessionStorage.setItem(STORAGE_KEYS.baseUrl, baseUrl.trim().replace(/\/+$/, ''));
  }
  if (token !== undefined) {
    if (token) sessionStorage.setItem(STORAGE_KEYS.token, token);
    else sessionStorage.removeItem(STORAGE_KEYS.token);
  }
  if (user !== undefined) {
    if (user) sessionStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    else sessionStorage.removeItem(STORAGE_KEYS.user);
  }
}

export function clearAuthSession() {
  sessionStorage.removeItem(STORAGE_KEYS.token);
  sessionStorage.removeItem(STORAGE_KEYS.user);
}

export async function apiRequest(path, { method = 'GET', body, params, headers: customHeaders = {} } = {}) {
  const { baseUrl, token } = getApiConfig();
  const url = new URL(`${baseUrl}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    });
  }

  const headers = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...customHeaders,
  };

  const res = await fetch(url.toString(), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail =
      typeof data?.detail === 'string'
        ? data.detail
        : data?.detail?.message || `Request failed (${res.status})`;
    throw new Error(detail);
  }
  return data;
}