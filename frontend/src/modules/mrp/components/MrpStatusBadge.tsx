import { cn } from '@/utils/cn';

const STATUS_STYLES: Record<string, string> = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  COMPLETED_WITH_WARNINGS: 'bg-amber-50 text-amber-800 border-amber-200',
  SUPERSEDED: 'bg-slate-100 text-slate-600 border-slate-200',
  FAILED: 'bg-red-50 text-red-700 border-red-200',
  OPEN: 'bg-red-50 text-red-700 border-red-200',
  MATERIAL_REQUEST_PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  ACKNOWLEDGED: 'bg-sky-50 text-sky-700 border-sky-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CONNECTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  NOT_IMPLEMENTED: 'bg-slate-100 text-slate-600 border-slate-200',
  NEW_SHORTAGE: 'bg-red-50 text-red-700 border-red-200',
  RESOLVED_SHORTAGE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  QUANTITY_CHANGED: 'bg-amber-50 text-amber-800 border-amber-200',
  DATE_CHANGED: 'bg-sky-50 text-sky-700 border-sky-200',
  UNCHANGED: 'bg-slate-50 text-slate-600 border-slate-200',
};

export function MrpStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-xs text-[#5C5F66]">—</span>;
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
        style,
      )}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
