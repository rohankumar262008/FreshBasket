const rawApiBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:5000/api/v1';

export const ENV = {
  API_BASE_URL: rawApiBaseUrl.replace(/\/+$/, '')
} as const;
