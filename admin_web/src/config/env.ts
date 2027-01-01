const defaultApiBaseUrl = import.meta.env.DEV ? '/api/v1' : 'http://localhost:5000/api/v1';
const rawApiBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || defaultApiBaseUrl;

export const ENV = {
  API_BASE_URL: rawApiBaseUrl.replace(/\/+$/, '')
} as const;
