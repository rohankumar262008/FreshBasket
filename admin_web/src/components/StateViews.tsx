export function LoadingView({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-12 text-slate-500">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent mr-3" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-800">
      <p className="text-sm font-semibold">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyView({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const upper = value.toUpperCase();
  let cls = 'bg-slate-100 text-slate-700';
  if (['DELIVERED', 'PAID', 'CAPTURED', 'COLLECTED', 'ACTIVE', 'DEPOSITED_TO_HUB'].includes(upper)) {
    cls = 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  } else if (['CANCELLED', 'FAILED', 'EXPIRED', 'INACTIVE'].includes(upper)) {
    cls = 'bg-red-50 text-red-700 border border-red-200';
  } else if (['PENDING', 'PLACED', 'CONFIRMED', 'PACKED', 'PENDING_PAYOUT', 'COLLECTED_BY_PARTNER'].includes(upper)) {
    cls = 'bg-amber-50 text-amber-800 border border-amber-200';
  } else if (['ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(upper)) {
    cls = 'bg-sky-50 text-sky-700 border border-sky-200';
  }
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      {value.replace(/_/g, ' ')}
    </span>
  );
}
