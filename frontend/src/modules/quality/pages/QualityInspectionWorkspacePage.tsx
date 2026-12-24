import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, CheckCircle2, Send } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import {
  useQualityEquipmentQuery,
  useQualityInspectionDetailQuery,
  useQualityMutations,
} from '../hooks/useQuality';

export function QualityInspectionWorkspacePage() {
  const { inspectionId = '' } = useParams();
  const user = useAuthStore((s) => s.user);
  const canMeasure = hasAnyPermission(user, ['quality.inspections.create', 'quality.inspections.update']);
  const canSubmit = hasAnyPermission(user, ['quality.inspections.submit', 'quality.inspections.create']);
  const canApprove = hasPermission(user, 'quality.inspections.approve');
  const canIssueCoc = hasPermission(user, 'quality.certificates.issue');

  const detailQuery = useQualityInspectionDetailQuery(inspectionId);
  const equipQuery = useQualityEquipmentQuery({ page: 1, limit: 100 });
  const mutations = useQualityMutations();

  const [sampleValues, setSampleValues] = useState<Record<string, string>>({});
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>('');
  const [decision, setDecision] = useState<'PASS' | 'PARTIAL_ACCEPT' | 'REWORK' | 'FAIL' | 'SCRAP'>('PASS');
  const [acceptedQty, setAcceptedQty] = useState('');
  const [reworkQty, setReworkQty] = useState('0');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [reworkInstructions, setReworkInstructions] = useState('');
  const [rejectionReasonCode, setRejectionReasonCode] = useState('');
  const [rejectionReasonDescription, setRejectionReasonDescription] = useState('');
  const [ncrSeverity, setNcrSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [raiseNcrOnFail, setRaiseNcrOnFail] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  if (detailQuery.isLoading) return <LoadingState label="Loading inspection workspace..." />;
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        message={(detailQuery.error as Error)?.message || 'Failed to load inspection detail'}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const { inspection, workOrder, phase, measurements, disposition, reworkOrders, ncrs, certificates, evaluation } =
    detailQuery.data;
  const equipmentList = equipQuery.data?.data ?? [];
  const isEditable = ['PENDING', 'IN_PROGRESS'].includes(inspection.status);
  const inspectedNum = Number(inspection.inspectedQty);
  const dispAcceptedNum =
    decision === 'PASS'
      ? inspectedNum
      : decision === 'FAIL' || decision === 'SCRAP' || decision === 'REWORK'
        ? 0
        : Number(acceptedQty || 0);
  const dispReworkNum =
    decision === 'PASS' || decision === 'SCRAP'
      ? 0
      : decision === 'REWORK' && reworkQty === '0'
        ? inspectedNum
        : Number(reworkQty || 0);
  const dispRejectedNum =
    decision === 'PASS'
      ? 0
      : (decision === 'FAIL' || decision === 'SCRAP') && rejectedQty === '0' && dispReworkNum === 0
        ? inspectedNum
        : Number(rejectedQty || 0);
  const dispSum = Number((dispAcceptedNum + dispReworkNum + dispRejectedNum).toFixed(3));
  const dispBalanced = Math.abs(dispSum - inspectedNum) <= 0.001;

  function handleDecisionChange(next: typeof decision) {
    setDecision(next);
    if (next === 'PASS') {
      setAcceptedQty(inspection.inspectedQty);
      setReworkQty('0');
      setRejectedQty('0');
    } else if (next === 'REWORK') {
      setAcceptedQty('0');
      setReworkQty(inspection.inspectedQty);
      setRejectedQty('0');
    } else if (next === 'FAIL' || next === 'SCRAP') {
      setAcceptedQty('0');
      setReworkQty('0');
      setRejectedQty(inspection.inspectedQty);
    } else {
      setAcceptedQty('');
      setReworkQty('0');
      setRejectedQty('0');
    }
  }

  async function handleSaveMeasurements() {
    setActionError(null);
    setActionSuccess(null);
    try {
      const samples: Array<Record<string, unknown>> = [];
      for (const ch of inspection.characteristicsSnapshotJson) {
        const count = Math.max(1, ch.requiredSampleCount);
        for (let idx = 1; idx <= count; idx += 1) {
          const key = `${ch.sequenceNumber}-${idx}`;
          const existing = measurements.find(
            (m) => m.characteristicSequence === ch.sequenceNumber && m.sampleIndex === idx,
          );
          const raw =
            sampleValues[key] ??
            (ch.dataType === 'NUMERIC' ? existing?.measuredNumericValue ?? '' : existing?.measuredPass === false ? 'false' : existing?.measuredPass === true ? 'true' : '');
          if (raw === '') continue;
          samples.push({
            characteristicSequence: ch.sequenceNumber,
            sampleIndex: idx,
            measuredNumericValue: ch.dataType === 'NUMERIC' ? Number(raw) : null,
            measuredPass: ch.dataType === 'PASS_FAIL' ? raw === 'true' : null,
            equipmentId: selectedEquipmentId || null,
          });
        }
      }
      if (samples.length === 0) {
        setActionError('Enter at least one measurement value before saving.');
        return;
      }
      await mutations.recordMeasurements.mutateAsync({ inspectionId: inspection.id, samples });
      setActionSuccess('Measurements saved and evaluated by backend tolerance engine.');
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  async function handleSubmit() {
    setActionError(null);
    setActionSuccess(null);
    try {
      await mutations.submitInspection.mutateAsync({ inspectionId: inspection.id, remarks });
      setActionSuccess('Inspection submitted for independent disposition approval.');
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  async function handleApproveDisposition(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (!dispBalanced) {
      setActionError(
        `Accepted (${dispAcceptedNum}) + Rework (${dispReworkNum}) + Rejected (${dispRejectedNum}) = ${dispSum}, must equal Inspected Qty (${inspectedNum}).`,
      );
      return;
    }
    if (dispReworkNum > 0 && reworkInstructions.trim().length < 5) {
      setActionError('Rework instructions (min 5 characters) are required when routing units to rework.');
      return;
    }
    if (dispRejectedNum > 0 && (rejectionReasonCode.trim().length < 2 || rejectionReasonDescription.trim().length < 5)) {
      setActionError(
        'Rejection reason code (min 2 chars) and description (min 5 chars) are required when rejecting units.',
      );
      return;
    }

    try {
      await mutations.approveDisposition.mutateAsync({
        inspectionId: inspection.id,
        body: {
          decision,
          acceptedQty: dispAcceptedNum,
          reworkQty: dispReworkNum,
          rejectedQty: dispRejectedNum,
          reworkInstructions: dispReworkNum > 0 ? reworkInstructions.trim() : null,
          rejectionReasonCode: dispRejectedNum > 0 ? rejectionReasonCode.trim().toUpperCase() : null,
          rejectionReasonDescription: dispRejectedNum > 0 ? rejectionReasonDescription.trim() : null,
          raiseNcrOnFail: dispReworkNum > 0 || dispRejectedNum > 0 ? raiseNcrOnFail : false,
          ncrSeverity,
          remarks: remarks.trim() || null,
        },
      });
      setActionSuccess('Disposition approved and phase / finished goods gate updated atomically.');
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  async function handleIssueCoc() {
    setActionError(null);
    try {
      await mutations.issueCertificate.mutateAsync({ inspectionId: inspection.id });
      setActionSuccess('Certificate of Conformance issued.');
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Inspection ${inspection.inspectionNumber}`}
        description={`${inspection.checkpointType.replace(/_/g, ' ')} • Lot Qty: ${inspection.inspectedQty} ${workOrder?.uom ?? 'NOS'}`}
        breadcrumbs={[
          { label: 'Quality Control', to: ROUTES.QUALITY },
          { label: 'Inspections', to: ROUTES.QUALITY_INSPECTIONS },
          { label: inspection.inspectionNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <QualityStatusBadge status={inspection.status} />
            <QualityStatusBadge status={evaluation.autoEvaluationResult} />
          </div>
        }
      />

      <QualityWorkspaceNav />

      {actionError && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {actionSuccess}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Context & Traceability">
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Work Order</dt>
              <dd className="font-semibold text-[#1E1F22]">{workOrder?.workOrderNumber ?? 'Standalone'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Phase</dt>
              <dd className="font-semibold text-[#1E1F22]">
                {phase ? `Phase ${phase.phaseNumber}: ${phase.phaseName}` : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Shift / Prod Date</dt>
              <dd className="font-semibold text-[#1E1F22]">
                {inspection.shiftCodeSnapshot ?? 'Unassigned'} ({inspection.shiftProductionDate ?? 'N/A'})
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Lot / Batch #</dt>
              <dd className="font-semibold text-[#1E1F22]">{inspection.lotNumber ?? 'N/A'}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Quantity Balance">
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Inspected</dt>
              <dd className="font-mono font-bold text-[#1E1F22]">{inspection.inspectedQty}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Accepted</dt>
              <dd className="font-mono font-bold text-emerald-700">{inspection.acceptedQty}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Rework Isolated</dt>
              <dd className="font-mono font-bold text-amber-700">{inspection.reworkQty}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#5C5F66]">Rejected / Scrap</dt>
              <dd className="font-mono font-bold text-rose-700">{inspection.rejectedQty}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Linked Downstream Records">
          <div className="space-y-2 text-xs">
            {ncrs.map((n) => (
              <Link
                key={n.id}
                to={ROUTES.qualityNcrDetail(n.id)}
                className="block rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-medium text-rose-800"
              >
                NCR {n.ncrNumber} ({n.status})
              </Link>
            ))}
            {reworkOrders.map((r) => (
              <Link
                key={r.id}
                to={ROUTES.QUALITY_REWORK}
                className="block rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-medium text-amber-800"
              >
                Rework {r.reworkNumber} • {r.reworkQty} units ({r.status})
              </Link>
            ))}
            {certificates.map((c) => (
              <div
                key={c.id}
                className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-800"
              >
                COC {c.certificateNumber} Rev {c.revisionNumber} ({c.status})
              </div>
            ))}
            {canIssueCoc &&
              ['PASSED', 'PARTIALLY_ACCEPTED'].includes(inspection.status) &&
              certificates.length === 0 && (
                <Button size="sm" variant="primary" leftIcon={<Award className="h-3.5 w-3.5" />} onClick={() => void handleIssueCoc()}>
                  Issue Certificate of Conformance (COC)
                </Button>
              )}
          </div>
        </Card>
      </div>

      <Card
        title="Characteristics & Sample Measurements"
        subtitle="Backend compares every sample against frozen limits and blocks uncalibrated instruments"
        actions={
          isEditable && (
            <select
              aria-label="Measuring Equipment"
              value={selectedEquipmentId}
              onChange={(e) => setSelectedEquipmentId(e.target.value)}
              className="h-8 rounded border border-[#E5E2DA] bg-white px-2.5 text-xs"
            >
              <option value="">Select Calibrated Instrument...</option>
              {equipmentList.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.equipmentCode} — {eq.equipmentName} ({eq.status})
                </option>
              ))}
            </select>
          )
        }
      >
        {inspection.characteristicsSnapshotJson.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">
            Attribute / Visual gate inspection (no parametric dimensions attached). Ready to submit for disposition.
          </p>
        ) : (
          <div className="space-y-3">
            {inspection.characteristicsSnapshotJson.map((ch) => (
              <div key={ch.sequenceNumber} className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#1E1F22]">
                      #{ch.sequenceNumber} {ch.characteristicName} ({ch.criticality})
                    </p>
                    <p className="text-[11px] text-[#5C5F66]">
                      {ch.dataType === 'NUMERIC'
                        ? `Tolerance: ${ch.lowerLimit} .. ${ch.upperLimit} ${ch.uom ?? ''} (Nominal ${ch.nominalValue ?? '—'})`
                        : ch.specificationText ?? 'Pass / Fail Visual'}
                    </p>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {Array.from({ length: Math.max(1, ch.requiredSampleCount) }).map((_, i) => {
                    const idx = i + 1;
                    const key = `${ch.sequenceNumber}-${idx}`;
                    const stored = measurements.find(
                      (m) => m.characteristicSequence === ch.sequenceNumber && m.sampleIndex === idx,
                    );
                    const val =
                      sampleValues[key] ??
                      (ch.dataType === 'NUMERIC'
                        ? stored?.measuredNumericValue ?? ''
                        : stored?.measuredPass === true
                          ? 'true'
                          : stored?.measuredPass === false
                            ? 'false'
                            : '');

                    return (
                      <div key={key} className="rounded border border-[#E5E2DA] bg-white p-2 text-xs">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="font-semibold text-[#5C5F66]">Sample #{idx}</span>
                          {stored && (
                            <span className={stored.isWithinTolerance ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
                              {stored.isWithinTolerance ? 'PASS' : 'OUT OF TOLERANCE'}
                            </span>
                          )}
                        </div>
                        {isEditable && canMeasure ? (
                          ch.dataType === 'NUMERIC' ? (
                            <input
                              type="number"
                              step="0.0001"
                              placeholder="Enter reading"
                              value={val}
                              onChange={(e) => setSampleValues((prev) => ({ ...prev, [key]: e.target.value }))}
                              className="h-8 w-full rounded border border-[#E5E2DA] px-2 text-xs"
                            />
                          ) : (
                            <select
                              value={val}
                              onChange={(e) => setSampleValues((prev) => ({ ...prev, [key]: e.target.value }))}
                              className="h-8 w-full rounded border border-[#E5E2DA] bg-white px-2 text-xs"
                            >
                              <option value="">Select...</option>
                              <option value="true">PASS</option>
                              <option value="false">FAIL</option>
                            </select>
                          )
                        ) : (
                          <p className="font-mono text-xs text-[#1E1F22]">{val || '—'}</p>
                        )}
                        {stored?.equipmentCodeSnapshot && (
                          <p className="mt-1 text-[10px] text-[#5C5F66]">
                            Gauge: {stored.equipmentCodeSnapshot}
                            {stored.calibrationDueDateSnapshot ? ` (Cal due ${stored.calibrationDueDateSnapshot})` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {isEditable && (
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {canMeasure && inspection.characteristicsSnapshotJson.length > 0 && (
              <Button
                variant="secondary"
                onClick={() => void handleSaveMeasurements()}
                isLoading={mutations.recordMeasurements.isPending}
              >
                Save & Evaluate Measurements
              </Button>
            )}
            {canSubmit && (
              <Button
                variant="primary"
                leftIcon={<Send className="h-3.5 w-3.5" />}
                onClick={() => void handleSubmit()}
                isLoading={mutations.submitInspection.isPending}
              >
                Submit for QC Disposition
              </Button>
            )}
          </div>
        )}
      </Card>

      {inspection.status === 'SUBMITTED' && canApprove && !disposition && (
        <Card
          title="Quality Disposition & Phase Release Approval"
          subtitle="Requires independent Quality Approver (creator, measurer, or submitter cannot self-approve). Releases strictly accepted qty."
        >
          {user &&
          (inspection.inspectorUserId === user.id ||
            inspection.submittedByUserId === user.id ||
            measurements.some((m) => m.measuredByUserId === user.id)) ? (
            <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              Segregation of Duties Blocked: You created, measured, or submitted this inspection and cannot self-approve it.
            </div>
          ) : (
            <form onSubmit={(e) => void handleApproveDisposition(e)} className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Decision</label>
                <select
                  aria-label="Disposition Decision"
                  value={decision}
                  onChange={(e) => handleDecisionChange(e.target.value as typeof decision)}
                  className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
                >
                  <option value="PASS">PASS (Release Full Lot)</option>
                  <option value="PARTIAL_ACCEPT">PARTIAL ACCEPT (Split Qty)</option>
                  <option value="REWORK">REWORK (Hold for Rework)</option>
                  <option value="FAIL">FAIL (Block & Raise NCR)</option>
                  <option value="SCRAP">SCRAP</option>
                </select>
              </div>
              <Input
                label="Accepted Qty"
                type="number"
                min={0}
                step="0.001"
                value={
                  decision === 'PASS'
                    ? inspection.inspectedQty
                    : decision === 'FAIL' || decision === 'SCRAP' || decision === 'REWORK'
                      ? '0'
                      : acceptedQty
                }
                onChange={(e) => setAcceptedQty(e.target.value)}
                disabled={decision !== 'PARTIAL_ACCEPT'}
              />
              <Input
                label="Rework Qty"
                type="number"
                min={0}
                step="0.001"
                value={decision === 'REWORK' && reworkQty === '0' ? inspection.inspectedQty : reworkQty}
                onChange={(e) => setReworkQty(e.target.value)}
                disabled={decision === 'PASS' || decision === 'SCRAP'}
              />
              <Input
                label="Rejected / Scrap Qty"
                type="number"
                min={0}
                step="0.001"
                value={
                  (decision === 'FAIL' || decision === 'SCRAP') && rejectedQty === '0' && dispReworkNum === 0
                    ? inspection.inspectedQty
                    : rejectedQty
                }
                onChange={(e) => setRejectedQty(e.target.value)}
                disabled={decision === 'PASS'}
              />

              <div className="md:col-span-4 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  Reconciliation: <strong>{dispSum}</strong> / <strong>{inspectedNum}</strong> ({workOrder?.uom ?? 'NOS'})
                </span>
                <span className={dispBalanced ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
                  {dispBalanced ? 'Quantities Reconciled' : 'Sum must equal Inspected Qty'}
                </span>
              </div>

              {dispReworkNum > 0 && (
                <div className="md:col-span-4">
                  <Input
                    label="Rework Instructions (Required)"
                    placeholder="Specify rework operation, parameters, and tolerance targets..."
                    value={reworkInstructions}
                    onChange={(e) => setReworkInstructions(e.target.value)}
                    required
                  />
                </div>
              )}

              {dispRejectedNum > 0 && (
                <>
                  <Input
                    label="Rejection Reason Code (Required)"
                    placeholder="e.g. OVERSIZE_BORE"
                    value={rejectionReasonCode}
                    onChange={(e) => setRejectionReasonCode(e.target.value.toUpperCase())}
                    required
                  />
                  <div className="md:col-span-3">
                    <Input
                      label="Rejection Reason Description (Required)"
                      placeholder="Describe non-conformance details..."
                      value={rejectionReasonDescription}
                      onChange={(e) => setRejectionReasonDescription(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}

              {(dispReworkNum > 0 || dispRejectedNum > 0 || decision === 'FAIL' || decision === 'SCRAP') && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">NCR Severity</label>
                    <select
                      aria-label="NCR Severity"
                      value={ncrSeverity}
                      onChange={(e) => setNcrSeverity(e.target.value as typeof ncrSeverity)}
                      className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="CRITICAL">CRITICAL</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
                      <input
                        type="checkbox"
                        checked={raiseNcrOnFail}
                        onChange={(e) => setRaiseNcrOnFail(e.target.checked)}
                      />
                      Auto-raise NCR on Rework / Rejection
                    </label>
                  </div>
                </>
              )}

              <div className="md:col-span-3">
                <Input
                  label="Disposition Remarks"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  isLoading={mutations.approveDisposition.isPending}
                >
                  Approve Disposition
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
