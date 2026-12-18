import { Card } from '@/components/ui';
import type { MachineDetailRecord } from '../types/machines.types';
import { formatMachineDate, formatMachineTimestamp } from '../utils/machineFormat';
import { MachineActiveBadge, MachineStatusBadge } from './MachineBadges';

function DetailField({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="space-y-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
        {label}
      </dt>
      <dd className="break-words text-sm text-[#1E1F22]">{value?.trim() ? value : '—'}</dd>
    </div>
  );
}

export function MachineOverviewSection({ machine }: { machine: MachineDetailRecord }) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card
        title="Identity & Classification"
        subtitle="Master identification, equipment model, and commissioning record"
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DetailField label="Machine Code" value={machine.machineCode} />
          <DetailField label="Machine Name" value={machine.machineName} />
          <DetailField
            label="Engineering Category"
            value={`${machine.category.name} (${machine.category.code})`}
          />
          <DetailField label="Location" value={machine.locationDescription} />
          <DetailField label="Manufacturer" value={machine.manufacturer} />
          <DetailField label="Model" value={machine.model} />
          <DetailField label="Serial Number" value={machine.serialNumber} />
          <DetailField label="Asset Tag" value={machine.assetTag} />
          <DetailField
            label="Commissioning Date"
            value={formatMachineDate(machine.commissioningDate)}
          />
        </dl>
      </Card>

      <Card
        title="Operational State & Audit Context"
        subtitle="Current status, active record indicator, and master-data timestamps"
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Operational Status
            </dt>
            <dd>
              <MachineStatusBadge status={machine.status} />
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Record State
            </dt>
            <dd>
              <MachineActiveBadge isActive={machine.isActive} />
            </dd>
          </div>
          <DetailField label="Created At" value={formatMachineTimestamp(machine.createdAt)} />
          <DetailField label="Last Updated" value={formatMachineTimestamp(machine.updatedAt)} />
          {!machine.isActive && (
            <>
              <DetailField
                label="Deactivated At"
                value={formatMachineTimestamp(machine.deactivatedAt)}
              />
              <DetailField label="Deactivation Reason" value={machine.deactivationReason} />
            </>
          )}
        </dl>

        <div className="mt-5 border-t border-[#E5E2DA] pt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Master Notes
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#1E1F22]">
            {machine.notes?.trim() ? machine.notes : '—'}
          </p>
        </div>
      </Card>
    </div>
  );
}
