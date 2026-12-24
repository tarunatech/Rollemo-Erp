import { useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityGatesQuery, useQualityMutations, useQualityPlansQuery } from '../hooks/useQuality';

const CHECKPOINT_OPTIONS = [
  { value: 'INCOMING_RAW_MATERIAL', label: 'Incoming Raw Material' },
  { value: 'CASTING_RECEIPT', label: 'Casting Receipt' },
  { value: 'PLATED_PART_RECEIPT', label: 'Plated Part Receipt' },
  { value: 'FIRST_PIECE', label: 'First Piece' },
  { value: 'IN_PROCESS_PHASE', label: 'In-Process Phase' },
  { value: 'SUBCONTRACT_RETURN', label: 'Subcontract Return' },
  { value: 'POLISHING_COMPLETION', label: 'Polishing Completion' },
  { value: 'FINISHING_COMPLETION', label: 'Finishing Completion' },
  { value: 'FINAL_CMM', label: 'Final CMM' },
] as const;

export function QualityGatesPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasPermission(user, 'quality.gates.manage');
  const plansQuery = useQualityPlansQuery({ page: 1, limit: 50 });
  const gatesQuery = useQualityGatesQuery({ page: 1, limit: 50 });
  const mutations = useQualityMutations();

  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planCode, setPlanCode] = useState('PLAN-BORE-01');
  const [planTitle, setPlanTitle] = useState('CNC Bore Tolerance Plan');
  const [checkpointType, setCheckpointType] = useState('IN_PROCESS_PHASE');
  const [charName, setCharName] = useState('Inner Bore Diameter');
  const [nominal, setNominal] = useState('25.00');
  const [lowerLimit, setLowerLimit] = useState('24.98');
  const [upperLimit, setUpperLimit] = useState('25.02');
  const [uom, setUom] = useState('mm');

  const [showGateModal, setShowGateModal] = useState(false);
  const [gateCode, setGateCode] = useState('');
  const [gateName, setGateName] = useState('');
  const [gateCheckpointType, setGateCheckpointType] = useState('IN_PROCESS_PHASE');
  const [gatePlanId, setGatePlanId] = useState('');
  const [blocksNextPhase, setBlocksNextPhase] = useState(true);
  const [requiresCalibrationCheck, setRequiresCalibrationCheck] = useState(true);
  const [requiresCocOnPass, setRequiresCocOnPass] = useState(false);
  const [gateDescription, setGateDescription] = useState('');

  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (plansQuery.isLoading || gatesQuery.isLoading) {
    return <LoadingState label="Loading Quality Gates and Inspection Plans..." />;
  }
  if (plansQuery.isError || gatesQuery.isError) {
    return <ErrorState message="Failed to load quality plans/gates" />;
  }

  const plans = plansQuery.data?.data ?? [];
  const gates = gatesQuery.data?.data ?? [];
  const activePlans = plans.filter((p) => p.isActive);
  const selectedGatePlanId = gatePlanId || activePlans[0]?.id || plans[0]?.id || '';

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setSuccessMsg(null);
    try {
      await mutations.createPlan.mutateAsync({
        planCode,
        title: planTitle,
        checkpointType,
        activateImmediately: true,
        characteristics: [
          {
            sequenceNumber: 1,
            characteristicName: charName,
            dataType: 'NUMERIC',
            criticality: 'CRITICAL',
            nominalValue: Number(nominal),
            lowerLimit: Number(lowerLimit),
            upperLimit: Number(upperLimit),
            uom,
            requiredSampleCount: 1,
          },
        ],
      });
      setShowPlanModal(false);
      setSuccessMsg(`Inspection plan ${planCode.toUpperCase()} saved and activated.`);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  async function handleCreateGate(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setSuccessMsg(null);
    if (gateCode.trim().length < 2) {
      setErrMsg('Gate code must be at least 2 characters.');
      return;
    }
    if (gateName.trim().length < 2) {
      setErrMsg('Gate name must be at least 2 characters.');
      return;
    }
    if (!selectedGatePlanId) {
      setErrMsg('Select an Inspection Plan before creating a Quality Gate.');
      return;
    }

    try {
      const created = await mutations.createGate.mutateAsync({
        gateCode: gateCode.trim().toUpperCase(),
        gateName: gateName.trim(),
        checkpointType: gateCheckpointType,
        inspectionPlanId: selectedGatePlanId,
        blocksNextPhase,
        requiresCalibrationCheck,
        requiresCocOnPass,
        description: gateDescription.trim() || null,
      });
      setShowGateModal(false);
      setGateCode('');
      setGateName('');
      setGateDescription('');
      setSuccessMsg(`Quality Gate ${created.gateCode} (Rev ${created.revisionNumber}) created.`);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality Gates & Inspection Plans"
        description="Versioned inspection plans and mandatory routing checkpoints. Updates create new revisions without mutating historical snapshots."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Gates & Plans' }]}
        actions={
          canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<ShieldCheck className="h-4 w-4" />}
                onClick={() => {
                  setErrMsg(null);
                  setShowGateModal(true);
                }}
              >
                Create Quality Gate
              </Button>
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setErrMsg(null);
                  setShowPlanModal(true);
                }}
              >
                New Inspection Plan Revision
              </Button>
            </div>
          )
        }
      />

      <QualityWorkspaceNav />

      {errMsg && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{errMsg}</div>
      )}
      {successMsg && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Versioned Inspection Plans" subtitle="Characteristic nominal, lower, and upper tolerance controls">
          {plans.length === 0 ? (
            <EmptyState title="No inspection plans configured" description="Create a versioned inspection plan to bind tolerances to phases." />
          ) : (
            <div className="space-y-3">
              {plans.map((p) => (
                <div key={p.id} className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1E1F22]">
                      {p.planCode} (Rev {p.revisionNumber}) — {p.title}
                    </span>
                    <QualityStatusBadge status={p.isActive ? 'ACTIVE' : 'CLOSED'} />
                  </div>
                  <p className="mt-1 text-[11px] text-[#5C5F66]">
                    Checkpoint: {p.checkpointType.replace(/_/g, ' ')} • {p.characteristics.length} characteristic(s)
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Controlled Quality Gates" subtitle="Enforced phase transition blockers linked to active inspection plans">
          {gates.length === 0 ? (
            <EmptyState title="No quality gates defined" description="Create a Quality Gate referencing an inspection plan." />
          ) : (
            <div className="space-y-3">
              {gates.map((g) => (
                <div key={g.id} className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1E1F22]">
                      {g.gateCode} (Rev {g.revisionNumber}) — {g.gateName}
                    </span>
                    <QualityStatusBadge status={g.isActive ? 'ACTIVE' : 'CLOSED'} />
                  </div>
                  <p className="mt-1 text-[11px] text-[#5C5F66]">
                    Plan: {g.planCode} Rev {g.planRevision} • Blocks Next Phase: {g.blocksNextPhase ? 'Yes' : 'No'} • Calibration Check: {g.requiresCalibrationCheck ? 'Required' : 'Optional'} • Requires COC: {g.requiresCocOnPass ? 'Yes' : 'No'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal open={showPlanModal} onClose={() => setShowPlanModal(false)} title="Create Inspection Plan Revision">
        <form onSubmit={(e) => void handleCreatePlan(e)} className="space-y-3">
          <Input label="Plan Code" value={planCode} onChange={(e) => setPlanCode(e.target.value)} required />
          <Input label="Title" value={planTitle} onChange={(e) => setPlanTitle(e.target.value)} required />
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Checkpoint Type</label>
            <select
              value={checkpointType}
              onChange={(e) => setCheckpointType(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
            >
              {CHECKPOINT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <Input label="Characteristic Name" value={charName} onChange={(e) => setCharName(e.target.value)} required />
          <div className="grid grid-cols-4 gap-2">
            <Input label="Nominal" type="number" step="0.0001" value={nominal} onChange={(e) => setNominal(e.target.value)} required />
            <Input label="Lower" type="number" step="0.0001" value={lowerLimit} onChange={(e) => setLowerLimit(e.target.value)} required />
            <Input label="Upper" type="number" step="0.0001" value={upperLimit} onChange={(e) => setUpperLimit(e.target.value)} required />
            <Input label="UOM" value={uom} onChange={(e) => setUom(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowPlanModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.createPlan.isPending}>Save Plan Revision</Button>
          </div>
        </form>
      </Modal>

      <Modal open={showGateModal} onClose={() => setShowGateModal(false)} title="Create Controlled Quality Gate">
        <form onSubmit={(e) => void handleCreateGate(e)} className="space-y-3">
          {errMsg && (
            <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Gate Code"
              placeholder="e.g. GATE-CMM-01"
              value={gateCode}
              onChange={(e) => setGateCode(e.target.value.toUpperCase())}
              required
            />
            <Input
              label="Gate Name"
              placeholder="e.g. Final CMM Gate"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Checkpoint Type</label>
            <select
              aria-label="Gate Checkpoint Type"
              value={gateCheckpointType}
              onChange={(e) => setGateCheckpointType(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
            >
              {CHECKPOINT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Inspection Plan</label>
            <select
              aria-label="Gate Inspection Plan"
              value={selectedGatePlanId}
              onChange={(e) => setGatePlanId(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
              required
            >
              <option value="">Select Inspection Plan...</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.planCode} (Rev {p.revisionNumber}) — {p.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
            <label className="flex items-center gap-2 font-medium text-[#1E1F22]">
              <input
                type="checkbox"
                checked={blocksNextPhase}
                onChange={(e) => setBlocksNextPhase(e.target.checked)}
              />
              Blocks Next Production Phase Until Approved
            </label>
            <label className="flex items-center gap-2 font-medium text-[#1E1F22]">
              <input
                type="checkbox"
                checked={requiresCalibrationCheck}
                onChange={(e) => setRequiresCalibrationCheck(e.target.checked)}
              />
              Require Valid Calibrated Measuring Equipment
            </label>
            <label className="flex items-center gap-2 font-medium text-[#1E1F22]">
              <input
                type="checkbox"
                checked={requiresCocOnPass}
                onChange={(e) => setRequiresCocOnPass(e.target.checked)}
              />
              Require Certificate of Conformance (COC) Before Dispatch Release
            </label>
          </div>
          <Input
            label="Description (Optional)"
            value={gateDescription}
            onChange={(e) => setGateDescription(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowGateModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.createGate.isPending}>
              Save Quality Gate
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
