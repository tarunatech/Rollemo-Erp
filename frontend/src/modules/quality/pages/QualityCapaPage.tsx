import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityCapasQuery, useQualityMutations } from '../hooks/useQuality';
import type { QualityCapaRecord } from '../types/quality.types';

export function QualityCapaPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasPermission(user, 'quality.capa.manage');
  const canVerify = hasAnyPermission(user, ['quality.capa.manage', 'quality.ncr.close']);
  const query = useQualityCapasQuery({ page: 1, limit: 30 });
  const mutations = useQualityMutations();

  const [completeTarget, setCompleteTarget] = useState<QualityCapaRecord | null>(null);
  const [implementationNotes, setImplementationNotes] = useState('');
  const [verifyTarget, setVerifyTarget] = useState<QualityCapaRecord | null>(null);
  const [effectivenessResult, setEffectivenessResult] = useState<'EFFECTIVE' | 'INEFFECTIVE'>('EFFECTIVE');
  const [verificationNotes, setVerificationNotes] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (query.isLoading) return <LoadingState label="Loading CAPA tracker..." />;
  if (query.isError) return <ErrorState message={(query.error as Error)?.message || 'Failed to load CAPAs'} />;

  const items = query.data?.data ?? [];

  async function handleCompleteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!completeTarget) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (implementationNotes.trim().length < 5) {
      setErrMsg('Implementation notes must be at least 5 characters.');
      return;
    }
    try {
      await mutations.completeCapa.mutateAsync({
        capaId: completeTarget.id,
        implementationNotes: implementationNotes.trim(),
      });
      setSuccessMsg(`${completeTarget.capaNumber} submitted for effectiveness verification.`);
      setCompleteTarget(null);
      setImplementationNotes('');
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  async function handleVerifySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyTarget) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (verificationNotes.trim().length < 5) {
      setErrMsg('Verification notes must be at least 5 characters.');
      return;
    }
    try {
      await mutations.verifyCapa.mutateAsync({
        capaId: verifyTarget.id,
        effectivenessResult,
        verificationNotes: verificationNotes.trim(),
      });
      setSuccessMsg(`${verifyTarget.capaNumber} marked ${effectivenessResult}.`);
      setVerifyTarget(null);
      setVerificationNotes('');
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Corrective & Preventive Actions (CAPA)"
        description="Track root-cause actions and verify effectiveness prior to closing linked NCRs."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'CAPA' }]}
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
                  <th className="py-2 pr-3 font-semibold">Type, Plan & Notes</th>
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
                        {c.ncrNumber ?? c.ncrId}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-[#1E1F22]">[{c.capaType}] {c.title}</span>
                      <span className="block text-[11px] text-[#5C5F66]">{c.actionPlan}</span>
                      {c.implementationNotes && (
                        <span className="block text-[11px] text-[#1E1F22]">
                          Impl: {c.implementationNotes}
                        </span>
                      )}
                      {c.verificationNotes && (
                        <span className="block text-[11px] text-[#1E1F22]">
                          Verify ({c.effectivenessResult ?? 'PENDING'}): {c.verificationNotes}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{c.targetDate}</td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={c.status} /></td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {canManage && ['OPEN', 'IN_PROGRESS', 'INEFFECTIVE'].includes(c.status) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setErrMsg(null);
                              setCompleteTarget(c);
                              setImplementationNotes('');
                            }}
                          >
                            Complete CAPA...
                          </Button>
                        )}
                        {canVerify && c.status === 'PENDING_VERIFICATION' && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setErrMsg(null);
                              setVerifyTarget(c);
                              setEffectivenessResult('EFFECTIVE');
                              setVerificationNotes('');
                            }}
                          >
                            Verify Effectiveness...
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

      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title={`Complete CAPA — ${completeTarget?.capaNumber ?? ''}`}
      >
        <form onSubmit={(e) => void handleCompleteSubmit(e)} className="space-y-3">
          {errMsg && <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>}
          <p className="text-xs text-[#5C5F66]">{completeTarget?.actionPlan}</p>
          <Input
            label="Implementation Notes (Required, min 5 chars)"
            placeholder="Describe implemented corrective/preventive changes and evidence..."
            value={implementationNotes}
            onChange={(e) => setImplementationNotes(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCompleteTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.completeCapa.isPending}>
              Submit for Verification
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title={`Verify CAPA Effectiveness — ${verifyTarget?.capaNumber ?? ''}`}
      >
        <form onSubmit={(e) => void handleVerifySubmit(e)} className="space-y-3">
          {errMsg && <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Effectiveness Outcome</label>
            <select
              aria-label="CAPA Effectiveness Result"
              value={effectivenessResult}
              onChange={(e) => setEffectivenessResult(e.target.value as typeof effectivenessResult)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
            >
              <option value="EFFECTIVE">EFFECTIVE (Allows NCR Closure)</option>
              <option value="INEFFECTIVE">INEFFECTIVE (Returns CAPA for Re-execution)</option>
            </select>
          </div>
          <Input
            label="Verification Notes (Required, min 5 chars)"
            placeholder="Record follow-up inspection / audit verification evidence..."
            value={verificationNotes}
            onChange={(e) => setVerificationNotes(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setVerifyTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.verifyCapa.isPending}>
              Record Verification Decision
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
