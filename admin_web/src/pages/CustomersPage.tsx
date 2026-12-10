import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type { CustomerSummary, OrderItemSummary } from '../lib/types';

export function CustomersPage() {
  const { api } = useAuth();
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [customerOrders, setCustomerOrders] = useState<OrderItemSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}&limit=50` : '?limit=50';
      const res = await api.get<{ data: { customers: CustomerSummary[] } }>(`/admin/customers${qs}`);
      setCustomers(res.data.data.customers);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, search]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  async function viewCustomerOrders(customer: CustomerSummary) {
    setSelectedCustomer(customer);
    try {
      const res = await api.get<{ data: { orders: OrderItemSummary[] } }>(
        `/admin/customers/${customer.id}?limit=20`
      );
      setCustomerOrders(res.data.data.orders);
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  async function toggleStatus(customer: CustomerSummary) {
    const nextActive = !customer.isActive;
    try {
      await api.patch(`/admin/customers/${customer.id}/status`, {
        isActive: nextActive,
        reason: nextActive ? 'Reactivated by admin' : 'Deactivated by admin'
      });
      setFeedback(
        nextActive
          ? `${customer.name || customer.phone} activated`
          : `${customer.name || customer.phone} deactivated and active sessions revoked`
      );
      await loadCustomers();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Customers</h1>
        <input
          type="search"
          placeholder="Search name, phone, or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        />
      </div>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading customers..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadCustomers} />
      ) : customers.length === 0 ? (
        <EmptyView title="No customers found" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Orders</th>
                <th className="px-4 py-3">Total Spent</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{c.name || 'Unnamed'}</p>
                    <p className="text-xs text-slate-500">
                      {c.phone} {c.email ? `• ${c.email}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">{c.orderCount}</td>
                  <td className="px-4 py-3 font-semibold">{formatPaise(c.totalSpentPaise)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => viewCustomerOrders(c)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      Orders
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(c)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold border ${
                        c.isActive
                          ? 'border-red-200 text-red-700 hover:bg-red-50'
                          : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      {c.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedCustomer && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900 mb-3">
            Order History: {selectedCustomer.name || selectedCustomer.phone}
          </h2>
          {customerOrders.length === 0 ? (
            <p className="text-sm text-slate-500">No orders placed by this customer yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {customerOrders.map((o) => (
                <li key={o.id} className="flex items-center justify-between py-2">
                  <span className="font-semibold text-slate-800">{o.orderNumber}</span>
                  <div className="flex items-center gap-3">
                    <StatusBadge value={o.status} />
                    <span className="font-semibold">{formatPaise(o.pricing.totalAmountPaise)}</span>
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
