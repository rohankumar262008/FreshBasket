import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import type { InventoryAdjustmentItem, InventoryItem } from '../lib/types';

const ADJUSTMENT_TYPES = ['RESTOCK', 'DEDUCTION', 'CORRECTION', 'DAMAGE', 'RETURN'] as const;
type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export function InventoryPage() {
  const { api } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [history, setHistory] = useState<InventoryAdjustmentItem[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<InventoryItem | null>(null);
  const [adjustmentType, setAdjustmentType] = useState<AdjustmentType>('RESTOCK');
  const [delta, setDelta] = useState('10');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [adjusting, setAdjusting] = useState(false);
  const adjustingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data?: { inventory?: InventoryItem[] } }>('/inventory?limit=50');
      setItems(Array.isArray(res.data?.data?.inventory) ? res.data.data!.inventory! : []);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  async function viewHistory(product: InventoryItem) {
    setSelectedProduct(product);
    try {
      const res = await api.get<{ data?: { adjustments?: InventoryAdjustmentItem[] } }>(
        `/inventory/${product.productId}/history?limit=20`
      );
      setHistory(Array.isArray(res.data?.data?.adjustments) ? res.data.data!.adjustments! : []);
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  function computeEffectiveDelta(rawInput: string, type: AdjustmentType): number | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed === 0) return null;
    if (type === 'DEDUCTION' || type === 'DAMAGE') {
      return -Math.abs(parsed);
    }
    if (type === 'RESTOCK' || type === 'RETURN') {
      return Math.abs(parsed);
    }
    return parsed;
  }

  async function handleAdjust(product: InventoryItem) {
    if (adjustingRef.current || adjusting) return;

    const quantityDelta = computeEffectiveDelta(delta, adjustmentType);
    if (quantityDelta === null) {
      setFeedback('Quantity must be a non-zero integer.');
      return;
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setFeedback('Reason must be at least 3 characters.');
      return;
    }

    adjustingRef.current = true;
    setAdjusting(true);
    setFeedback(null);
    try {
      const res = await api.post<{ data?: { product?: { stock?: number } } }>(
        `/inventory/${product.productId}/adjust`,
        {
          type: adjustmentType,
          quantityDelta,
          reason: trimmedReason
        }
      );
      const resultingStock = res.data?.data?.product?.stock;
      const signed = quantityDelta > 0 ? `+${quantityDelta}` : `${quantityDelta}`;
      const stockSuffix = typeof resultingStock === 'number' ? ` (New stock: ${resultingStock})` : '';
      setFeedback(`${product.name}: ${adjustmentType} ${signed} applied${stockSuffix}`);
      setReason('');
      await loadInventory();
      if (selectedProduct?.productId === product.productId) {
        await viewHistory(selectedProduct);
      }
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    } finally {
      adjustingRef.current = false;
      setAdjusting(false);
    }
  }

  const previewDelta = computeEffectiveDelta(delta, adjustmentType);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Inventory &amp; Stock History</h1>

      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <label
            htmlFor="inventory-adjustment-type"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Adjustment Type
          </label>
          <select
            id="inventory-adjustment-type"
            value={adjustmentType}
            onChange={(e) => setAdjustmentType(e.target.value as AdjustmentType)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {ADJUSTMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="inventory-quantity-delta"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Quantity Delta
          </label>
          <input
            id="inventory-quantity-delta"
            type="number"
            step={1}
            required
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            placeholder="Delta"
          />
        </div>

        <div className="sm:col-span-7">
          <label
            htmlFor="inventory-adjustment-reason"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Adjustment Reason
          </label>
          <input
            id="inventory-adjustment-reason"
            type="text"
            required
            minLength={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            placeholder="Reason (min 3 chars, e.g. Restock / Damaged)"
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
                <tr key={p.productId}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{p.name}</td>
                  <td className="px-4 py-3">{p.stock}</td>
                  <td className="px-4 py-3 text-amber-700">{p.reservedStock}</td>
                  <td className="px-4 py-3 font-semibold text-emerald-700">{p.availableStock}</td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      disabled={adjusting}
                      onClick={() => handleAdjust(p)}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {previewDelta === null
                        ? 'Apply Delta'
                        : `Apply Delta (${previewDelta > 0 ? `+${previewDelta}` : previewDelta})`}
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
