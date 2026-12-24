import { useState, type FormEvent } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { useOperationExecutionMutation } from '../hooks/useProduction';
import type { ProductionLookups, WorkOrderOperationRecord } from '../types/production.types';

function getErrorText(err: unknown): string {
  const axiosMsg = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return axiosMsg || (err as Error)?.message || 'Failed to log production entry';
}

export function ProductionEntryModal({
  open,
  workOrderId,
  operation,
  lookups,
  onClose,
}: {
  open: boolean;
  workOrderId: string;
  operation: WorkOrderOperationRecord | null;
  lookups?: ProductionLookups;
  onClose: () => void;
}) {
  const execMut = useOperationExecutionMutation(workOrderId);

  const remainingAllowed = operation
    ? Math.max(
        0,
        Number(operation.eligibleInputQty) -
          Number(operation.actualGoodQty) -
          Number(operation.actualScrapQty),
      )
    : 0;

  const [goodQty, setGoodQty] = useState('');
  const [scrapQty, setScrapQty] = useState('0');
  const [scrapReason, setScrapReason] = useState('');
  const [machineId, setMachineId] = useState(operation?.assignedMachineId ?? '');
  const [employeeId, setEmployeeId] = useState(operation?.assignedEmployeeId ?? '');
  const [setupMinutes, setSetupMinutes] = useState('0');
  const [runMinutes, setRunMinutes] = useState('0');
  const [downtimeMinutes, setDowntimeMinutes] = useState('0');
  const [downtimeReason, setDowntimeReason] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  if (!operation) return null;

  const goodTrimmed = goodQty.trim();
  const goodNum = goodTrimmed === '' ? Number.NaN : Number(goodTrimmed);
  const scrapNum = scrapQty.trim() === '' ? 0 : Number(scrapQty);
  const downtimeNum = Number(downtimeMinutes) || 0;

  const qtyErr =
    goodTrimmed === ''
      ? 'Actual good quantity is required (enter 0 if all units were scrap)'
      : !Number.isFinite(goodNum) ||
          !Number.isFinite(scrapNum) ||
          goodNum < 0 ||
          scrapNum < 0 ||
          goodNum + scrapNum <= 0
        ? 'Good Qty + Scrap Qty must be greater than 0'
        : goodNum + scrapNum > remainingAllowed + 0.0005
          ? `Combined qty cannot exceed remaining eligible input (${remainingAllowed})`
          : undefined;

  const scrapReasonErr =
    scrapNum > 0 && scrapReason.trim().length < 3
      ? 'Scrap reason (min 3 chars) is required when scrap > 0'
      : undefined;

  const downtimeReasonErr =
    downtimeNum > 0 && downtimeReason.trim().length < 3
      ? 'Downtime reason (min 3 chars) is required when downtime > 0'
      : undefined;

  const machineOptions = (
    operation.eligibleMachines.length > 0
      ? operation.eligibleMachines
      : lookups?.machines ?? []
  ).map((m) => ({
    value: m.id,
    label: `${m.machineCode} — ${m.machineName}`,
  }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setErrorMsg(null);

    if (qtyErr || scrapReasonErr || downtimeReasonErr) {
      setErrorMsg('Please fix the highlighted production entry fields.');
      return;
    }

    try {
      const idempotencyKey = `wo-${workOrderId}-op-${operation.id}-${Date.now()}`;
      await execMut.logEntry.mutateAsync({
        operationId: operation.id,
        body: {
          idempotencyKey,
          machineId: machineId || null,
          employeeId: employeeId || null,
          goodQty: goodNum,
          scrapQty: scrapNum,
          setupMinutes: Number(setupMinutes) || 0,
          runMinutes: Number(runMinutes) || 0,
          downtimeMinutes: downtimeNum || 0,
          downtimeReason: downtimeNum > 0 ? downtimeReason.trim() : null,
          scrapReason: scrapNum > 0 ? scrapReason.trim() : null,
          notes: notes.trim() || null,
        },
      });
      onClose();
    } catch (err) {
      setErrorMsg(getErrorText(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Log Production Output — Op #${operation.operationSequence} (${operation.operationCode})`}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs text-[#1E1F22]">
          Eligible Remaining Balance: <strong>{remainingAllowed}</strong> (of{' '}
          {operation.eligibleInputQty} eligible)
        </div>

        {errorMsg && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            type="number"
            step="0.001"
            min="0"
            label="Good Output Qty *"
            placeholder={`Enter actual good qty (max ${remainingAllowed})`}
            value={goodQty}
            error={touched ? qtyErr : undefined}
            onChange={(e) => setGoodQty(e.target.value)}
          />
          <Input
            type="number"
            step="0.001"
            min="0"
            label="Operator Scrap Qty"
            value={scrapQty}
            onChange={(e) => setScrapQty(e.target.value)}
          />
        </div>

        {scrapNum > 0 && (
          <Input
            label="Scrap Reason *"
            placeholder="Describe tool breakage, dimensional defect, surface mark..."
            value={scrapReason}
            error={touched ? scrapReasonErr : undefined}
            onChange={(e) => setScrapReason(e.target.value)}
          />
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Machine Used"
            value={machineId}
            onChange={(e) => setMachineId(e.target.value)}
            options={[{ value: '', label: 'Use assigned machine...' }, ...machineOptions]}
          />
          <Select
            label="Operator / Employee"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            options={[
              { value: '', label: 'Use assigned / logged-in operator...' },
              ...(lookups?.employees ?? []).map((emp) => ({
                value: emp.id,
                label: `${emp.employeeCode} — ${emp.fullName}`,
              })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            type="number"
            min="0"
            label="Setup (min)"
            value={setupMinutes}
            onChange={(e) => setSetupMinutes(e.target.value)}
          />
          <Input
            type="number"
            min="0"
            label="Run (min)"
            value={runMinutes}
            onChange={(e) => setRunMinutes(e.target.value)}
          />
          <Input
            type="number"
            min="0"
            label="Downtime (min)"
            value={downtimeMinutes}
            onChange={(e) => setDowntimeMinutes(e.target.value)}
          />
        </div>

        {downtimeNum > 0 && (
          <Input
            label="Downtime Reason *"
            placeholder="Tool change, power trip, setup adjustment..."
            value={downtimeReason}
            error={touched ? downtimeReasonErr : undefined}
            onChange={(e) => setDowntimeReason(e.target.value)}
          />
        )}

        <Input
          label="Shift / Batch Notes"
          placeholder="Optional observations for EOD / QC handover..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={execMut.logEntry.isPending}>
            {execMut.logEntry.isPending ? 'Recording Entry...' : 'Save Production Entry'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
