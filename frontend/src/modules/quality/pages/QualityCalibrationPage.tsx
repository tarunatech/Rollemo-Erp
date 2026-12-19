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
import {
  useQualityEquipmentQuery,
  useQualityImpactReviewsQuery,
  useQualityMutations,
} from '../hooks/useQuality';

export function QualityCalibrationPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasPermission(user, 'quality.calibration.manage');
  const eqQuery = useQualityEquipmentQuery({ page: 1, limit: 50 });
  const impactQuery = useQualityImpactReviewsQuery();
  const mutations = useQualityMutations();

  const [showCreate, setShowCreate] = useState(false);
  const [equipmentCode, setEquipmentCode] = useState('CMM-01');
  const [equipmentName, setEquipmentName] = useState('Bridge CMM Zeiss Contura');
  const [category, setCategory] = useState('BRIDGE_CMM');
  const [lastCalDate, setLastCalDate] = useState('2026-01-01');
  const [nextDueDate, setNextDueDate] = useState('2027-01-01');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (eqQuery.isLoading) return <LoadingState label="Loading Measuring Equipment Calibration Register..." />;
  if (eqQuery.isError) return <ErrorState message={(eqQuery.error as Error)?.message || 'Failed to load equipment'} />;

  const items = eqQuery.data?.data ?? [];
  const impacts = impactQuery.data ?? [];

  async function handleCreateEquipment(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await mutations.createEquipment.mutateAsync({
        equipmentCode,
        equipmentName,
        category,
        lastCalibrationDate: lastCalDate,
        nextDueDate,
        calibrationFrequencyDays: 365,
      });
      setShowCreate(false);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Metrology & Calibration Register"
        description="Bridge CMM, FARO Arm, Air Gauges, Bore Gauges, and Micrometers. Overdue or out-of-tolerance instruments are automatically blocked from inspections."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Calibration' }]}
        actions={
          canManage && (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreate(true)}>
              Register Measuring Equipment
            </Button>
          )
        }
      />

      <QualityWorkspaceNav />

      {errMsg && <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{errMsg}</div>}

      <Card title="Calibrated Measuring Equipment">
        {items.length === 0 ? (
          <EmptyState title="No measuring equipment registered" description="Register Bridge CMM, FARO Arm, Air Gauges, Bore Gauges, or Micrometers." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">Code</th>
                  <th className="py-2 pr-3 font-semibold">Instrument</th>
                  <th className="py-2 pr-3 font-semibold">Category</th>
                  <th className="py-2 pr-3 font-semibold">Last / Next Due</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Governance</th>
                </tr>
              </thead>
              <tbody>
                {items.map((eq) => (
                  <tr key={eq.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-bold text-[#1E1F22]">{eq.equipmentCode}</td>
                    <td className="py-2.5 pr-3">{eq.equipmentName}</td>
                    <td className="py-2.5 pr-3 text-[#5C5F66]">{eq.category.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {eq.lastCalibrationDate ?? '—'} → {eq.nextDueDate ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={eq.status} /></td>
                    <td className="py-2.5">
                      {canManage && eq.status === 'ACTIVE' && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            void mutations.flagEquipmentStatus.mutateAsync({
                              equipmentId: eq.id,
                              body: {
                                status: 'OUT_OF_TOLERANCE',
                                reason: 'Flagged out of tolerance during verification check',
                                impactLookbackDays: 30,
                              },
                            })
                          }
                        >
                          Flag Out-of-Tolerance
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Out-of-Tolerance Calibration Impact Reviews" subtitle="Historical inspections traced when equipment goes out of calibration (original readings preserved)">
        {impacts.length === 0 ? (
          <EmptyState title="No calibration impact alerts" description="Automatic impact trace entries appear here when an instrument fails calibration." />
        ) : (
          <div className="space-y-2.5 text-xs">
            {impacts.map((imp) => (
              <div key={imp.review.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 p-3">
                <div>
                  <p className="font-bold text-[#1E1F22]">
                    {imp.equipmentCode} → Inspection {imp.inspectionNumber} ({imp.inspectionStatus})
                  </p>
                  <p className="text-[#5C5F66]">{imp.review.impactSummary}</p>
                </div>
                <div className="flex items-center gap-2">
                  <QualityStatusBadge status={imp.review.status} />
                  {canManage && imp.review.status === 'PENDING_REVIEW' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void mutations.resolveImpactReview.mutateAsync({
                          impactReviewId: imp.review.id,
                          body: { status: 'CONTAINED', resolutionNotes: 'Affected lot contained and verified' },
                        })
                      }
                    >
                      Mark Contained
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Register Measuring Equipment">
        <form onSubmit={(e) => void handleCreateEquipment(e)} className="space-y-3">
          <Input label="Equipment Code" value={equipmentCode} onChange={(e) => setEquipmentCode(e.target.value)} required />
          <Input label="Equipment Name" value={equipmentName} onChange={(e) => setEquipmentName(e.target.value)} required />
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs">
              <option value="BRIDGE_CMM">Bridge CMM</option>
              <option value="FARO_ARM">FARO Arm</option>
              <option value="AIR_GAUGE">Air Gauge</option>
              <option value="BORE_GAUGE">Bore Gauge</option>
              <option value="MICROMETER">Micrometer</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Last Calibration" type="date" value={lastCalDate} onChange={(e) => setLastCalDate(e.target.value)} required />
            <Input label="Next Due Date" type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.createEquipment.isPending}>Register Equipment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
