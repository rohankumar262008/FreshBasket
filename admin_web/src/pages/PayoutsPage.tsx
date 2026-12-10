import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type {
  DeliveryPartnerItem,
  DeliveryPayoutItem,
  DeliverySettlementItem
} from '../lib/types';

export function PayoutsPage() {
  const { api } = useAuth();
  const [partners, setPartners] = useState<DeliveryPartnerItem[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [pendingSettlements, setPendingSettlements] = useState<DeliverySettlementItem[]>([]);
  const [payouts, setPayouts] = useState<DeliveryPayoutItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [payoutRef, setPayoutRef] = useState('');
  const [method, setMethod] = useState<'BANK_TRANSFER' | 'UPI' | 'CASH'>('BANK_TRANSFER');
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

  const loadPayouts = useCallback(
    async (partnerId: string) => {
      if (!partnerId) return;
      try {
        const res = await api.get<{
          data: { pendingSettlements: DeliverySettlementItem[]; payouts: DeliveryPayoutItem[] };
        }>(`/admin/delivery-partners/${partnerId}/payouts`);
        setPendingSettlements(res.data.data.pendingSettlements);
        setPayouts(res.data.data.payouts);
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
      loadPayouts(selectedPartnerId);
    }
  }, [selectedPartnerId, loadPayouts]);

  const selectedSumPaise = useMemo(
    () =>
      pendingSettlements
        .filter((s) => selectedIds.includes(s.id))
        .reduce((sum, item) => sum + item.payoutAmountPaise, 0),
    [pendingSettlements, selectedIds]
  );

  function toggleSettlement(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleProcessPayout(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || selectedIds.length === 0 || selectedSumPaise <= 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random()}`;
      await api.post(`/admin/delivery-partners/${selectedPartnerId}/payouts`, {
        amountPaise: selectedSumPaise,
        settlementIds: selectedIds,
        payoutRef: payoutRef.trim(),
        method,
        idempotencyKey
      });
      setPayoutRef('');
      setFeedback(`Processed payout of ${formatPaise(selectedSumPaise)}`);
      await Promise.all([loadPayouts(selectedPartnerId), loadPartners()]);
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <LoadingView label="Loading partner payouts..." />;
  if (error) return <ErrorView message={error} onRetry={loadPartners} />;

  const currentPartner = partners.find((p) => p.id === selectedPartnerId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Delivery Earnings &amp; Payouts</h1>
        <select
          value={selectedPartnerId}
          onChange={(e) => setSelectedPartnerId(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (Pending: {formatPaise(p.pendingPayoutPaise)})
            </option>
          ))}
        </select>
      </div>

      {currentPartner && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total Earned</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {formatPaise(currentPartner.earningsTotalPaise)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Pending Payout</p>
            <p className="mt-1 text-xl font-bold text-amber-700">
              {formatPaise(currentPartner.pendingPayoutPaise)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Already Paid</p>
            <p className="mt-1 text-xl font-bold text-emerald-700">
              {formatPaise(currentPartner.paidOutTotalPaise)}
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {pendingSettlements.length === 0 ? (
        <EmptyView title="No pending delivery settlements for this partner" />
      ) : (
        <form onSubmit={handleProcessPayout} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Select</th>
                  <th className="py-2 pr-4">Settlement Ref</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingSettlements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(s.id)}
                        onChange={() => toggleSettlement(s.id)}
                        aria-label={`Select settlement ${s.settlementRef}`}
                      />
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-slate-800">{s.settlementRef}</td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge value={s.payoutStatus} />
                    </td>
                    <td className="py-2.5 text-right font-semibold">
                      {formatPaise(s.payoutAmountPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
              <span className="text-slate-500">Exact Payout Total: </span>
              <span className="font-bold text-slate-900">{formatPaise(selectedSumPaise)}</span>
            </div>
            <input
              type="text"
              required
              placeholder="Payout Ref (e.g. PAY-1001)"
              value={payoutRef}
              onChange={(e) => setPayoutRef(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'BANK_TRANSFER' | 'UPI' | 'CASH')}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BANK_TRANSFER">BANK TRANSFER</option>
              <option value="UPI">UPI</option>
              <option value="CASH">CASH</option>
            </select>
            <button
              type="submit"
              disabled={submitting || selectedIds.length === 0 || !payoutRef.trim()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Processing...' : 'Process Payout'}
            </button>
          </div>
        </form>
      )}

      {payouts.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">Payout History</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {payouts.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span>
                  <span className="font-semibold text-slate-800">{p.payoutRef}</span> ({p.method})
                </span>
                <span className="font-bold text-emerald-700">{formatPaise(p.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
