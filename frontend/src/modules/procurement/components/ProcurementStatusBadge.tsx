const STYLES: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  OPEN: 'bg-slate-100 text-slate-700 border-slate-200',
  SUBMITTED: 'bg-amber-50 text-amber-800 border-amber-200',
  QC_PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING_QC: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-blue-50 text-blue-800 border-blue-200',
  PARTIALLY_RECEIVED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  PARTIALLY_ACCEPTED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  FULLY_RECEIVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CLOSED: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  CANCELLED: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  REVERSED: 'bg-red-50 text-red-700 border-red-200',
};

export function ProcurementStatusBadge({ status }: { status: string }) {
  const cls = STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}
