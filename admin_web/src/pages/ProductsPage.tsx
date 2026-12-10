import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { ImageUploader, type UploadedImageAsset } from '../components/ImageUploader';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise, paiseToRupeesInput, rupeesToPaise } from '../lib/money';
import type { CategoryItem, ProductItem } from '../lib/types';

export function ProductsPage() {
  const { api } = useAuth();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unitType, setUnitType] = useState('kg');
  const [unitValue, setUnitValue] = useState('1');
  const [priceInr, setPriceInr] = useState('');
  const [mrpInr, setMrpInr] = useState('');
  const [stock, setStock] = useState('20');
  const [uploadedImage, setUploadedImage] = useState<UploadedImageAsset | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);

      const [prodRes, catRes] = await Promise.all([
        api.get<{ data: { products: ProductItem[] } }>(`/products?${params.toString()}`),
        api.get<{ data: { categories: CategoryItem[] } }>('/categories?limit=100')
      ]);
      setProducts(prodRes.data.data.products);
      setCategories(catRes.data.data.categories);
      if (!categoryId && catRes.data.data.categories.length > 0) {
        setCategoryId(catRes.data.data.categories[0].id);
      }
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, search, categoryFilter, categoryId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function startEdit(p: ProductItem) {
    setEditingId(p.id);
    setName(p.name);
    setSku(p.sku);
    setCategoryId(p.categoryId);
    setUnitType(p.unitType);
    setUnitValue(String(p.unitValue));
    setPriceInr(paiseToRupeesInput(p.sellingPricePaise));
    setMrpInr(paiseToRupeesInput(p.mrpPaise));
    setStock(String(p.stock));
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setSku('');
    setPriceInr('');
    setMrpInr('');
    setStock('20');
    setUploadedImage(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const sellingPricePaise = rupeesToPaise(priceInr);
      const mrpPaise = mrpInr.trim() ? rupeesToPaise(mrpInr) : sellingPricePaise;
      if (editingId) {
        await api.patch(`/products/${editingId}`, {
          name: name.trim(),
          categoryId,
          unitType,
          unitValue: Number(unitValue) || 1,
          sellingPricePaise,
          mrpPaise,
          ...(uploadedImage ? { images: [{ url: uploadedImage.url, alt: name.trim() }] } : {})
        });
        setFeedback('Product updated');
      } else {
        await api.post('/products', {
          name: name.trim(),
          sku: sku.trim(),
          categoryId,
          unitType,
          unitValue: Number(unitValue) || 1,
          sellingPricePaise,
          mrpPaise,
          stock: Number(stock) || 0,
          ...(uploadedImage ? { images: [{ url: uploadedImage.url, alt: name.trim() }] } : {})
        });
        setFeedback('Product created');
      }
      resetForm();
      await loadData();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(id: string) {
    try {
      await api.patch(`/products/${id}/deactivate`);
      setFeedback('Product deactivated');
      await loadData();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Products</h1>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            placeholder="Search name or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
      >
        <input
          type="text"
          required
          placeholder="Product name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="text"
          required={!editingId}
          disabled={Boolean(editingId)}
          placeholder="SKU (e.g. VEG-TOM-01)"
          value={sku}
          onChange={(e) => setSku(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
        />
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={unitValue}
            onChange={(e) => setUnitValue(e.target.value)}
            className="w-20 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={unitType}
            onChange={(e) => setUnitType(e.target.value)}
            className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            {['piece', 'kg', 'gram', 'litre', 'ml', 'pack'].map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
        <input
          type="number"
          step="0.01"
          min="0"
          required
          placeholder="Selling Price (INR)"
          value={priceInr}
          onChange={(e) => setPriceInr(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.01"
          min="0"
          placeholder="MRP (INR)"
          value={mrpInr}
          onChange={(e) => setMrpInr(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        {!editingId && (
          <input
            type="number"
            min="0"
            placeholder="Initial Stock"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        )}
        <ImageUploader folder="products" value={uploadedImage} onChange={setUploadedImage} />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? 'Saving...' : editingId ? 'Update' : 'Create Product'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading products..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadData} />
      ) : products.length === 0 ? (
        <EmptyView title="No products match your filter" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Price / MRP</th>
                <th className="px-4 py-3">Available</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{p.name}</p>
                    <p className="text-xs text-slate-500">
                      {p.unitValue} {p.unitType}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.sku}</td>
                  <td className="px-4 py-3">
                    <span className="font-semibold text-slate-900">
                      {formatPaise(p.sellingPricePaise)}
                    </span>{' '}
                    <span className="text-xs text-slate-400 line-through">
                      {formatPaise(p.mrpPaise)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{p.availableStock}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={p.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    {p.isActive && (
                      <button
                        type="button"
                        onClick={() => handleDeactivate(p.id)}
                        className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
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
