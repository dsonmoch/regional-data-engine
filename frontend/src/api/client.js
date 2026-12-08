const DEFAULT_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const STORAGE_KEY_URL = 'rde_api_base_url';
const STORAGE_KEY_ADMIN = 'rde_admin_key';

export function getApiConfig() {
  return {
    baseUrl: sessionStorage.getItem(STORAGE_KEY_URL) || DEFAULT_BASE_URL,
    adminKey: sessionStorage.getItem(STORAGE_KEY_ADMIN) || '',
  };
}

export function setApiConfig({ baseUrl, adminKey }) {
  if (baseUrl !== undefined) {
    sessionStorage.setItem(STORAGE_KEY_URL, baseUrl.trim() || DEFAULT_BASE_URL);
  }
  if (adminKey !== undefined) {
    sessionStorage.setItem(STORAGE_KEY_ADMIN, adminKey.trim());
  }
}

export async function apiRequest(path, { method = 'GET', body = null, params = null } = {}) {
  const { baseUrl, adminKey } = getApiConfig();
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`);

  if (params && typeof params === 'object') {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    });
  }

  const headers = {};
  if (adminKey) {
    headers['X-Admin-Key'] = adminKey;
  }
  if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url.toString(), {
    method,
    headers,
    body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const detail =
      typeof data?.detail === 'string'
        ? data.detail
        : data?.detail?.message || JSON.stringify(data?.detail || data);
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }

  return data;
}