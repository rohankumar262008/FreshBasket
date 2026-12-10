import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type { DeliveryPartnerItem } from '../lib/types';

export function DeliveryPartnersPage() {
  const { api } = useAuth();
  const [partners, setPartners] = useState<DeliveryPartnerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [vehicleType, setVehicleType] = useState('BIKE');
  const [creating, setCreating] = useState(false);

  const loadPartners = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { partners: DeliveryPartnerItem[] } }>(
        '/admin/delivery-partners?limit=100'
      );
      setPartners(res.data.data.partners);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    try {
      await api.post('/admin/delivery-partners', {
        name: name.trim(),
        phone: phone.trim(),
        password,
        vehicleType
      });
      setName('');
      setPhone('');
      setPassword('');
      setFeedback('Delivery partner created');
      await loadPartners();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function patchPartner(id: string, body: Record<string, unknown>) {
    setFeedback(null);
    try {
      await api.patch(`/admin/delivery-partners/${id}`, body);
      setFeedback('Delivery partner updated');
      await loadPartners();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Delivery Partners</h1>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-5"
      >
        <input
          type="text"
          required
          placeholder="Partner Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="text"
          required
          placeholder="Phone (+91...)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="password"
          required
          minLength={8}
          placeholder="Initial Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          value={vehicleType}
          onChange={(e) => setVehicleType(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        >
          {['BIKE', 'SCOOTER', 'CYCLE', 'VAN'].map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={creating}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {creating ? 'Creating...' : 'Add Partner'}
        </button>
      </form>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading delivery partners..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadPartners} />
      ) : partners.length === 0 ? (
        <EmptyView title="No delivery partners registered" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Capacity</th>
                <th className="px-4 py-3">Availability</th>
                <th className="px-4 py-3">Pending COD</th>
                <th className="px-4 py-3">Pending Payout</th>
                <th className="px-4 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {partners.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">
                      {p.phone} • {p.vehicleType}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {p.activeDeliveriesCount} / {p.maxActiveDeliveries}
                  </td>
                  <td className="px-4 py-3 space-x-1">
                    <StatusBadge value={p.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    <StatusBadge value={p.isVerified ? 'VERIFIED' : 'UNVERIFIED'} />
                    <StatusBadge value={p.isAvailable ? 'ONLINE' : 'OFFLINE'} />
                  </td>
                  <td className="px-4 py-3 font-semibold text-amber-700">
                    {formatPaise(p.codPendingDepositPaise)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-emerald-700">
                    {formatPaise(p.pendingPayoutPaise)}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => patchPartner(p.id, { isVerified: !p.isVerified })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      {p.isVerified ? 'Unverify' : 'Verify'}
                    </button>
                    <button
                      type="button"
                      onClick={() => patchPartner(p.id, { isActive: !p.isActive })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      {p.isActive ? 'Deactivate' : 'Activate'}
                    </button>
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
