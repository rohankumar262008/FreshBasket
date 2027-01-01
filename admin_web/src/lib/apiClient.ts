import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { ENV } from '../config/env';

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function extractApiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | {
          message?: string;
          error?: {
            message?: string;
            details?: Array<{ field?: string; message?: string }>;
          };
        }
      | undefined;
    const baseMessage = data?.error?.message || data?.message || err.message || 'Request failed';
    const details = Array.isArray(data?.error?.details) ? data.error.details : [];
    const detailText = details
      .map((d) => {
        const msg = d?.message?.trim();
        if (!msg) return '';
        return d.field ? `${d.field}: ${msg}` : msg;
      })
      .filter(Boolean)
      .join('; ');
    return detailText ? `${baseMessage}: ${detailText}` : baseMessage;
  }
  if (err instanceof Error) return err.message;
  return 'Unexpected error occurred';
}

export function createApiClient(options: {
  getAccessToken: () => string | null;
  onTokenRefreshed: (accessToken: string) => void;
  onSessionExpired: () => void;
  baseURL?: string;
}): AxiosInstance {
  const instance = axios.create({
    baseURL: options.baseURL ?? ENV.API_BASE_URL,
    withCredentials: true,
    headers: { 'Content-Type': 'application/json' },
    timeout: 15000
  });

  let refreshPromise: Promise<string | null> | null = null;

  async function runSingleFlightRefresh(): Promise<string | null> {
    if (refreshPromise) {
      return refreshPromise;
    }

    refreshPromise = (async () => {
      try {
        const csrfToken = readCookie('XSRF-TOKEN');
        const res = await axios.post<{ data?: { accessToken?: string } }>(
          `${options.baseURL ?? ENV.API_BASE_URL}/auth/admin/refresh`,
          {},
          {
            withCredentials: true,
            headers: {
              'Content-Type': 'application/json',
              ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {})
            }
          }
        );
        const newToken = res.data?.data?.accessToken ?? null;
        if (!newToken) {
          options.onSessionExpired();
          return null;
        }
        options.onTokenRefreshed(newToken);
        return newToken;
      } catch {
        options.onSessionExpired();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  }

  instance.interceptors.request.use((config) => {
    const token = options.getAccessToken();
    if (token) {
      config.headers.set('Authorization', `Bearer ${token}`);
    }
    if (config.url?.includes('/auth/admin/')) {
      const csrfToken = readCookie('XSRF-TOKEN');
      if (csrfToken) {
        config.headers.set('X-CSRF-Token', csrfToken);
      }
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const config = error.config as RetryableConfig | undefined;
      const status = error.response?.status;
      const isAuthRefreshOrLogin =
        config?.url?.includes('/auth/admin/login') || config?.url?.includes('/auth/admin/refresh');

      if (status === 401 && config && !config._retried && !isAuthRefreshOrLogin) {
        config._retried = true;
        const freshToken = await runSingleFlightRefresh();
        if (freshToken) {
          config.headers.set('Authorization', `Bearer ${freshToken}`);
          return instance.request(config);
        }
      }
      return Promise.reject(error);
    }
  );

  return instance;
}
