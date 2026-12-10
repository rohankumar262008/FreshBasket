import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { EmptyView, ErrorView, LoadingView } from '../components/StateViews';
import { extractApiErrorMessage } from '../lib/apiClient';
import type { AuditLogItem } from '../lib/types';

export function ProfilePage() {
  const { admin, api, logout } = useAuth();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { logs: AuditLogItem[] } }>('/admin/audit-logs?limit=25');
      setLogs(res.data.data.logs);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">Admin Profile &amp; Audit Logs</h1>
        <button
          type="button"
          onClick={logout}
          className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
        >
          Sign Out
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-xs font-medium uppercase text-slate-500">Signed In Administrator</p>
        <p className="mt-1 text-lg font-bold text-slate-900">{admin?.name}</p>
        <p className="text-sm text-slate-600">{admin?.email}</p>
        <p className="mt-2 inline-block rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700">
          {admin?.role}
        </p>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Read-Only Security Audit Trail</h2>
        {loading ? (
          <LoadingView label="Loading audit logs..." />
        ) : error ? (
          <ErrorView message={error} onRetry={loadAuditLogs} />
        ) : logs.length === 0 ? (
          <EmptyView title="No audit logs recorded yet" />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="min-w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Resource</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{log.action}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {log.resourceType} ({log.resourceId})
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {log.actorRole} {log.actorId ? `(${log.actorId.slice(-6)})` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
