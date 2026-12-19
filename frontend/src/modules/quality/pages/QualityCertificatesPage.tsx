import { useState } from 'react';
import { Download } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityCertificatesQuery } from '../hooks/useQuality';
import { qualityService } from '../services/quality.service';
import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';

export function QualityCertificatesPage() {
  const certsQuery = useQualityCertificatesQuery({ page: 1, limit: 30 });
  const fgQuery = useQuery({
    queryKey: QUERY_KEYS.quality.finishedGoodsEligibility(),
    queryFn: () => qualityService.listFinishedGoodsEligibility(),
  });
  const [dlError, setDlError] = useState<string | null>(null);

  if (certsQuery.isLoading) return <LoadingState label="Loading Certificates of Conformance..." />;
  if (certsQuery.isError) return <ErrorState message={(certsQuery.error as Error)?.message || 'Failed to load COCs'} />;

  const certs = certsQuery.data?.data ?? [];
  const fgRows = fgQuery.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Certificates of Conformance (COC) & Dispatch Gate"
        description="Official ISO 9001 conformance certificates issued strictly after Final QC passes, governing Finished Goods & Dispatch release."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Certificates' }]}
      />

      <QualityWorkspaceNav />

      {dlError && <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{dlError}</div>}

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
              const el = row.eligibility as { id: string; eligibleQty: string; dispatchedQty: string; status: string };
              return (
                <div key={el.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div>
                    <p className="font-bold text-[#1E1F22]">
                      {String(row.workOrderNumber)} — {String(row.partNumber)}
                    </p>
                    <p className="text-[#5C5F66]">
                      Inspection: {String(row.inspectionNumber)} • COC: {row.certificateNumber ? String(row.certificateNumber) : 'Pending COC'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold">
                      Eligible: {el.eligibleQty} / Dispatched: {el.dispatchedQty}
                    </span>
                    <QualityStatusBadge status={el.status} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
