import { EmptyState } from '@/components/feedback';
import { Card } from '@/components/ui';
import type { MachineStatusHistoryRecord } from '../types/machines.types';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { MachineStatusBadge } from './MachineBadges';

export function MachineStatusHistorySection({
  history,
}: {
  history: readonly MachineStatusHistoryRecord[];
}) {
  if (history.length === 0) {
    return (
      <EmptyState
        title="No status transitions recorded"
        description="Operational status changes appear here in chronological order."
      />
    );
  }

  return (
    <Card
      title="Operational Status History"
      subtitle="Append-only record of administrative operational status transitions"
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              <th className="px-4 py-2.5">Timestamp</th>
              <th className="px-4 py-2.5">Previous Status</th>
              <th className="px-4 py-2.5">New Status</th>
              <th className="px-4 py-2.5">Reason</th>
              <th className="px-4 py-2.5">Changed By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E2DA]">
            {history.map((entry) => (
              <tr key={entry.id} className="hover:bg-[#FAF9F5]">
                <td className="whitespace-nowrap px-4 py-3 text-xs text-[#5C5F66]">
                  {formatMachineTimestamp(entry.changedAt)}
                </td>
                <td className="px-4 py-3">
                  {entry.fromStatus ? (
                    <MachineStatusBadge status={entry.fromStatus} />
                  ) : (
                    <span className="text-xs text-[#5C5F66]">Initial Registration</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <MachineStatusBadge status={entry.toStatus} />
                </td>
                <td className="max-w-md break-words px-4 py-3 text-sm text-[#1E1F22]">
                  {entry.reason?.trim() ? entry.reason : '—'}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-[#5C5F66]">
                  {entry.changedBy?.trim() ? entry.changedBy : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
