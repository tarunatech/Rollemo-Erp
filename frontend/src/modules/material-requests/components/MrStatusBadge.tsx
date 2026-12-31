import { cn } from '@/utils/cn';

const STYLES: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  SUBMITTED: 'bg-sky-50 text-sky-700 border-sky-200',
  PARTIALLY_APPROVED: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PARTIALLY_FULFILLED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  FULFILLED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-300',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
};

export function MrStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-xs text-[#5C5F66]">—</span>;
  const cls = STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
        cls,
      )}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
