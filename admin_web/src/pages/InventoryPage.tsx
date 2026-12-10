import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import type { InventoryAdjustmentItem, ProductItem } from '../lib/types';

export function InventoryPage() {
  const { api } = useAuth();
  const [items, setItems] = useState<ProductItem[]>([]);
  const [history, setHistory] = useState<InventoryAdjustmentItem[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(null);
  const [delta, setDelta] = useState('10');
  const [reason, setReason] = useState('Restock');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { products: ProductItem[] } }>('/inventory?limit=50');
      setItems(res.data.data.products);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  async function viewHistory(product: ProductItem) {
    setSelectedProduct(product);
    try {
      const res = await api.get<{ data: { adjustments: InventoryAdjustmentItem[] } }>(
        `/inventory/${product.id}/history?limit=20`
      );
      setHistory(res.data.data.adjustments);
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  async function handleAdjust(productId: string) {
    setFeedback(null);
    try {
      await api.post(`/inventory/${productId}/adjust`, {
        quantityDelta: Number(delta),
        reason: reason.trim() || 'Manual adjustment'
      });
      setFeedback('Inventory adjusted');
      await loadInventory();
      if (selectedProduct?.id === productId) {
        await viewHistory(selectedProduct);
      }
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Inventory &amp; Stock History</h1>
        <div className="flex gap-2">
          <input
            type="number"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            placeholder="Delta"
          />
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            placeholder="Adjustment reason"
          />
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading inventory..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadInventory} />
      ) : items.length === 0 ? (
        <EmptyView title="No inventory items found" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3">Reserved</th>
                <th className="px-4 py-3">Available</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{p.name}</td>
                  <td className="px-4 py-3">{p.stock}</td>
                  <td className="px-4 py-3 text-amber-700">{p.reservedStock}</td>
                  <td className="px-4 py-3 font-semibold text-emerald-700">{p.availableStock}</td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => handleAdjust(p.id)}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Apply Delta ({Number(delta) >= 0 ? `+${delta}` : delta})
                    </button>
                    <button
                      type="button"
                      onClick={() => viewHistory(p)}
                      className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedProduct && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">
            Adjustment History: {selectedProduct.name}
          </h2>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500">No stock adjustments recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-semibold text-slate-800">{h.type}</span> —{' '}
                    <span className="text-slate-600">{h.reason}</span>
                  </div>
                  <div className="font-mono text-xs text-slate-700">
                    {h.previousStock} -&gt; {h.newStock} ({h.quantityDelta >= 0 ? '+' : ''}
                    {h.quantityDelta})
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
