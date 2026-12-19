import { ArrowRight, CheckCircle2, Cpu, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Badge } from '@/components/ui/Badge';
import type { RoutingOperationRecord } from '../types/routing.types';

export function RoutingSequenceVisualizer({
  operations,
  canLinkQuality = false,
}: {
  operations: RoutingOperationRecord[];
  canLinkQuality?: boolean;
}) {
  if (operations.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[#D8D3C8] bg-[#FAF9F5] p-6 text-center text-sm text-[#5C5F66]">
        No active operations defined in this routing revision yet. Add operations to visualize the shop-floor & QC gate sequence.
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="routing-sequence-visualizer">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5F66]">
        <span className="font-semibold uppercase tracking-wide text-[#1E1F22]">
          Manufacturing & Quality Release Flow:
        </span>
        <span>Operation</span>
        <ArrowRight className="h-3.5 w-3.5" />
        <span>Production Complete</span>
        <ArrowRight className="h-3.5 w-3.5" />
        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
          QC Pending / Gate Lock
        </span>
        <ArrowRight className="h-3.5 w-3.5" />
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-900">
          QC Approved Release
        </span>
        <ArrowRight className="h-3.5 w-3.5" />
        <span>Next Operation</span>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-stretch">
        {operations.map((op, index) => {
          const isFinal = index === operations.length - 1;
          const heldMachines = op.eligibleMachines.filter(
            (m) => m.machineStatus === 'BREAKDOWN' || m.machineStatus === 'MAINTENANCE',
          );

          return (
            <div key={op.id} className="flex min-w-0 flex-1 basis-72 flex-col gap-2 sm:flex-row sm:items-stretch">
              <div className="flex-1 rounded-lg border border-[#E5E2DA] bg-white p-3.5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded bg-[#1E1F22] px-1.5 font-mono text-xs font-bold text-[#F5B800]">
                        {op.operationSequence}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#004B57]">
                        {op.operationCode}
                      </span>
                    </div>
                    <h4 className="mt-1 break-words text-sm font-semibold text-[#1E1F22]">
                      {op.operationName}
                    </h4>
                  </div>
                  {op.isQcRequired ? (
                    <Badge tone="gold">QC Gate Locked</Badge>
                  ) : (
                    <Badge tone="neutral">Direct Passthrough</Badge>
                  )}
                </div>

                <div className="mt-2.5 space-y-1.5 text-xs text-[#5C5F66]">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-[#5C5F66]" />
                    <span className="truncate">
                      {op.machineCategoryName ?? 'No machine category'}{' '}
                      ({op.eligibleMachines.length} eligible machine
                      {op.eligibleMachines.length === 1 ? '' : 's'})
                    </span>
                  </div>

                  {heldMachines.length > 0 && (
                    <div className="flex items-center gap-1 text-rose-700">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {heldMachines.length} eligible machine(s) under hold/maintenance
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5 shrink-0 text-[#5C5F66]" />
                    <span>
                      {op.requiredSkills.length > 0
                        ? op.requiredSkills
                            .map((s) => `${s.skillCode}${s.levelCode ? ` (${s.levelCode})` : ''}`)
                            .join(', ')
                        : 'No mandatory skill filter'}
                    </span>
                  </div>

                  <div className="text-[11px] text-[#5C5F66]">
                    Setup: {op.setupTime ?? '—'} • Cycle: {op.cycleTime ?? '—'} {op.timeUnit.toLowerCase()}{' '}
                    ({op.expectedOutputBasis.replace(/_/g, ' ').toLowerCase()})
                  </div>

                  {op.dependsOnOperationSequence !== null && (
                    <div className="text-[11px] font-medium text-[#004B57]">
                      Requires Seq #{op.dependsOnOperationSequence} released
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EDE6] pt-2 text-[11px]">
                  {op.isQcRequired ? (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#F5B800]" />
                      {op.qualityGateCode ?? op.checkpointType.replace(/_/g, ' ')}
                      {op.inspectionPlanCode ? ` · Plan ${op.inspectionPlanCode}` : ''}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#5C5F66]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      {isFinal ? 'Completes WO' : 'Auto-releases next op'}
                    </span>
                  )}

                  {canLinkQuality && op.isQcRequired && (
                    <Link
                      to={ROUTES.QUALITY_GATES}
                      className="font-semibold text-[#004B57] hover:underline"
                    >
                      QC Gates
                    </Link>
                  )}
                </div>
              </div>

              {!isFinal && (
                <div className="flex items-center justify-center py-1 text-[#5C5F66] sm:px-1">
                  <div className="flex flex-col items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wide">
                    <ArrowRight className="h-4 w-4 text-[#1E1F22]" />
                    <span className="whitespace-nowrap">
                      {op.isQcRequired ? 'QC Release' : 'Passthrough'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
