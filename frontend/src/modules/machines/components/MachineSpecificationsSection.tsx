import { EmptyState } from '@/components/feedback';
import { Card } from '@/components/ui';
import type { MachineSpecifications } from '../types/machines.types';

export function MachineSpecificationsSection({
  specifications,
}: {
  specifications: MachineSpecifications | null | undefined;
}) {
  const specs = specifications ?? {};
  const metrics = specs.capacityMetrics ?? [];
  const hasCoreSpecs = Boolean(
    specs.summary ||
      specs.controller ||
      specs.powerRequirement ||
      (specs.axesCount !== null && specs.axesCount !== undefined) ||
      specs.notes,
  );

  if (!hasCoreSpecs && metrics.length === 0) {
    return (
      <EmptyState
        title="No technical specifications recorded"
        description="Edit the machine record to add controller details, power requirements, axes count, or capacity metrics."
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card
        title="Technical Specifications"
        subtitle="Validated controller, power requirement, axis capability, and machine notes"
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1 sm:col-span-2 lg:col-span-3">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Specification Summary
            </dt>
            <dd className="break-words text-sm text-[#1E1F22]">
              {specs.summary?.trim() ? specs.summary : '—'}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Controller
            </dt>
            <dd className="break-words text-sm text-[#1E1F22]">
              {specs.controller?.trim() ? specs.controller : '—'}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Power Requirement
            </dt>
            <dd className="text-sm text-[#1E1F22]">
              {specs.powerRequirement
                ? `${specs.powerRequirement.value} ${specs.powerRequirement.unit}`
                : '—'}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Axes Count
            </dt>
            <dd className="text-sm text-[#1E1F22]">
              {specs.axesCount !== null && specs.axesCount !== undefined ? specs.axesCount : '—'}
            </dd>
          </div>
        </dl>

        {specs.notes?.trim() && (
          <div className="mt-5 border-t border-[#E5E2DA] pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Specification Notes
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#1E1F22]">
              {specs.notes}
            </p>
          </div>
        )}
      </Card>

      <Card
        title="Capacity Metrics"
        subtitle="Structured key/value operating envelope parameters"
      >
        {metrics.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No capacity metrics configured for this machine.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <th className="px-4 py-2.5">Metric</th>
                  <th className="px-4 py-2.5">Key</th>
                  <th className="px-4 py-2.5">Value</th>
                  <th className="px-4 py-2.5">Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {metrics.map((metric) => (
                  <tr key={metric.key} className="hover:bg-[#FAF9F5]">
                    <td className="px-4 py-2.5 font-medium text-[#1E1F22]">{metric.label}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#5C5F66]">{metric.key}</td>
                    <td className="px-4 py-2.5 text-[#1E1F22]">{String(metric.value)}</td>
                    <td className="px-4 py-2.5 text-[#5C5F66]">{metric.unit?.trim() || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
