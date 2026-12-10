import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView, StatusBadge } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type { DeliveryPartnerItem, OrderItemSummary } from '../lib/types';

export function OrdersPage() {
  const { api } = useAuth();
  const [orders, setOrders] = useState<OrderItemSummary[]>([]);
  const [partners, setPartners] = useState<DeliveryPartnerItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedPartnerByOrder, setSelectedPartnerByOrder] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}&limit=50` : '?limit=50';
      const [ordRes, partRes] = await Promise.all([
        api.get<{ data: { orders: OrderItemSummary[] } }>(`/admin/orders${qs}`),
        api.get<{ data: { partners: DeliveryPartnerItem[] } }>(
          '/admin/delivery-partners?isActive=true&isVerified=true&isAvailable=true&limit=100'
        )
      ]);
      setOrders(ordRes.data.data.orders);
      setPartners(partRes.data.data.partners);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function updateStatus(orderId: string, status: 'CONFIRMED' | 'PACKED') {
    setFeedback(null);
    try {
      await api.patch(`/admin/orders/${orderId}/status`, { status });
      setFeedback(`Order updated to ${status}`);
      await loadData();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  async function assignPartner(orderId: string) {
    const partnerId = selectedPartnerByOrder[orderId] || partners[0]?.id;
    if (!partnerId) {
      setFeedback('No eligible available delivery partner selected');
      return;
    }
    setFeedback(null);
    try {
      await api.post(`/admin/orders/${orderId}/assign`, { deliveryPartnerId: partnerId });
      setFeedback('Order assigned to delivery partner');
      await loadData();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  async function cancelOrder(orderId: string) {
    setFeedback(null);
    try {
      await api.post(`/admin/orders/${orderId}/cancel`, { reason: 'Cancelled by admin' });
      setFeedback('Order cancelled');
      await loadData();
    } catch (err) {
      setFeedback(extractApiErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Orders &amp; Dispatch</h1>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          {['PLACED', 'CONFIRMED', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].map(
            (s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            )
          )}
        </select>
      </div>

      {feedback && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700">
          {feedback}
        </div>
      )}

      {loading ? (
        <LoadingView label="Loading orders..." />
      ) : error ? (
        <ErrorView message={error} onRetry={loadData} />
      ) : orders.length === 0 ? (
        <EmptyView title="No orders found" />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-slate-900">{order.orderNumber}</span>
                  <span className="ml-3 text-xs text-slate-500">
                    {order.shippingAddressSnapshot?.recipientName} •{' '}
                    {order.shippingAddressSnapshot?.phone}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value={order.status} />
                  <StatusBadge value={order.paymentStatus} />
                  <span className="font-bold text-slate-900 ml-2">
                    {formatPaise(order.pricing.totalAmountPaise)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {order.status === 'PLACED' && (
                  <button
                    type="button"
                    onClick={() => updateStatus(order.id, 'CONFIRMED')}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Confirm Order
                  </button>
                )}
                {order.status === 'CONFIRMED' && (
                  <button
                    type="button"
                    onClick={() => updateStatus(order.id, 'PACKED')}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Mark Packed
                  </button>
                )}
                {(order.status === 'CONFIRMED' || order.status === 'PACKED') && (
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedPartnerByOrder[order.id] ?? (partners[0]?.id || '')}
                      onChange={(e) =>
                        setSelectedPartnerByOrder((prev) => ({
                          ...prev,
                          [order.id]: e.target.value
                        }))
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      {partners.length === 0 ? (
                        <option value="">No available partners</option>
                      ) : (
                        partners.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.activeDeliveriesCount}/{p.maxActiveDeliveries})
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={partners.length === 0}
                      onClick={() => assignPartner(order.id)}
                      className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      Assign Partner
                    </button>
                  </div>
                )}
                {['AWAITING_PAYMENT', 'PLACED', 'CONFIRMED', 'PACKED', 'ASSIGNED'].includes(order.status) && (
                  <button
                    type="button"
                    onClick={() => cancelOrder(order.id)}
                    className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Cancel Order
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
