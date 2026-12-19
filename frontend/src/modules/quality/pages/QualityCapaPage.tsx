import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityCapasQuery, useQualityMutations } from '../hooks/useQuality';

export function QualityCapaPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasPermission(user, 'quality.capa.manage');
  const query = useQualityCapasQuery({ page: 1, limit: 30 });
  const mutations = useQualityMutations();

  if (query.isLoading) return <LoadingState label="Loading CAPA tracker..." />;
  if (query.isError) return <ErrorState message={(query.error as Error)?.message || 'Failed to load CAPAs'} />;

  const items = query.data?.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Corrective & Preventive Actions (CAPA)"
        description="Track root-cause actions and verify effectiveness prior to closing linked NCRs."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'CAPA' }]}
      />

      <QualityWorkspaceNav />

      <Card title="CAPA Register">
        {items.length === 0 ? (
          <EmptyState title="No CAPA records found" description="Create CAPA actions inside an open Non-Conformance Report." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">CAPA #</th>
                  <th className="py-2 pr-3 font-semibold">Linked NCR</th>
                  <th className="py-2 pr-3 font-semibold">Type & Title</th>
                  <th className="py-2 pr-3 font-semibold">Target Date</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-semibold text-[#1E1F22]">{c.capaNumber}</td>
                    <td className="py-2.5 pr-3">
                      <Link to={ROUTES.qualityNcrDetail(c.ncrId)} className="underline decoration-[#F5B800]">
                        {c.ncrNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-[#1E1F22]">[{c.capaType}] {c.title}</span>
                      <span className="block text-[11px] text-[#5C5F66]">{c.actionPlan}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{c.targetDate}</td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={c.status} /></td>
                    <td className="py-2.5 flex gap-1.5">
                      {canManage && c.status === 'OPEN' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void mutations.completeCapa.mutateAsync({
                              capaId: c.id,
                              implementationNotes: 'Implementation completed',
                            })
                          }
                        >
                          Complete
                        </Button>
                      )}
                      {canManage && c.status === 'PENDING_VERIFICATION' && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            void mutations.verifyCapa.mutateAsync({
                              capaId: c.id,
                              effectivenessResult: 'EFFECTIVE',
                              verificationNotes: 'Effectiveness confirmed',
                            })
                          }
                        >
                          Verify Effective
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
    </div>
  );
}
