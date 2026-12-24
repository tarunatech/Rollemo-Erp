import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import type {
  RoutingLookups,
  RoutingOperationPayload,
  RoutingOperationRecord,
  RoutingOutputBasis,
  RoutingTimeUnit,
} from '../types/routing.types';

interface RoutingOperationModalProps {
  open: boolean;
  onClose: () => void;
  lookups?: RoutingLookups;
  existingOperations: RoutingOperationRecord[];
  editingOperation: RoutingOperationRecord | null;
  submitting: boolean;
  serverError: string | null;
  onSubmit: (payload: RoutingOperationPayload) => void;
}

const CHECKPOINT_OPTIONS = [
  { value: 'INCOMING_RAW_MATERIAL', label: 'Incoming Raw Material Check' },
  { value: 'CASTING_RECEIPT', label: 'Casting Receipt Check' },
  { value: 'PLATED_PART_RECEIPT', label: 'Plated Part Receipt Check' },
  { value: 'FIRST_PIECE', label: 'First Piece Setup Approval' },
  { value: 'IN_PROCESS_PHASE', label: 'In-Process Phase Gate' },
  { value: 'SUBCONTRACT_RETURN', label: 'Subcontract Return Check' },
  { value: 'POLISHING_COMPLETION', label: 'Polishing Completion Check' },
  { value: 'FINISHING_COMPLETION', label: 'Finishing Completion Check' },
  { value: 'FINAL_CMM', label: 'Final Pre-Dispatch CMM' },
];

