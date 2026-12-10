import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import type { CategoryItem } from '../lib/types';

export function CategoriesPage() {
  const { api } = useAuth();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [displayOrder, setDisplayOrder] = useState('1');
  const [saving, setSaving] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { categories: CategoryItem[] } }>('/categories?limit=100');
      setCategories(res.data.data.categories);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setActionMsg(null);
    try {
      await api.post('/categories', {
        name: name.trim(),
        slug: slug.trim() || undefined,
        displayOrder: Number(displayOrder) || 1
      });
      setName('');
      setSlug('');
      setActionMsg('Category created');
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(id: string) {
    setActionMsg(null);
    try {
      await api.patch(`/categories/${id}/deactivate`);
      setActionMsg('Category deactivated');
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Categories</h1>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
      >
        <input
          type="text"
          required
          placeholder="Category name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="text"
          placeholder="Slug (optional)"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="number"
          min={0}
          placeholder="Order"
          value={displayOrder}
          onChange={(e) => setDisplayOrder(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {saving ? 'Adding...' : 'Add Category'}
        </button>
      </form>

      {actionMsg && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {actionMsg}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading categories..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadCategories} />
      ) : categories.length === 0 ? (
        <EmptyView title="No categories found" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Slug</th>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categories.map((cat) => (
                <tr key={cat.id}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{cat.name}</td>
                  <td className="px-4 py-3 text-slate-600">{cat.slug}</td>
                  <td className="px-4 py-3 text-slate-600">{cat.displayOrder}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={cat.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {cat.isActive && (
                      <button
                        type="button"
                        onClick={() => handleDeactivate(cat.id)}
                        className="rounded-lg border border-red-200 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        Deactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
