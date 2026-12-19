import { useState } from 'react';
import { Plus } from 'lucide-react';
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
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (plansQuery.isLoading || gatesQuery.isLoading) {
    return <LoadingState label="Loading Quality Gates and Inspection Plans..." />;
  }
  if (plansQuery.isError || gatesQuery.isError) {
    return <ErrorState message="Failed to load quality plans/gates" />;
  }

  const plans = plansQuery.data?.data ?? [];
  const gates = gatesQuery.data?.data ?? [];

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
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
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowPlanModal(true)}>
              New Inspection Plan Revision
            </Button>
          )
        }
      />

      <QualityWorkspaceNav />

      {errMsg && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{errMsg}</div>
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
                    Plan: {g.planCode} Rev {g.planRevision} • Blocks Next Phase: {g.blocksNextPhase ? 'Yes' : 'No'} • Requires COC: {g.requiresCocOnPass ? 'Yes' : 'No'}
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
              <option value="IN_PROCESS_PHASE">In-Process Phase</option>
              <option value="FIRST_PIECE">First Piece</option>
              <option value="FINAL_CMM">Final CMM</option>
              <option value="INCOMING_RAW_MATERIAL">Incoming Raw Material</option>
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
    </div>
  );
}
