import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { createApiClient, extractApiErrorMessage, readCookie } from '../lib/apiClient';
import type { AdminUser } from '../lib/types';

interface AuthContextValue {
  admin: AdminUser | null;
  isInitializing: boolean;
  api: AxiosInstance;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const accessTokenRef = useRef<string | null>(null);
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  const clearSession = useCallback(() => {
    accessTokenRef.current = null;
    setAdmin(null);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        getAccessToken: () => accessTokenRef.current,
        onTokenRefreshed: (token) => {
          accessTokenRef.current = token;
        },
        onSessionExpired: clearSession
      }),
    [clearSession]
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      // Only attempt silent refresh if CSRF cookie exists from an earlier browser session
      const csrf = readCookie('XSRF-TOKEN');
      if (!csrf) {
        if (active) setIsInitializing(false);
        return;
      }
      try {
        const res = await api.post<{ data: { admin: AdminUser; accessToken: string } }>(
          '/auth/admin/refresh',
          {}
        );
        if (active && res.data?.data?.accessToken) {
          accessTokenRef.current = res.data.data.accessToken;
          setAdmin(res.data.data.admin);
        }
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setIsInitializing(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, [api, clearSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      try {
        const res = await api.post<{ data: { admin: AdminUser; accessToken: string } }>(
          '/auth/admin/login',
          { email: email.trim(), password }
        );
        accessTokenRef.current = res.data.data.accessToken;
        setAdmin(res.data.data.admin);
      } catch (err) {
        throw new Error(extractApiErrorMessage(err));
      }
    },
    [api]
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/admin/logout', {});
    } catch {
      // Clear local memory session regardless
    } finally {
      clearSession();
    }
  }, [api, clearSession]);

  const value = useMemo(
    () => ({ admin, isInitializing, api, login, logout }),
    [admin, isInitializing, api, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
