import { useState } from 'react';
import { Download, Truck } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import {
  useQualityCertificatesQuery,
  useQualityFinishedGoodsEligibilityQuery,
  useQualityMutations,
} from '../hooks/useQuality';
import { qualityService } from '../services/quality.service';

export function QualityCertificatesPage() {
  const user = useAuthStore((s) => s.user);
  const canAuthorizeDispatch = hasAnyPermission(user, ['dispatch.notes.create', 'quality.certificates.issue']);

  const certsQuery = useQualityCertificatesQuery({ page: 1, limit: 30 });
  const fgQuery = useQualityFinishedGoodsEligibilityQuery();
  const mutations = useQualityMutations();

  const [dlError, setDlError] = useState<string | null>(null);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);
  const [dispatchTarget, setDispatchTarget] = useState<{
    workOrderId: string;
    workOrderNumber: string;
    partNumber: string;
    remainingQty: number;
    uom: string;
  } | null>(null);
  const [dispatchQtyInput, setDispatchQtyInput] = useState('');

  if (certsQuery.isLoading) return <LoadingState label="Loading Certificates of Conformance..." />;
  if (certsQuery.isError) return <ErrorState message={(certsQuery.error as Error)?.message || 'Failed to load COCs'} />;

  const certs = certsQuery.data?.data ?? [];
  const fgRows = fgQuery.data ?? [];

  async function handleAuthorizeDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!dispatchTarget) return;
    setDlError(null);
    setDispatchSuccess(null);
    const qty = Number(dispatchQtyInput);
    if (!Number.isFinite(qty) || qty <= 0) {
      setDlError('Dispatch quantity must be greater than 0.');
      return;
    }
    if (qty > dispatchTarget.remainingQty + 0.0005) {
      setDlError(
        `Requested dispatch (${qty}) exceeds available certified balance (${dispatchTarget.remainingQty} ${dispatchTarget.uom}).`,
      );
      return;
    }
    try {
      await mutations.authorizeDispatch.mutateAsync({
        workOrderId: dispatchTarget.workOrderId,
        dispatchQty: qty,
      });
      setDispatchSuccess(
        `Authorized dispatch of ${qty} ${dispatchTarget.uom} for ${dispatchTarget.workOrderNumber}.`,
      );
      setDispatchTarget(null);
    } catch (err) {
      setDlError((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Certificates of Conformance (COC) & Dispatch Gate"
        description="Official ISO 9001 conformance certificates issued strictly after Final QC passes, governing Finished Goods & Dispatch release."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Certificates' }]}
      />

      <QualityWorkspaceNav />

      {dlError && <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{dlError}</div>}
      {dispatchSuccess && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {dispatchSuccess}
        </div>
      )}

      <Card title="Issued Certificates of Conformance">
        {certs.length === 0 ? (
          <EmptyState title="No Certificates of Conformance issued yet" description="Issue a COC from an approved Final QC inspection." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">COC #</th>
                  <th className="py-2 pr-3 font-semibold">Revision</th>
                  <th className="py-2 pr-3 font-semibold">Certified Qty</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">PDF Download</th>
                </tr>
              </thead>
              <tbody>
                {certs.map((c) => (
                  <tr key={c.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-bold text-[#1E1F22]">{c.certificateNumber}</td>
                    <td className="py-2.5 pr-3">Rev {c.revisionNumber}</td>
                    <td className="py-2.5 pr-3 font-mono">{c.certifiedQty} {c.uom}</td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={c.status} /></td>
                    <td className="py-2.5">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Download className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          setDlError(null);
                          try {
                            await qualityService.downloadCertificatePdf(c.id, `${c.certificateNumber}_Rev${c.revisionNumber}`);
                          } catch (err) {
                            setDlError((err as Error).message);
                          }
                        }}
                      >
                        Download PDF
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Finished Goods & Dispatch Eligibility Gate">
        {fgRows.length === 0 ? (
          <EmptyState title="No lots released to Finished Goods yet" description="Final phase QC approval populates eligible lots here." />
        ) : (
          <div className="space-y-2 text-xs">
            {fgRows.map((row) => {
              const el = row.eligibility as {
                id: string;
                workOrderId: string;
                eligibleQty: string;
                dispatchedQty: string;
                status: string;
              };
              const remaining = Math.max(0, Number(el.eligibleQty) - Number(el.dispatchedQty));
              const uom = String(row.uom ?? 'NOS');
              return (
                <div key={el.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div>
                    <p className="font-bold text-[#1E1F22]">
                      {String(row.workOrderNumber)} — {String(row.partNumber)}
                    </p>
                    <p className="text-[#5C5F66]">
                      Inspection: {String(row.inspectionNumber)} • COC:{' '}
                      {row.certificateNumber ? String(row.certificateNumber) : 'Pending COC'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold">
                      Eligible: {el.eligibleQty} / Dispatched: {el.dispatchedQty} (Rem: {remaining.toFixed(3)} {uom})
                    </span>
                    <QualityStatusBadge status={el.status} />
                    {canAuthorizeDispatch && el.status === 'ELIGIBLE' && remaining > 0 && (
                      <Button
                        size="sm"
                        variant="primary"
                        leftIcon={<Truck className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setDlError(null);
                          setDispatchSuccess(null);
                          setDispatchTarget({
                            workOrderId: el.workOrderId,
                            workOrderNumber: String(row.workOrderNumber),
                            partNumber: String(row.partNumber),
                            remainingQty: remaining,
                            uom,
                          });
                          setDispatchQtyInput(String(remaining));
                        }}
                      >
                        Authorize Dispatch
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(dispatchTarget)}
        onClose={() => setDispatchTarget(null)}
        title={`Authorize Finished Goods Dispatch — ${dispatchTarget?.workOrderNumber ?? ''}`}
      >
        {dispatchTarget && (
          <form onSubmit={(e) => void handleAuthorizeDispatch(e)} className="space-y-4">
            {dlError && (
              <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{dlError}</div>
            )}
            <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs space-y-1">
              <p className="font-bold text-[#1E1F22]">
                {dispatchTarget.workOrderNumber} — {dispatchTarget.partNumber}
              </p>
              <p className="text-[#5C5F66]">
                Available QC-Certified Qty:{' '}
                <strong className="font-mono text-[#1E1F22]">
                  {dispatchTarget.remainingQty} {dispatchTarget.uom}
                </strong>
              </p>
            </div>
            <Input
              label={`Dispatch Quantity (${dispatchTarget.uom})`}
              type="number"
              min={0.001}
              max={dispatchTarget.remainingQty}
              step="0.001"
              value={dispatchQtyInput}
              onChange={(e) => setDispatchQtyInput(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDispatchTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={mutations.authorizeDispatch.isPending}>
                Confirm Dispatch Authorization
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
