import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ErrorView, LoadingView } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import { formatPaise } from '../lib/money';
import type { DashboardSummary } from '../lib/types';

export function DashboardPage() {
  const { api } = useAuth();
  const [days, setDays] = useState<7 | 14 | 30>(7);
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: DashboardSummary }>(`/admin/dashboard?days=${days}`);
      setData(res.data.data);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, days]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) return <LoadingView label="Loading dashboard metrics..." />;
  if (error || !data) return <ErrorView message={error ?? 'Failed to load dashboard'} onRetry={loadDashboard} />;

  const { kpis, dailySales } = data;
  const maxDailyGross = Math.max(1, ...dailySales.map((d) => d.grossSalesPaise));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard Overview</h1>
          <p className="text-sm text-slate-500">
            Revenue from captured &amp; collected payments minus refunds ({data.reportingTimezone}).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {([7, 14, 30] as const).map((windowVal) => (
            <button
              key={windowVal}
              type="button"
              onClick={() => setDays(windowVal)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                days === windowVal
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {windowVal}D
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Net Revenue" value={formatPaise(kpis.netRevenuePaise)} accent="emerald" />
        <KpiCard label="Gross Sales" value={formatPaise(kpis.grossSalesPaise)} />
        <KpiCard label="Refunds Processed" value={formatPaise(kpis.refundsTotalPaise)} accent="amber" />
        <KpiCard label="Total Orders" value={`${kpis.totalOrders}`} />
        <KpiCard label="Pending / Packing" value={`${kpis.pendingOrders}`} />
        <KpiCard label="Active Deliveries" value={`${kpis.activeDeliveries}`} />
        <KpiCard label="Total Customers" value={`${kpis.totalCustomers}`} />
        <KpiCard
          label="Active Products / Low Stock"
          value={`${kpis.totalActiveProducts} / ${kpis.lowStockProductsCount}`}
          accent={kpis.lowStockProductsCount > 0 ? 'amber' : undefined}
        />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Daily Sales ({data.windowDays} Days)</h2>
          {kpis.reconciliationAlertsCount > 0 && (
            <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 border border-red-200">
              {kpis.reconciliationAlertsCount} Reconciliation Alerts
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-4">Date (IST)</th>
                <th className="py-2 pr-4">Payments</th>
                <th className="py-2 pr-4">Gross Sales</th>
                <th className="py-2 pr-4">Refunds</th>
                <th className="py-2 pr-4">Net Revenue</th>
                <th className="py-2 w-40">Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dailySales.map((day) => {
                const widthPct = Math.round((day.grossSalesPaise / maxDailyGross) * 100);
                return (
                  <tr key={day.date}>
                    <td className="py-2.5 pr-4 font-medium text-slate-800">{day.date}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{day.paymentCount}</td>
                    <td className="py-2.5 pr-4 text-slate-800">{formatPaise(day.grossSalesPaise)}</td>
                    <td className="py-2.5 pr-4 text-amber-700">{formatPaise(day.refundsTotalPaise)}</td>
                    <td className="py-2.5 pr-4 font-semibold text-emerald-700">
                      {formatPaise(day.netRevenuePaise)}
                    </td>
                    <td className="py-2.5">
                      <div className="h-2 w-full rounded-full bg-slate-100">
                        <div
                          className="h-2 rounded-full bg-emerald-500"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  accent
}: {
  label: string;
  value: string;
  accent?: 'emerald' | 'amber';
}) {
  const valueCls =
    accent === 'emerald'
      ? 'text-emerald-700'
      : accent === 'amber'
        ? 'text-amber-700'
        : 'text-slate-900';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${valueCls}`}>{value}</p>
    </div>
  );
}