function RoutingOperationFormInner({
  lookups,
  defaultNextSeq,
  editingOperation,
  serverError,
  onSubmit,
}: {
  lookups?: RoutingLookups;
  defaultNextSeq: number;
  editingOperation: RoutingOperationRecord | null;
  serverError: string | null;
  onSubmit: (payload: RoutingOperationPayload) => void;
}) {
  const [operationSequence, setOperationSequence] = useState(() =>
    String(editingOperation ? editingOperation.operationSequence : defaultNextSeq),
  );
  const [operationCode, setOperationCode] = useState(() =>
    editingOperation ? editingOperation.operationCode : `OP${defaultNextSeq}`,
  );
  const [operationName, setOperationName] = useState(
    () => editingOperation?.operationName ?? '',
  );
  const [machineCategoryId, setMachineCategoryId] = useState(
    () => editingOperation?.machineCategoryId ?? '',
  );
  const [setupTime, setSetupTime] = useState(() => editingOperation?.setupTime ?? '');
  const [cycleTime, setCycleTime] = useState(() => editingOperation?.cycleTime ?? '');
  const [timeUnit, setTimeUnit] = useState<RoutingTimeUnit>(
    () => editingOperation?.timeUnit ?? 'MINUTES',
  );
  const [expectedOutputBasis, setExpectedOutputBasis] = useState<RoutingOutputBasis>(
    () => editingOperation?.expectedOutputBasis ?? 'PER_PIECE',
  );
  const [expectedOutputQty, setExpectedOutputQty] = useState(
    () => editingOperation?.expectedOutputQty ?? '1',
  );
  const [inputOutputRatio, setInputOutputRatio] = useState(
    () => editingOperation?.inputOutputRatio ?? '1',
  );
  const [dependsOnSeq, setDependsOnSeq] = useState(() =>
    editingOperation?.dependsOnOperationSequence !== null &&
    editingOperation?.dependsOnOperationSequence !== undefined
      ? String(editingOperation.dependsOnOperationSequence)
      : '',
  );
  const isQcRequired = true;
  const [checkpointType, setCheckpointType] = useState(
    () => editingOperation?.checkpointType ?? 'IN_PROCESS_PHASE',
  );
  const [qualityGateId, setQualityGateId] = useState(
    () => editingOperation?.qualityGateId ?? '',
  );
  const [inspectionPlanId, setInspectionPlanId] = useState(
    () => editingOperation?.inspectionPlanId ?? '',
  );
  const [workInstructions, setWorkInstructions] = useState(
    () => editingOperation?.workInstructions ?? '',
  );
  const [operationNotes, setOperationNotes] = useState(
    () => editingOperation?.operationNotes ?? '',
  );
  const [selectedMachines, setSelectedMachines] = useState<
    Array<{ machineId: string; isPreferred: boolean }>
  >(() =>
    editingOperation
      ? editingOperation.eligibleMachines.map((m) => ({
          machineId: m.machineId,
          isPreferred: m.isPreferred,
        }))
      : [],
  );
  const [selectedSkills, setSelectedSkills] = useState<
    Array<{ skillId: string; minimumLevelId: string; isMandatory: boolean }>
  >(() =>
    editingOperation
      ? editingOperation.requiredSkills.map((s) => ({
          skillId: s.skillId,
          minimumLevelId: s.minimumLevelId ?? '',
          isMandatory: s.isMandatory,
        }))
      : [],
  );
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const categoryMachines = useMemo(() => {
    if (!lookups?.machines) return [];
    if (!machineCategoryId) return lookups.machines.filter((m) => m.isActive);
    return lookups.machines.filter((m) => m.isActive && m.categoryId === machineCategoryId);
  }, [lookups, machineCategoryId]);

  const handleCategoryChange = (nextCategoryId: string) => {
    setMachineCategoryId(nextCategoryId);
    if (nextCategoryId) {
      setSelectedMachines((prev) =>
        prev.filter((sel) =>
          lookups?.machines.some((m) => m.id === sel.machineId && m.categoryId === nextCategoryId),
        ),
      );
    }
  };

  const toggleMachine = (machineId: string) => {
    setSelectedMachines((prev) => {
      const exists = prev.some((p) => p.machineId === machineId);
      if (exists) return prev.filter((p) => p.machineId !== machineId);
      return [...prev, { machineId, isPreferred: prev.length === 0 }];
    });
  };

  const setPreferredMachine = (machineId: string) => {
    setSelectedMachines((prev) =>
      prev.map((p) => ({ ...p, isPreferred: p.machineId === machineId })),
    );
  };

  const addSkillRow = (skillId: string) => {
    if (!skillId || selectedSkills.some((s) => s.skillId === skillId)) return;
    setSelectedSkills((prev) => [...prev, { skillId, minimumLevelId: '', isMandatory: true }]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    const seqNum = Number(operationSequence);
    if (!Number.isInteger(seqNum) || seqNum < 1) {
      nextErrors.operationSequence = 'Operation sequence must be a positive integer';
    }
    if (operationCode.trim().length < 2) {
      nextErrors.operationCode = 'Operation code is required (min 2 chars)';
    }
    if (operationName.trim().length < 2) {
      nextErrors.operationName = 'Operation name is required (min 2 chars)';
    }
    if (dependsOnSeq.trim() !== '') {
      const dep = Number(dependsOnSeq);
      if (!Number.isInteger(dep) || dep < 1 || dep >= seqNum) {
        nextErrors.dependsOnSeq = 'Predecessor sequence must be lower than operation sequence';
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    onSubmit({
      operationSequence: seqNum,
      operationCode: operationCode.trim().toUpperCase(),
      operationName: operationName.trim(),
      machineCategoryId: machineCategoryId || null,
      setupTime: setupTime.trim() !== '' ? Number(setupTime) : null,
      cycleTime: cycleTime.trim() !== '' ? Number(cycleTime) : null,
      timeUnit,
      expectedOutputBasis,
      expectedOutputQty: Number(expectedOutputQty) > 0 ? Number(expectedOutputQty) : 1,
      inputOutputRatio: Number(inputOutputRatio) > 0 ? Number(inputOutputRatio) : 1,
      dependsOnOperationSequence: dependsOnSeq.trim() !== '' ? Number(dependsOnSeq) : null,
      isQcRequired,
      checkpointType,
      qualityGateId: isQcRequired && qualityGateId ? qualityGateId : null,
      inspectionPlanId: isQcRequired && inspectionPlanId ? inspectionPlanId : null,
      workInstructions: workInstructions.trim() || null,
      operationNotes: operationNotes.trim() || null,
      isActive: true,
      eligibleMachines: selectedMachines,
      requiredSkills: selectedSkills.map((s) => ({
        skillId: s.skillId,
        minimumLevelId: s.minimumLevelId || null,
        isMandatory: s.isMandatory,
      })),
    });
  };

  return (
    <form
      id="routing-operation-form"
      onSubmit={handleSubmit}
      className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
    >
      {serverError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {serverError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          label="Sequence *"
          type="number"
          min={1}
          value={operationSequence}
          error={formErrors.operationSequence}
          onChange={(e) => setOperationSequence(e.target.value)}
          required
        />
        <Input
          label="Operation Code *"
          value={operationCode}
          error={formErrors.operationCode}
          onChange={(e) => setOperationCode(e.target.value)}
          placeholder="OP10"
          required
        />
        <Input
          label="Depends On Seq"
          type="number"
          min={1}
          value={dependsOnSeq}
          error={formErrors.dependsOnSeq}
          onChange={(e) => setDependsOnSeq(e.target.value)}
          placeholder="Optional"
        />
      </div>

      <Input
        label="Operation Name *"
        value={operationName}
        error={formErrors.operationName}
        onChange={(e) => setOperationName(e.target.value)}
        placeholder="CNC Turning Rough & Finish"
        required
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          label="Setup Time"
          type="number"
          min={0}
          step="0.01"
          value={setupTime}
          onChange={(e) => setSetupTime(e.target.value)}
          placeholder="0"
        />
        <Input
          label="Cycle Time"
          type="number"
          min={0}
          step="0.001"
          value={cycleTime}
          onChange={(e) => setCycleTime(e.target.value)}
          placeholder="0"
        />
        <Select
          label="Time Unit"
          value={timeUnit}
          onChange={(e) => setTimeUnit(e.target.value as RoutingTimeUnit)}
          options={[
            { value: 'SECONDS', label: 'Seconds' },
            { value: 'MINUTES', label: 'Minutes' },
            { value: 'HOURS', label: 'Hours' },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          label="Output Basis"
          value={expectedOutputBasis}
          onChange={(e) => setExpectedOutputBasis(e.target.value as RoutingOutputBasis)}
          options={[
            { value: 'PER_PIECE', label: 'Per Piece' },
            { value: 'PER_CYCLE', label: 'Per Cycle' },
            { value: 'PER_BATCH', label: 'Per Batch' },
          ]}
        />
        <Input
          label="Expected Output Qty"
          type="number"
          min={0.001}
          step="0.001"
          value={expectedOutputQty}
          onChange={(e) => setExpectedOutputQty(e.target.value)}
        />
        <Input
          label="Input/Output Ratio"
          type="number"
          min={0.0001}
          step="0.0001"
          value={inputOutputRatio}
          onChange={(e) => setInputOutputRatio(e.target.value)}
        />
      </div>

      <div className="space-y-2.5 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[#1E1F22]">
          Machine Eligibility (Module 12 — Independent of Skills)
        </p>
        <Select
          label="Machine Category"
          value={machineCategoryId}
          onChange={(e) => handleCategoryChange(e.target.value)}
          options={[
            { value: '', label: 'Any Active Machine Category' },
            ...(lookups?.machineCategories ?? []).map((c) => ({
              value: c.id,
              label: `${c.code} — ${c.name}`,
            })),
          ]}
        />
        <div className="max-h-32 space-y-1 overflow-y-auto rounded border border-[#E5E2DA] bg-white p-2">
          {categoryMachines.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No active machines match this category.</p>
          ) : (
            categoryMachines.map((m) => {
              const match = selectedMachines.find((s) => s.machineId === m.id);
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 text-[#1E1F22]">
                    <input
                      type="checkbox"
                      checked={Boolean(match)}
                      onChange={() => toggleMachine(m.id)}
                    />
                    <span className="font-mono">{m.machineCode}</span>
                    <span>{m.machineName}</span>
                  </label>
                  {match && (
                    <button
                      type="button"
                      onClick={() => setPreferredMachine(m.id)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        match.isPreferred
                          ? 'bg-[#F5B800] text-[#1E1F22]'
                          : 'bg-[#F5F4F0] text-[#5C5F66]'
                      }`}
                    >
                      {match.isPreferred ? 'Preferred' : 'Make Preferred'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="space-y-2.5 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[#1E1F22]">
          Operator Skill Requirements (Module 21)
        </p>
        <Select
          label="Add Skill Requirement"
          value=""
          onChange={(e) => addSkillRow(e.target.value)}
          options={[
            { value: '', label: 'Select skill to require...' },
            ...(lookups?.skills ?? [])
              .filter((sk) => !selectedSkills.some((sel) => sel.skillId === sk.id))
              .map((sk) => ({ value: sk.id, label: `${sk.skillCode} — ${sk.skillName}` })),
          ]}
        />
        {selectedSkills.map((skItem) => {
          const def = lookups?.skills.find((s) => s.id === skItem.skillId);
          const scaleLevels = (lookups?.proficiencyLevels ?? []).filter(
            (lvl) => lvl.scaleId === def?.proficiencyScaleId,
          );
          return (
            <div
              key={skItem.skillId}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-white px-2.5 py-1.5 text-xs"
            >
              <span className="font-medium text-[#1E1F22]">
                {def?.skillCode ?? skItem.skillId} — {def?.skillName}
              </span>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Minimum proficiency level"
                  className="h-7 rounded border border-[#E5E2DA] bg-white px-2 text-xs"
                  value={skItem.minimumLevelId}
                  onChange={(e) =>
                    setSelectedSkills((prev) =>
                      prev.map((row) =>
                        row.skillId === skItem.skillId
                          ? { ...row, minimumLevelId: e.target.value }
                          : row,
                      ),
                    )
                  }
                >
                  <option value="">Any Level</option>
                  {scaleLevels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.levelCode} — {l.levelName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="text-rose-600 hover:underline"
                  onClick={() =>
                    setSelectedSkills((prev) => prev.filter((row) => row.skillId !== skItem.skillId))
                  }
                >
                  Remove
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-2.5 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-[#1E1F22]">
            Mandatory Quality Control Checkpoint (Module 18 Phase Gate)
          </span>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
            Enforced on every phase
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Checkpoint Type"
            value={checkpointType}
            onChange={(e) => setCheckpointType(e.target.value)}
            options={CHECKPOINT_OPTIONS}
          />
          <Select
            label="Quality Gate"
            value={qualityGateId}
            onChange={(e) => setQualityGateId(e.target.value)}
            options={[
              { value: '', label: 'Default Phase Gate Rules' },
              ...(lookups?.qualityGates ?? []).map((g) => ({
                value: g.id,
                label: `${g.gateCode} — ${g.gateName}`,
              })),
            ]}
          />
          <div className="sm:col-span-2">
            <Select
              label="Inspection Plan"
              value={inspectionPlanId}
              onChange={(e) => setInspectionPlanId(e.target.value)}
              options={[
                { value: '', label: 'Select Inspection Plan (optional)...' },
                ...(lookups?.inspectionPlans ?? []).map((p) => ({
                  value: p.id,
                  label: `${p.planCode} (Rev ${p.revisionNumber}) — ${p.title}`,
                })),
              ]}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Work Instructions
        </label>
        <textarea
          rows={2}
          value={workInstructions}
          onChange={(e) => setWorkInstructions(e.target.value)}
          placeholder="Setup clamping torque, coolant spec, or inspection handling notes..."
          className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
      </div>

      <Input
        label="Operation Notes (Optional)"
        value={operationNotes}
        onChange={(e) => setOperationNotes(e.target.value)}
        placeholder="Cycle tolerance notes or tooling reminders..."
      />
    </form>
  );
}

export function RoutingOperationModal({
  open,
  onClose,
  lookups,
  existingOperations,
  editingOperation,
  submitting,
  serverError,
  onSubmit,
}: RoutingOperationModalProps) {
  const defaultNextSeq = useMemo(() => {
    if (editingOperation) return editingOperation.operationSequence;
    const maxSeq = existingOperations.reduce((max, o) => Math.max(max, o.operationSequence), 0);
    return maxSeq + 10;
  }, [editingOperation, existingOperations]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingOperation
          ? `Edit Operation #${editingOperation.operationSequence}`
          : 'Add Routing Operation'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button type="submit" form="routing-operation-form" disabled={submitting}>
            {submitting ? 'Saving...' : editingOperation ? 'Update Operation' : 'Add Operation'}
          </Button>
        </>
      }
    >
      {open && (
        <RoutingOperationFormInner
          key={editingOperation?.id ?? `new-${defaultNextSeq}`}
          lookups={lookups}
          defaultNextSeq={defaultNextSeq}
          editingOperation={editingOperation}
          serverError={serverError}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  );
}
