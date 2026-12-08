const DEFAULT_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';

export function getApiConfig() {
  return {
    baseUrl: sessionStorage.getItem('indicops_base_url') || DEFAULT_BASE_URL,
    token: sessionStorage.getItem('indicops_token') || '',
    user: JSON.parse(sessionStorage.getItem('indicops_user') || 'null'),
  };
}

export function setAuthSession({ baseUrl, token, user }) {
  sessionStorage.removeItem('indicops_admin_key');
  if (baseUrl !== undefined) sessionStorage.setItem('indicops_base_url', baseUrl);
  if (token) sessionStorage.setItem('indicops_token', token);
  else sessionStorage.removeItem('indicops_token');

  if (user) sessionStorage.setItem('indicops_user', JSON.stringify(user));
  else sessionStorage.removeItem('indicops_user');
}

export function clearAuthSession() {
  sessionStorage.removeItem('indicops_token');
  sessionStorage.removeItem('indicops_user');
  sessionStorage.removeItem('indicops_admin_key');
}

export async function apiRequest(path, { method = 'GET', params, body } = {}) {
  const { baseUrl, token } = getApiConfig();
  const url = new URL(`${baseUrl.replace(/\/$/, '')}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    });
  }

  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url.toString(), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}