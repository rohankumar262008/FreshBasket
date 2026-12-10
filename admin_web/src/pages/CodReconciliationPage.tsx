import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type { CodCollectionItem, CodDepositItem, DeliveryPartnerItem } from '../lib/types';

export function CodReconciliationPage() {
  const { api } = useAuth();
  const [partners, setPartners] = useState<DeliveryPartnerItem[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [pendingCollections, setPendingCollections] = useState<CodCollectionItem[]>([]);
  const [deposits, setDeposits] = useState<CodDepositItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadPartners = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { partners: DeliveryPartnerItem[] } }>(
        '/admin/delivery-partners?limit=100'
      );
      const list = res.data.data.partners;
      setPartners(list);
      if (list.length > 0 && !selectedPartnerId) {
        setSelectedPartnerId(list[0].id);
      }
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, selectedPartnerId]);

  const loadCodSummary = useCallback(
    async (partnerId: string) => {
      if (!partnerId) return;
      try {
        const res = await api.get<{
          data: { pendingCollections: CodCollectionItem[]; deposits: CodDepositItem[] };
        }>(`/admin/delivery-partners/${partnerId}/cod-summary`);
        setPendingCollections(res.data.data.pendingCollections);
        setDeposits(res.data.data.deposits);
        setSelectedIds([]);
      } catch (err) {
        setFeedback(extractApiErrorMessage(err));
      }
    },
    [api]
  );

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  useEffect(() => {
    if (selectedPartnerId) {
      loadCodSummary(selectedPartnerId);
    }
  }, [selectedPartnerId, loadCodSummary]);

  const selectedSumPaise = useMemo(
    () =>
      pendingCollections
        .filter((c) => selectedIds.includes(c.id))
        .reduce((sum, item) => sum + item.amountPaise, 0),
    [pendingCollections, selectedIds]
  );

  function toggleCollection(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleConfirmDeposit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || selectedIds.length === 0 || selectedSumPaise <= 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `cod-${Date.now()}-${Math.random()}`;
      await api.post(`/admin/delivery-partners/${selectedPartnerId}/cod-deposits`, {
        amountPaise: selectedSumPaise,
        collectionIds: selectedIds,
        referenceNumber: referenceNumber.trim(),
        idempotencyKey,
        note: note.trim() || undefined
      });
      setReferenceNumber('');
      setNote('');
      setFeedback(`Confirmed COD deposit of ${formatPaise(selectedSumPaise)}`);
      await Promise.all([loadCodSummary(selectedPartnerId), loadPartners()]);
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <LoadingView label="Loading COD reconciliation..." />;
  if (error) return <ErrorView message={error} onRetry={loadPartners} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">COD Cash Deposit Reconciliation</h1>
        <select
          value={selectedPartnerId}
          onChange={(e) => setSelectedPartnerId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (Pending: {formatPaise(p.codPendingDepositPaise)})
            </option>
          ))}
        </select>
      </div>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {pendingCollections.length === 0 ? (
        <EmptyView title="No pending COD cash collections for this partner" />
      ) : (
        <form onSubmit={handleConfirmDeposit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Select</th>
                  <th className="py-2 pr-4">Order</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingCollections.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => toggleCollection(c.id)}
                        aria-label={`Select COD collection ${c.orderNumber}`}
                      />
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-slate-800">{c.orderNumber}</td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge value={c.status} />
                    </td>
                    <td className="py-2.5 text-right font-semibold">{formatPaise(c.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
              <span className="text-slate-500">Exact Selected Total: </span>
              <span className="font-bold text-slate-900">{formatPaise(selectedSumPaise)}</span>
            </div>
            <input
              type="text"
              required
              placeholder="Deposit Reference (e.g. DEP-1001)"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={submitting || selectedIds.length === 0 || !referenceNumber.trim()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Confirming...' : 'Confirm COD Deposit'}
            </button>
          </div>
        </form>
      )}

      {deposits.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Deposit History</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {deposits.map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2">
                <span className="font-semibold text-slate-800">{d.referenceNumber}</span>
                <span className="font-bold text-emerald-700">{formatPaise(d.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
