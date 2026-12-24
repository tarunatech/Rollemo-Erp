import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Card } from '@/components/ui';
import type { MachineAvailabilityStatus, MachineDetailRecord } from '../types/machines.types';
import { formatMachineDate, formatMachineTimestamp } from '../utils/machineFormat';
import {
  MachineActiveBadge,
  MachineAvailabilityBadge,
  MachineStatusBadge,
} from './MachineBadges';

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

function deriveFallbackAvailability(machine: MachineDetailRecord): {
  availabilityStatus: MachineAvailabilityStatus;
  isAvailableForAssignment: boolean;
  blockingReason: string | null;
} {
  if (!machine.isActive) {
    return {
      availabilityStatus: 'INACTIVE',
      isAvailableForAssignment: false,
      blockingReason: machine.deactivationReason ?? 'Machine is inactive.',
    };
  }
  switch (machine.status) {
    case 'IDLE':
      return { availabilityStatus: 'AVAILABLE', isAvailableForAssignment: true, blockingReason: null };
    case 'RUNNING':
      return {
        availabilityStatus: 'RUNNING',
        isAvailableForAssignment: false,
        blockingReason: 'Machine is currently running.',
      };
    case 'BREAKDOWN':
      return {
        availabilityStatus: 'BREAKDOWN',
        isAvailableForAssignment: false,
        blockingReason: 'Machine is under breakdown.',
      };
    case 'MAINTENANCE':
      return {
        availabilityStatus: 'MAINTENANCE',
        isAvailableForAssignment: false,
        blockingReason: 'Machine is under maintenance.',
      };
    case 'RETIRED':
      return {
        availabilityStatus: 'RETIRED',
        isAvailableForAssignment: false,
        blockingReason: 'Machine is permanently retired.',
      };
  }
}

export function MachineOverviewSection({ machine }: { machine: MachineDetailRecord }) {
  const availability = machine.availability;
  const fallback = deriveFallbackAvailability(machine);
  const availStatus = availability?.availabilityStatus ?? fallback.availabilityStatus;
  const isAvailable = availability?.isAvailableForAssignment ?? fallback.isAvailableForAssignment;
  const blockingReason = availability?.blockingReason ?? fallback.blockingReason;
  const activeOp = availability?.activeOperation ?? null;
  const blockingTickets = availability?.blockingTicketNumbers ?? [];

  return (
    <div className="space-y-6">
      <Card
        title="Shop-Floor Availability & Active Assignment"
        subtitle="Real-time scheduling eligibility, blocking maintenance holds, and active Module 11 operation"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Assignment Eligibility
            </p>
            <div>
              <MachineAvailabilityBadge status={availStatus} />
            </div>
            <p className="pt-1 text-xs text-[#5C5F66]">
              {isAvailable
                ? 'Eligible for eligible Module 8/11 work order operation assignment.'
                : blockingReason ?? 'Currently unavailable for new assignment.'}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Active Production Operation
            </p>
            {activeOp ? (
              <div className="space-y-0.5 text-sm text-[#1E1F22]">
                <Link
                  to={ROUTES.productionDetail(activeOp.workOrderId)}
                  className="font-semibold text-[#B45309] hover:underline"
                >
                  {activeOp.workOrderNumber}
                </Link>
                <p className="text-xs text-[#5C5F66]">
                  Op #{activeOp.operationSequence}: {activeOp.operationCode} —{' '}
                  {activeOp.operationName} ({activeOp.operationStatus})
                </p>
                <p className="text-xs text-[#5C5F66]">Planned Qty: {activeOp.plannedQty}</p>
              </div>
            ) : (
              <p className="text-sm text-[#5C5F66]">No active shop-floor operation assigned.</p>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
              Blocking Maintenance Holds
            </p>
            {blockingTickets.length > 0 ? (
              <p className="font-mono text-xs font-semibold text-rose-700">
                {blockingTickets.join(', ')}
              </p>
            ) : (
              <p className="text-sm text-[#5C5F66]">None</p>
            )}
          </div>
        </div>
      </Card>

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
    </div>
  );
}
