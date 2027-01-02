import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';
import { formatPaise, paiseToRupeesInput, rupeesToPaise } from '../lib/money';
import { createApiClient, extractApiErrorMessage } from '../lib/apiClient';
import { LoginPage } from '../pages/LoginPage';
import { CategoriesPage } from '../pages/CategoriesPage';
import { InventoryPage } from '../pages/InventoryPage';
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

  it('CategoriesPage lists inactive categories, filters, sorts, edits displayOrder, deactivates with confirmation, and reactivates', async () => {
    let store = [
      { id: 'c2', name: 'Dairy', slug: 'dairy', displayOrder: 2, isActive: true },
      { id: 'c1', name: 'Fruits', slug: 'fruits', displayOrder: 1, isActive: false }
    ];

    const getMock = vi.fn(async (url: string) => {
      expect(url).toBe('/categories?includeInactive=true');
      return { data: { data: { categories: store } } };
    });

    const patchMock = vi.fn(async (url: string, body?: Record<string, unknown>) => {
      if (url === '/categories/c2/deactivate') {
        store = store.map((c) => (c.id === 'c2' ? { ...c, isActive: false } : c));
        return { data: { data: { category: store[0] } } };
      }
      if (url === '/categories/c1' && body) {
        store = store.map((c) =>
          c.id === 'c1'
            ? {
                ...c,
                name: (body.name as string | undefined) ?? c.name,
                slug: (body.slug as string | undefined) ?? c.slug,
                displayOrder: (body.displayOrder as number | undefined) ?? c.displayOrder,
                isActive: (body.isActive as boolean | undefined) ?? c.isActive
              }
            : c
        );
        return { data: { data: { category: store[1] } } };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });

    mockUseAuth.mockReturnValue({
      admin: { id: 'a1', email: 'admin@freshbasket.local', name: 'Admin', role: 'super_admin' },
      isInitializing: false,
      api: { get: getMock, post: vi.fn(), patch: patchMock },
      login: vi.fn(),
      logout: vi.fn()
    });

    render(
      <MemoryRouter>
        <CategoriesPage />
      </MemoryRouter>
    );

    // 1. Both active and inactive categories load and sort ascending by displayOrder (Fruits=1 before Dairy=2)
    await screen.findByText('Fruits');
    expect(screen.getByText('Dairy')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Fruits');
    expect(rows[2]).toHaveTextContent('Dairy');

    // 2. Filter Active / Inactive / All
    fireEvent.click(screen.getByRole('button', { name: /Inactive \(1\)/i }));
    expect(screen.getByText('Fruits')).toBeInTheDocument();
    expect(screen.queryByText('Dairy')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Active \(1\)/i }));
    expect(screen.getByText('Dairy')).toBeInTheDocument();
    expect(screen.queryByText('Fruits')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /All \(2\)/i }));
    expect(screen.getByText('Fruits')).toBeInTheDocument();
    expect(screen.getByText('Dairy')).toBeInTheDocument();

    // 3. Toggle sort order DESC -> Dairy(2) before Fruits(1)
    fireEvent.click(screen.getByRole('button', { name: /Order: Low to High/i }));
    const descRows = screen.getAllByRole('row');
    expect(descRows[1]).toHaveTextContent('Dairy');
    expect(descRows[2]).toHaveTextContent('Fruits');

    // 4. Reactivate inactive Fruits
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith('/categories/c1', { isActive: true });
    });
    expect(await screen.findByText(/Category "Fruits" reactivated/i)).toBeInTheDocument();

    // 5. Edit Fruits displayOrder
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]); // Fruits is second row while DESC
    const orderInput = screen.getByLabelText(/Display Order/i);
    fireEvent.change(orderInput, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith('/categories/c1', {
        name: 'Fruits',
        slug: 'fruits',
        displayOrder: 5
      });
    });
    expect(await screen.findByText('Category updated')).toBeInTheDocument();

    // 6. Deactivate Dairy with confirmation dialog
    const deactivateButtons = screen.getAllByRole('button', { name: 'Deactivate' });
    fireEvent.click(deactivateButtons[1]); // Dairy is second row now (Fruits=5, Dairy=2 in DESC)
    expect(screen.getByText(/Deactivate Category\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm Deactivate/i }));
    await waitFor(() => {
      expect(patchMock).toHaveBeenCalledWith('/categories/c2/deactivate');
    });
    expect(await screen.findByText(/Category "Dairy" deactivated/i)).toBeInTheDocument();
  });

  it('InventoryPage renders data.inventory, adjusts stock and loads history using productId', async () => {
    let stock = 20;
    const getMock = vi.fn(async (url: string) => {
      if (url === '/inventory?limit=50') {
        return {
          data: {
            data: {
              inventory: [
                {
                  productId: 'prod_123',
                  name: 'Organic Apples',
                  sku: 'FRU-APL-01',
                  stock,
                  reservedStock: 2,
                  availableStock: stock - 2,
                  lowStockThreshold: 5,
                  isAvailable: true,
                  isActive: true
                }
              ]
            }
          }
        };
      }
      if (url === '/inventory/prod_123/history?limit=20') {
        return {
          data: {
            data: {
              adjustments: [
                {
                  id: 'adj_1',
                  type: 'RESTOCK',
                  previousStock: 20,
                  quantityDelta: 10,
                  newStock: 30,
                  reason: 'Restock',
                  createdAt: '2026-12-16T00:00:00.000Z'
                }
              ]
            }
          }
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postMock = vi.fn(async (url: string, body?: Record<string, unknown>) => {
      if (url === '/inventory/prod_123/adjust') {
        stock += Number(body?.quantityDelta || 0);
        return { data: { data: { product: { id: 'prod_123', stock } } } };
      }
      throw new Error(`Unexpected POST ${url}`);
    });

    mockUseAuth.mockReturnValue({
      admin: { id: 'a1', email: 'admin@freshbasket.local', name: 'Admin', role: 'super_admin' },
      isInitializing: false,
      api: { get: getMock, post: postMock, patch: vi.fn() },
      login: vi.fn(),
      logout: vi.fn()
    });

    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>
    );

    await screen.findByText('Organic Apples');
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();

    // Reason starts empty
    const reasonInput = screen.getByLabelText('Adjustment Reason') as HTMLInputElement;
    expect(reasonInput.value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText(/Adjustment History: Organic Apples/i)).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith('/inventory/prod_123/history?limit=20');
    expect(screen.getByText(/20 -> 30 \(\+10\)/)).toBeInTheDocument();

    // Enter reason for RESTOCK and verify cleared after success + detailed feedback
    fireEvent.change(reasonInput, { target: { value: 'Restock batch 1' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Delta \(\+10\)/i }));
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/inventory/prod_123/adjust', {
        type: 'RESTOCK',
        quantityDelta: 10,
        reason: 'Restock batch 1'
      });
    });
    expect(
      await screen.findByText('Organic Apples: RESTOCK +10 applied (New stock: 30)')
    ).toBeInTheDocument();
    expect(reasonInput.value).toBe('');
    expect(await screen.findByText('30')).toBeInTheDocument();

    // Test DEDUCTION sends negative quantityDelta and preserves its own reason, then clears
    fireEvent.change(screen.getByLabelText('Adjustment Type'), {
      target: { value: 'DEDUCTION' }
    });
    fireEvent.change(screen.getByLabelText('Quantity Delta'), {
      target: { value: '5' }
    });
    fireEvent.change(reasonInput, { target: { value: 'Order correction' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Delta \(-5\)/i }));
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/inventory/prod_123/adjust', {
        type: 'DEDUCTION',
        quantityDelta: -5,
        reason: 'Order correction'
      });
    });
    expect(
      await screen.findByText('Organic Apples: DEDUCTION -5 applied (New stock: 25)')
    ).toBeInTheDocument();
    expect(reasonInput.value).toBe('');
    expect(await screen.findByText('25')).toBeInTheDocument();

    // Test invalid quantity (0 and non-integer) blocks submission
    const callCountBeforeInvalid = postMock.mock.calls.length;
    fireEvent.change(reasonInput, { target: { value: 'Valid reason' } });
    fireEvent.change(screen.getByLabelText('Quantity Delta'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Delta' }));
    expect(await screen.findByText('Quantity must be a non-zero integer.')).toBeInTheDocument();
    expect(postMock).toHaveBeenCalledTimes(callCountBeforeInvalid);

    fireEvent.change(screen.getByLabelText('Quantity Delta'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Delta' }));
    expect(await screen.findByText('Quantity must be a non-zero integer.')).toBeInTheDocument();
    expect(postMock).toHaveBeenCalledTimes(callCountBeforeInvalid);
  });

  it('InventoryPage ignores fast repeated clicks while an adjustment request is in flight', async () => {
    let resolvePost!: (val: unknown) => void;
    const postPromise = new Promise((resolve) => {
      resolvePost = resolve;
    });
    const postMock = vi.fn(() => postPromise);
    const getMock = vi.fn(async () => ({
      data: {
        data: {
          inventory: [
            {
              productId: 'prod_123',
              name: 'Organic Apples',
              sku: 'FRU-APL-01',
              stock: 22,
              reservedStock: 0,
              availableStock: 22,
              lowStockThreshold: 5,
              isAvailable: true,
              isActive: true
            }
          ]
        }
      }
    }));

    mockUseAuth.mockReturnValue({
      admin: { id: 'a1', email: 'admin@freshbasket.local', name: 'Admin', role: 'super_admin' },
      isInitializing: false,
      api: { get: getMock, post: postMock, patch: vi.fn() },
      login: vi.fn(),
      logout: vi.fn()
    });

    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>
    );

    await screen.findByText('Organic Apples');
    fireEvent.change(screen.getByLabelText('Adjustment Type'), {
      target: { value: 'CORRECTION' }
    });
    fireEvent.change(screen.getByLabelText('Quantity Delta'), {
      target: { value: '1' }
    });
    fireEvent.change(screen.getByLabelText('Adjustment Reason'), {
      target: { value: 'Shelf recount' }
    });

    const btn = screen.getByRole('button', { name: /Apply Delta \(\+1\)/i });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(postMock).toHaveBeenCalledTimes(1);

    resolvePost({ data: { data: { product: { id: 'prod_123', stock: 23 } } } });
    expect(
      await screen.findByText('Organic Apples: CORRECTION +1 applied (New stock: 23)')
    ).toBeInTheDocument();
  });

  it('extractApiErrorMessage formats field-level validation details including missing adjustment type', () => {
    const err = new axios.AxiosError('Bad Request', '400', undefined, undefined, {
      status: 400,
      statusText: 'Bad Request',
      headers: {},
      config: {} as never,
      data: {
        message: 'Validation failed',
        error: {
          code: 'VALIDATION_ERROR',
          details: [{ location: 'body', field: 'type', message: 'Required' }]
        }
      }
    });

    expect(extractApiErrorMessage(err)).toBe('Validation failed: type: Required');
  });

  it('InventoryPage handles empty or missing inventory response safely', async () => {
    const getMock = vi.fn(async () => ({ data: { data: {} } }));

    mockUseAuth.mockReturnValue({
      admin: { id: 'a1', email: 'admin@freshbasket.local', name: 'Admin', role: 'super_admin' },
      isInitializing: false,
      api: { get: getMock, post: vi.fn(), patch: vi.fn() },
      login: vi.fn(),
      logout: vi.fn()
    });

    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('No inventory items found')).toBeInTheDocument();
  });

  it('CategoriesPage supports uploading, previewing, creating, replacing, and safely removing category images', async () => {
    const axiosPostSpy = vi.spyOn(axios, 'post').mockResolvedValue({ data: { secure_url: 'https://cdn.example.com/new.png' } });

    const categoriesState = [
      {
        id: 'cat_1',
        name: 'Fruits',
        slug: 'fruits',
        image: { url: 'https://cdn.example.com/old-fruits.png', publicId: 'freshbasket/categories/old_1' },
        displayOrder: 1,
        isActive: true
      }
    ];

    const getMock = vi.fn(async () => ({ data: { data: { categories: categoriesState } } }));
    const postMock = vi.fn(async (url: string, body?: Record<string, unknown>) => {
      if (url === '/admin/uploads/signature') {
        return {
          data: {
            data: {
              signature: 'sig_1',
              timestamp: 123456,
              cloudName: 'demo',
              apiKey: 'key_1',
              folder: 'freshbasket/categories',
              publicId: 'freshbasket/categories/new_1',
              assetLeafId: 'new_1'
            }
          }
        };
      }
      if (url === '/admin/uploads/verify') {
        return {
          data: {
            data: {
              publicId: 'freshbasket/categories/new_1',
              url: 'https://cdn.example.com/new-cat.png'
            }
          }
        };
      }
      if (url === '/categories') {
        return { data: { data: { category: { id: 'cat_2', ...body } } } };
      }
      return { data: { data: {} } };
    });
    const patchMock = vi.fn(async () => ({ data: { data: { category: categoriesState[0] } } }));
    const deleteMock = vi.fn(async () => ({ data: { data: { deleted: true } } }));

    mockUseAuth.mockReturnValue({
      admin: { id: 'a1', email: 'admin@freshbasket.local', name: 'Admin', role: 'super_admin' },
      isInitializing: false,
      api: { get: getMock, post: postMock, patch: patchMock, delete: deleteMock },
      login: vi.fn(),
      logout: vi.fn()
    });

    const { container } = render(
      <MemoryRouter>
        <CategoriesPage />
      </MemoryRouter>
    );

    await screen.findByText('Fruits');

    // Upload image in Add Category form -> preview appears before saving
    const addFileInput = container.querySelector('form input[type="file"]') as HTMLInputElement;
    const file = new File(['img-bytes'], 'dairy.png', { type: 'image/png' });
    fireEvent.change(addFileInput, { target: { files: [file] } });

    expect(await screen.findByAltText('Uploaded preview')).toHaveAttribute(
      'src',
      'https://cdn.example.com/new-cat.png'
    );

    fireEvent.change(screen.getByPlaceholderText('Category name'), { target: { value: 'Dairy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Category' }));

    await screen.findByText('Category created');
    expect(postMock).toHaveBeenCalledWith(
      '/categories',
      expect.objectContaining({
        name: 'Dairy',
        image: {
          url: 'https://cdn.example.com/new-cat.png',
          publicId: 'freshbasket/categories/new_1'
        }
      })
    );

    // Edit existing category and remove image -> DELETE /admin/uploads runs ONLY after PATCH succeeds
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const removeButtons = within(dialog).getAllByRole('button', { name: 'Remove' });
    fireEvent.click(removeButtons[0]);
    expect(deleteMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
    await screen.findByText('Category updated');

    expect(patchMock).toHaveBeenCalledWith(
      '/categories/cat_1',
      expect.objectContaining({ image: null })
    );
    expect(deleteMock).toHaveBeenCalledWith('/admin/uploads', {
      data: { publicId: 'freshbasket/categories/old_1' }
    });

    axiosPostSpy.mockRestore();
  });
});
