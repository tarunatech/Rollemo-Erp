import { useState } from 'react';
import { ClipboardCheck, History, Plus } from 'lucide-react';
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
  useQualityEquipmentDetailQuery,
  useQualityEquipmentQuery,
  useQualityImpactReviewsQuery,
  useQualityMutations,
} from '../hooks/useQuality';
import type { CalibrationImpactReviewRow, MeasuringEquipmentRecord } from '../types/quality.types';

export function QualityCalibrationPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasPermission(user, 'quality.calibration.manage');
  const canReadEvidence = hasPermission(user, 'documents.files.read');
  const eqQuery = useQualityEquipmentQuery({ page: 1, limit: 50 });
  const impactQuery = useQualityImpactReviewsQuery();
  const mutations = useQualityMutations();

  const [showCreate, setShowCreate] = useState(false);
  const [equipmentCode, setEquipmentCode] = useState('CMM-01');
  const [equipmentName, setEquipmentName] = useState('Bridge CMM Zeiss Contura');
  const [category, setCategory] = useState('BRIDGE_CMM');
  const [lastCalDate, setLastCalDate] = useState('2026-01-01');
  const [nextDueDate, setNextDueDate] = useState('2027-01-01');

  const [calibTargetEq, setCalibTargetEq] = useState<MeasuringEquipmentRecord | null>(null);
  const [calibDate, setCalibDate] = useState('');
  const [calibNextDueDate, setCalibNextDueDate] = useState('');
  const [calibResult, setCalibResult] = useState<'PASS' | 'FAIL' | 'LIMITED'>('PASS');
  const [calibCertNo, setCalibCertNo] = useState('');
  const [calibPerformedBy, setCalibPerformedBy] = useState('');
  const [calibAgency, setCalibAgency] = useState('');
  const [calibAsFound, setCalibAsFound] = useState('');
  const [calibAsLeft, setCalibAsLeft] = useState('');
  const [calibRemarks, setCalibRemarks] = useState('');

  const [historyEqId, setHistoryEqId] = useState('');
  const detailQuery = useQualityEquipmentDetailQuery(historyEqId);

  const [flagTargetEq, setFlagTargetEq] = useState<MeasuringEquipmentRecord | null>(null);
  const [flagStatusValue, setFlagStatusValue] = useState<'OUT_OF_TOLERANCE' | 'OVERDUE' | 'INACTIVE'>(
    'OUT_OF_TOLERANCE',
  );
  const [flagReason, setFlagReason] = useState('');
  const [flagLookbackDays, setFlagLookbackDays] = useState('30');

  const [resolveTargetReview, setResolveTargetReview] = useState<CalibrationImpactReviewRow | null>(null);
  const [resolveStatus, setResolveStatus] = useState<'CONTAINED' | 'REINSPECTED' | 'CLEARED'>('CONTAINED');
  const [resolveNotes, setResolveNotes] = useState('');

  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (eqQuery.isLoading) return <LoadingState label="Loading Measuring Equipment Calibration Register..." />;
  if (eqQuery.isError) return <ErrorState message={(eqQuery.error as Error)?.message || 'Failed to load equipment'} />;

  const items = eqQuery.data?.data ?? [];
  const impacts = impactQuery.data ?? [];

  async function handleCreateEquipment(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setSuccessMsg(null);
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
      setSuccessMsg(`Equipment ${equipmentCode} registered.`);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  async function handleRecordCalibration(e: React.FormEvent) {
    e.preventDefault();
    if (!calibTargetEq) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (!calibDate || !calibNextDueDate || calibNextDueDate < calibDate) {
      setErrMsg('Next calibration due date must be on or after the calibration date.');
      return;
    }
    if (calibCertNo.trim().length < 2) {
      setErrMsg('Calibration certificate number must be at least 2 characters.');
      return;
    }
    try {
      await mutations.recordCalibration.mutateAsync({
        equipmentId: calibTargetEq.id,
        body: {
          calibrationDate: calibDate,
          nextDueDate: calibNextDueDate,
          calibrationResult: calibResult,
          certificateNumber: calibCertNo.trim(),
          performedByName: calibPerformedBy.trim() || null,
          agencyName: calibAgency.trim() || null,
          asFoundDeviation: calibAsFound.trim() || null,
          asLeftDeviation: calibAsLeft.trim() || null,
          remarks: calibRemarks.trim() || null,
        },
      });
      setSuccessMsg(`Calibration ${calibCertNo.trim()} recorded for ${calibTargetEq.equipmentCode}.`);
      setCalibTargetEq(null);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  async function handleFlagStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!flagTargetEq) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (flagReason.trim().length < 5) {
      setErrMsg('Provide a clear reason (at least 5 characters) when flagging equipment.');
      return;
    }
    const lookbackNum = Number(flagLookbackDays);
    if (!Number.isInteger(lookbackNum) || lookbackNum < 1 || lookbackNum > 365) {
      setErrMsg('Impact lookback days must be an integer between 1 and 365.');
      return;
    }
    try {
      await mutations.flagEquipmentStatus.mutateAsync({
        equipmentId: flagTargetEq.id,
        body: {
          status: flagStatusValue,
          reason: flagReason.trim(),
          impactLookbackDays: lookbackNum,
        },
      });
      setSuccessMsg(`${flagTargetEq.equipmentCode} marked ${flagStatusValue}.`);
      setFlagTargetEq(null);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  async function handleResolveImpact(e: React.FormEvent) {
    e.preventDefault();
    if (!resolveTargetReview) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (resolveNotes.trim().length < 5) {
      setErrMsg('Resolution notes must be at least 5 characters.');
      return;
    }
    try {
      await mutations.resolveImpactReview.mutateAsync({
        impactReviewId: resolveTargetReview.review.id,
        body: {
          status: resolveStatus,
          resolutionNotes: resolveNotes.trim(),
        },
      });
      setSuccessMsg(
        `Impact review for ${resolveTargetReview.equipmentCode} / ${resolveTargetReview.inspectionNumber} resolved as ${resolveStatus}.`,
      );
      setResolveTargetReview(null);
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
      {successMsg && <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{successMsg}</div>}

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
                  <th className="py-2 font-semibold">Governance & History</th>
                </tr>
              </thead>
              <tbody>
                {items.map((eq) => (
                  <tr key={eq.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-bold text-[#1E1F22]">{eq.equipmentCode}</td>
                    <td className="py-2.5 pr-3">
                      <span>{eq.equipmentName}</span>
                      {eq.certificateNumber && (
                        <span className="block text-[11px] text-[#5C5F66]">
                          Cert: {eq.certificateNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[#5C5F66]">{eq.category.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {eq.lastCalibrationDate ?? '—'} → {eq.nextDueDate ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={eq.status} /></td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<History className="h-3.5 w-3.5" />}
                          onClick={() => setHistoryEqId(eq.id)}
                        >
                          History
                        </Button>
                        {canManage && (
                          <Button
                            size="sm"
                            variant="secondary"
                            leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setErrMsg(null);
                              setCalibTargetEq(eq);
                              setCalibDate('');
                              setCalibNextDueDate('');
                              setCalibResult('PASS');
                              setCalibCertNo('');
                              setCalibPerformedBy('');
                              setCalibAgency(eq.calibrationAgency ?? '');
                              setCalibAsFound('');
                              setCalibAsLeft('');
                              setCalibRemarks('');
                            }}
                          >
                            Record Calibration
                          </Button>
                        )}
                        {canManage && eq.status === 'ACTIVE' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setErrMsg(null);
                              setFlagTargetEq(eq);
                              setFlagStatusValue('OUT_OF_TOLERANCE');
                              setFlagReason('');
                              setFlagLookbackDays('30');
                            }}
                          >
                            Flag Status
                          </Button>
                        )}
                      </div>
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
                  {imp.review.resolutionNotes && (
                    <p className="mt-1 text-[11px] font-medium text-[#1E1F22]">
                      Resolution Notes: {imp.review.resolutionNotes}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <QualityStatusBadge status={imp.review.status} />
                  {canManage && imp.review.status === 'PENDING_REVIEW' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setErrMsg(null);
                        setResolveTargetReview(imp);
                        setResolveStatus('CONTAINED');
                        setResolveNotes('');
                      }}
                    >
                      Resolve Review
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

      <Modal
        open={Boolean(calibTargetEq)}
        onClose={() => setCalibTargetEq(null)}
        title={`Record Calibration — ${calibTargetEq?.equipmentCode ?? ''}`}
      >
        <form onSubmit={(e) => void handleRecordCalibration(e)} className="space-y-3">
          {errMsg && <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Calibration Date" type="date" value={calibDate} onChange={(e) => setCalibDate(e.target.value)} required />
            <Input label="Next Due Date" type="date" value={calibNextDueDate} onChange={(e) => setCalibNextDueDate(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Calibration Result</label>
              <select
                aria-label="Calibration Result"
                value={calibResult}
                onChange={(e) => setCalibResult(e.target.value as typeof calibResult)}
                className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
              >
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL (Triggers Out-of-Tolerance Impact Trace)</option>
                <option value="LIMITED">LIMITED</option>
              </select>
            </div>
            <Input label="Certificate Number" value={calibCertNo} onChange={(e) => setCalibCertNo(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Performed By" value={calibPerformedBy} onChange={(e) => setCalibPerformedBy(e.target.value)} />
            <Input label="Calibration Agency" value={calibAgency} onChange={(e) => setCalibAgency(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="As-Found Deviation" value={calibAsFound} onChange={(e) => setCalibAsFound(e.target.value)} />
            <Input label="As-Left Deviation" value={calibAsLeft} onChange={(e) => setCalibAsLeft(e.target.value)} />
          </div>
          <Input label="Remarks" value={calibRemarks} onChange={(e) => setCalibRemarks(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCalibTargetEq(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.recordCalibration.isPending}>
              Save Calibration Record
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(flagTargetEq)}
        onClose={() => setFlagTargetEq(null)}
        title={`Flag Equipment Status — ${flagTargetEq?.equipmentCode ?? ''}`}
      >
        <form onSubmit={(e) => void handleFlagStatus(e)} className="space-y-3">
          {errMsg && <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Target Status</label>
              <select
                aria-label="Flag Target Status"
                value={flagStatusValue}
                onChange={(e) => setFlagStatusValue(e.target.value as typeof flagStatusValue)}
                className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
              >
                <option value="OUT_OF_TOLERANCE">OUT OF TOLERANCE</option>
                <option value="OVERDUE">OVERDUE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>
            <Input
              label="Impact Lookback Days"
              type="number"
              min={1}
              max={365}
              value={flagLookbackDays}
              onChange={(e) => setFlagLookbackDays(e.target.value)}
              required
            />
          </div>
          <Input
            label="Reason (Required, min 5 characters)"
            value={flagReason}
            onChange={(e) => setFlagReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFlagTargetEq(null)}>Cancel</Button>
            <Button type="submit" variant="danger" isLoading={mutations.flagEquipmentStatus.isPending}>
              Confirm Flag Status
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resolveTargetReview)}
        onClose={() => setResolveTargetReview(null)}
        title={`Resolve Calibration Impact — ${resolveTargetReview?.equipmentCode ?? ''}`}
      >
        <form onSubmit={(e) => void handleResolveImpact(e)} className="space-y-3">
          {errMsg && <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>}
          <p className="text-xs text-[#5C5F66]">{resolveTargetReview?.review.impactSummary}</p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Resolution Outcome</label>
            <select
              aria-label="Impact Review Outcome"
              value={resolveStatus}
              onChange={(e) => setResolveStatus(e.target.value as typeof resolveStatus)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
            >
              <option value="CONTAINED">CONTAINED (Quarantined / Lot Contained)</option>
              <option value="REINSPECTED">REINSPECTED (Re-verified with Calibrated Gauge)</option>
              <option value="CLEARED">CLEARED (Impact Cleared — Released Without Rework)</option>
            </select>
          </div>
          <Input
            label="Resolution Notes (Required, min 5 characters)"
            value={resolveNotes}
            onChange={(e) => setResolveNotes(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResolveTargetReview(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.resolveImpactReview.isPending}>
              Submit Resolution
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyEqId)}
        onClose={() => setHistoryEqId('')}
        title={`Calibration Certificate History — ${detailQuery.data?.equipment.equipmentCode ?? 'Loading...'}`}
      >
        {detailQuery.isLoading ? (
          <LoadingState label="Loading calibration history..." />
        ) : detailQuery.isError || !detailQuery.data ? (
          <ErrorState message={(detailQuery.error as Error)?.message || 'Failed to load equipment history'} />
        ) : (
          <div className="space-y-3 text-xs max-h-[65vh] overflow-y-auto">
            <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
              <p className="font-bold text-[#1E1F22]">
                {detailQuery.data.equipment.equipmentName} ({detailQuery.data.equipment.category.replace(/_/g, ' ')})
              </p>
              <p className="text-[#5C5F66]">
                Accuracy: {detailQuery.data.equipment.accuracySpecification ?? 'Standard'} • Location:{' '}
                {detailQuery.data.equipment.locationDescription ?? 'Unassigned'}
              </p>
            </div>
            {detailQuery.data.calibrationHistory.length === 0 ? (
              <EmptyState title="No calibration records logged" description="Use Record Calibration to log certificate events." />
            ) : (
              <div className="space-y-2">
                {detailQuery.data.calibrationHistory.map((rec) => (
                  <div key={rec.id} className="rounded border border-[#E5E2DA] bg-white p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#1E1F22]">
                        Cert {rec.certificateNumber} ({rec.calibrationDate} → Due {rec.nextDueDate})
                      </span>
                      <QualityStatusBadge status={rec.calibrationResult === 'PASS' ? 'PASSED' : rec.calibrationResult === 'FAIL' ? 'OUT_OF_TOLERANCE' : 'CALIBRATION_DUE'} />
                    </div>
                    <p className="mt-1 text-[11px] text-[#5C5F66]">
                      {rec.agencyName ? `Agency: ${rec.agencyName}` : 'Internal'}
                      {rec.performedByName ? ` • By: ${rec.performedByName}` : ''}
                      {canReadEvidence ? ` • Audit Cert Ref: ${rec.certificateNumber}` : ''}
                    </p>
                    {(rec.asFoundDeviation || rec.asLeftDeviation || rec.remarks) && (
                      <p className="mt-1 text-[11px] text-[#1E1F22]">
                        As-Found: {rec.asFoundDeviation ?? '—'} | As-Left: {rec.asLeftDeviation ?? '—'}
                        {rec.remarks ? ` | ${rec.remarks}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
