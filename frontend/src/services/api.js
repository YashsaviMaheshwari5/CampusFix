// Frontend API helper: fetch browser ka HTTP client hai; REST methods (GET/POST/PATCH/DELETE) backend routes call karte hain.
// async/await Promise ke result ka wait karta hai; JSON.stringify request bhejta hai, response.json() reply padhta hai.
// Error handling network/HTTP failures ko ApiError me badalti hai; AbortSignal request cancel kar sakta hai.
export function defaultApiBaseUrl(location = globalThis.window?.location) {
  if (location?.protocol && location?.hostname) return `${location.protocol}//${location.hostname}:4000/api`;
  return 'http://localhost:4000/api';
}

export function resolveApiBaseUrl({ configuredUrl, production, location } = {}) {
  if (configuredUrl) return configuredUrl;
  if (production) return '/api';
  return defaultApiBaseUrl(location);
}

export const API_BASE_URL = resolveApiBaseUrl({
  configuredUrl: import.meta.env?.VITE_API_URL,
  production: import.meta.env?.PROD,
});

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.name = 'ApiError'; this.status = status; this.code = code; }
}

export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      signal,
      headers: body instanceof FormData ? {} : body ? { 'Content-Type': 'application/json' } : {},
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach CampusFix. Check that the API server is running.', 0, 'NETWORK_ERROR');
  }
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) throw new ApiError(payload.error?.message || `Request failed (${response.status}).`, response.status, payload.error?.code);
  return payload.data;
}

export async function apiDownload(path, { signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include', signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach CampusFix. Check that the API server is running.', 0, 'NETWORK_ERROR');
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(payload.error?.message || `Request failed (${response.status}).`, response.status, payload.error?.code);
  }
  return response.blob();
}
