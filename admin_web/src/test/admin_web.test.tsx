import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';
import { formatPaise, paiseToRupeesInput, rupeesToPaise } from '../lib/money';
import { createApiClient } from '../lib/apiClient';
import { LoginPage } from '../pages/LoginPage';
import { ProtectedRoute } from '../auth/ProtectedRoute';
import { validateImageFile } from '../components/ImageUploader';

const mockUseAuth = vi.fn();

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => mockUseAuth()
}));

describe('admin_web — Money, Single-Flight Refresh, Auth Guard & Login', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.cookie = 'XSRF-TOKEN=csrf-test-token-123';
  });

  it('formats and converts integer paise accurately', () => {
    expect(formatPaise(24050)).toBe('\u20B9240.50');
    expect(rupeesToPaise('149.99')).toBe(14999);
    expect(paiseToRupeesInput(14999)).toBe('149.99');
    expect(() => rupeesToPaise(-5)).toThrow();
  });

  it('queues simultaneous 401 responses into a single refresh request and clears session on failure', async () => {
    let currentToken: string | null = 'expired-token';
    const onSessionExpired = vi.fn(() => {
      currentToken = null;
    });

    const refreshPostSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: { data: { accessToken: 'fresh-token' } }
    });

    const client = createApiClient({
      getAccessToken: () => currentToken,
      onTokenRefreshed: (tok) => {
        currentToken = tok;
      },
      onSessionExpired,
      baseURL: 'http://localhost:5000/api/v1'
    });

    let attempts = 0;
    client.defaults.adapter = async (config) => {
      attempts += 1;
      if (String(config.headers?.Authorization || '').includes('expired')) {
        throw new axios.AxiosError('Unauthorized', '401', config, undefined, {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config,
          data: { message: 'Expired' }
        });
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { ok: true }
      };
    };

    const [r1, r2] = await Promise.all([client.get('/admin/orders'), client.get('/admin/dashboard')]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(refreshPostSpy).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(4);
    expect(currentToken).toBe('fresh-token');

    // Now simulate refresh failure -> clears session
    currentToken = 'expired-again';
    refreshPostSpy.mockRejectedValueOnce(new Error('Refresh expired'));
    await expect(client.get('/admin/orders')).rejects.toThrow();
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(currentToken).toBeNull();
  });

  it('ProtectedRoute redirects unauthenticated users to /login', () => {
    mockUseAuth.mockReturnValue({
      admin: null,
      isInitializing: false,
      api: axios,
      login: vi.fn(),
      logout: vi.fn()
    });

    render(
      <MemoryRouter initialEntries={['/orders']}>
        <Routes>
          <Route path="/login" element={<div>Login View</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/orders" element={<div>Protected Orders</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Login View')).toBeInTheDocument();
  });

  it('LoginPage submits credentials and displays API errors', async () => {
    const loginMock = vi.fn().mockRejectedValueOnce(new Error('Invalid credentials'));
    mockUseAuth.mockReturnValue({
      admin: null,
      isInitializing: false,
      api: axios,
      login: loginMock,
      logout: vi.fn()
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/Admin Email/i), {
      target: { value: 'admin@freshbasket.local' }
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'WrongPass' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid credentials');
    expect(loginMock).toHaveBeenCalledWith('admin@freshbasket.local', 'WrongPass');
  });

  it('validateImageFile enforces JPEG/PNG/WebP MIME types and 5 MB max limit', () => {
    const validFile = new File([new Uint8Array(1024)], 'apple.webp', { type: 'image/webp' });
    expect(validateImageFile(validFile)).toBeNull();

    const invalidMime = new File([new Uint8Array(1024)], 'doc.pdf', { type: 'application/pdf' });
    expect(validateImageFile(invalidMime)).toMatch(/JPEG, PNG, and WebP/i);

    const hugeFile = new File([new Uint8Array(6 * 1024 * 1024)], 'huge.png', { type: 'image/png' });
    expect(validateImageFile(hugeFile)).toMatch(/5 MB/i);
  });
});
