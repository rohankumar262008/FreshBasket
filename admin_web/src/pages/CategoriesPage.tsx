import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ImageIcon } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ImageUploader, type UploadedImageAsset } from '../components/ImageUploader';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import type { CategoryItem } from '../lib/types';

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';
type SortDirection = 'ASC' | 'DESC';

export function CategoriesPage() {
  const { api } = useAuth();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortDirection, setSortDirection] = useState<SortDirection>('ASC');

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [displayOrder, setDisplayOrder] = useState('1');
  const [uploadedImage, setUploadedImage] = useState<UploadedImageAsset | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editDisplayOrder, setEditDisplayOrder] = useState('0');
  const [editImage, setEditImage] = useState<UploadedImageAsset | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [deactivatingCategory, setDeactivatingCategory] = useState<CategoryItem | null>(null);
  const [busyCategoryId, setBusyCategoryId] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { categories: CategoryItem[] } }>(
        '/categories?includeInactive=true'
      );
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

  const counts = useMemo(() => {
    const active = categories.filter((c) => c.isActive).length;
    return {
      all: categories.length,
      active,
      inactive: categories.length - active
    };
  }, [categories]);

  const visibleCategories = useMemo(() => {
    const filtered = categories.filter((cat) => {
      if (statusFilter === 'ACTIVE') return cat.isActive;
      if (statusFilter === 'INACTIVE') return !cat.isActive;
      return true;
    });

    return [...filtered].sort((a, b) => {
      const orderDiff =
        sortDirection === 'ASC' ? a.displayOrder - b.displayOrder : b.displayOrder - a.displayOrder;
      if (orderDiff !== 0) return orderDiff;
      return a.name.localeCompare(b.name);
    });
  }, [categories, statusFilter, sortDirection]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setActionMsg(null);
    try {
      const parsedOrder = displayOrder.trim() === '' ? 1 : Math.trunc(Number(displayOrder));
      if (!Number.isInteger(parsedOrder) || parsedOrder < 0 || parsedOrder > 10000) {
        setActionMsg('Display order must be an integer between 0 and 10000.');
        return;
      }
      await api.post('/categories', {
        name: name.trim(),
        slug: slug.trim() || undefined,
        displayOrder: parsedOrder,
        ...(uploadedImage
          ? { image: { url: uploadedImage.url, publicId: uploadedImage.publicId } }
          : {})
      });
      setName('');
      setSlug('');
      setDisplayOrder('1');
      setUploadedImage(null);
      setActionMsg('Category created');
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function openEditModal(cat: CategoryItem) {
    setEditingCategory(cat);
    setEditName(cat.name);
    setEditSlug(cat.slug);
    setEditDisplayOrder(String(cat.displayOrder));
    setEditImage(
      cat.image?.url ? { url: cat.image.url, publicId: cat.image.publicId || '' } : null
    );
    setActionMsg(null);
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCategory) return;

    const trimmedName = editName.trim();
    const trimmedSlug = editSlug.trim().toLowerCase();
    const parsedOrder = Math.trunc(Number(editDisplayOrder));

    if (trimmedName.length < 2) {
      setActionMsg('Category name must be at least 2 characters.');
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmedSlug)) {
      setActionMsg('Slug must be lowercase alphanumeric with hyphens.');
      return;
    }
    if (!Number.isInteger(parsedOrder) || parsedOrder < 0 || parsedOrder > 10000) {
      setActionMsg('Display order must be an integer between 0 and 10000.');
      return;
    }

    setEditSaving(true);
    setActionMsg(null);
    const oldImageUrl = editingCategory.image?.url?.trim() || '';
    const oldPublicId = editingCategory.image?.publicId?.trim() || '';
    const nextImageUrl = editImage?.url?.trim() || '';
    const nextPublicId = editImage?.publicId?.trim() || '';
    const imageChanged = oldImageUrl !== nextImageUrl || oldPublicId !== nextPublicId;

    try {
      await api.patch(`/categories/${editingCategory.id}`, {
        name: trimmedName,
        slug: trimmedSlug,
        displayOrder: parsedOrder,
        ...(imageChanged
          ? {
              image: nextImageUrl
                ? { url: nextImageUrl, publicId: nextPublicId }
                : null
            }
          : {})
      });
      if (oldPublicId && oldPublicId !== nextPublicId) {
        await api.delete('/admin/uploads', { data: { publicId: oldPublicId } }).catch(() => {});
      }
      setEditingCategory(null);
      setActionMsg('Category updated');
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    } finally {
      setEditSaving(false);
    }
  }

  async function handleReactivate(cat: CategoryItem) {
    setBusyCategoryId(cat.id);
    setActionMsg(null);
    try {
      await api.patch(`/categories/${cat.id}`, { isActive: true });
      setActionMsg(`Category "${cat.name}" reactivated`);
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    } finally {
      setBusyCategoryId(null);
    }
  }

  async function confirmDeactivate() {
    if (!deactivatingCategory) return;
    const target = deactivatingCategory;
    setBusyCategoryId(target.id);
    setActionMsg(null);
    try {
      await api.patch(`/categories/${target.id}/deactivate`);
      setDeactivatingCategory(null);
      setActionMsg(`Category "${target.name}" deactivated`);
      await loadCategories();
    } catch (err) {
      setActionMsg(extractApiErrorMessage(err));
    } finally {
      setBusyCategoryId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Categories</h1>
        <button
          type="button"
          onClick={() => setSortDirection((prev) => (prev === 'ASC' ? 'DESC' : 'ASC'))}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          Order: {sortDirection === 'ASC' ? 'Low to High' : 'High to Low'}
        </button>
      </div>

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
          max={10000}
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
        <div className="sm:col-span-4">
          <p className="mb-1.5 text-xs font-semibold text-slate-600">Category Image (optional)</p>
          <ImageUploader
            folder="categories"
            value={uploadedImage}
            onChange={setUploadedImage}
            deferDelete
          />
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: 'ALL', label: 'All', count: counts.all },
            { key: 'ACTIVE', label: 'Active', count: counts.active },
            { key: 'INACTIVE', label: 'Inactive', count: counts.inactive }
          ] as const
        ).map((tab) => {
          const selected = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                selected
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      {actionMsg && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {actionMsg}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading categories..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadCategories} />
      ) : visibleCategories.length === 0 ? (
        <EmptyView title="No categories found" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Slug</th>
                <th className="px-4 py-3">Display Order</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleCategories.map((cat) => {
                const isBusy = busyCategoryId === cat.id;
                return (
                  <tr key={cat.id}>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      <div className="flex items-center gap-3">
                        {cat.image?.url ? (
                          <img
                            src={cat.image.url}
                            alt={cat.name}
                            className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400">
                            <ImageIcon className="h-4 w-4" />
                          </div>
                        )}
                        <span>{cat.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{cat.slug}</td>
                    <td className="px-4 py-3 text-slate-600">{cat.displayOrder}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={cat.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(cat)}
                          className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Edit
                        </button>
                        {cat.isActive ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeactivatingCategory(cat)}
                            className="rounded-lg border border-red-200 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReactivate(cat)}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {isBusy ? 'Reactivating...' : 'Reactivate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editingCategory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-category-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <form
            onSubmit={handleEditSave}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="edit-category-title" className="text-lg font-bold text-slate-900">
              Edit Category
            </h2>
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Name
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Slug
                <input
                  type="text"
                  required
                  value={editSlug}
                  onChange={(e) => setEditSlug(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Display Order
                <input
                  type="number"
                  min={0}
                  max={10000}
                  required
                  value={editDisplayOrder}
                  onChange={(e) => setEditDisplayOrder(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">Category Image</p>
                <ImageUploader
                  folder="categories"
                  value={editImage}
                  onChange={setEditImage}
                  deferDelete
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditingCategory(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deactivatingCategory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-category-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="deactivate-category-title" className="text-lg font-bold text-slate-900">
              Deactivate Category?
            </h2>
            <p className="text-sm text-slate-600">
              Are you sure you want to deactivate{' '}
              <span className="font-semibold text-slate-900">{deactivatingCategory.name}</span> (
              <code>{deactivatingCategory.slug}</code>)? Existing products keep their category
              reference, and you can reactivate it later.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyCategoryId === deactivatingCategory.id}
                onClick={() => setDeactivatingCategory(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyCategoryId === deactivatingCategory.id}
                onClick={confirmDeactivate}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {busyCategoryId === deactivatingCategory.id
                  ? 'Deactivating...'
                  : 'Confirm Deactivate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
