import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityMutations, useQualityNcrDetailQuery } from '../hooks/useQuality';

export function QualityNcrDetailPage() {
  const { ncrId = '' } = useParams();
  const user = useAuthStore((s) => s.user);
  const canUpdateNcr = hasPermission(user, 'quality.ncr.update');
  const canCloseNcr = hasPermission(user, 'quality.ncr.close');
  const canManageCapa = hasPermission(user, 'quality.capa.manage');

  const query = useQualityNcrDetailQuery(ncrId);
  const mutations = useQualityMutations();

  const [containment, setContainment] = useState('');
  const [whyQuestion, setWhyQuestion] = useState('Why did the dimension drift out of tolerance?');
  const [whyAnswer, setWhyAnswer] = useState('');
  const [fishbone, setFishbone] = useState('MACHINE');
  const [rootCause, setRootCause] = useState('');
  const [capaTitle, setCapaTitle] = useState('');
  const [capaPlan, setCapaPlan] = useState('');
  const [targetDate, setTargetDate] = useState('2026-12-31');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (query.isLoading) return <LoadingState label="Loading NCR workspace..." />;
  if (query.isError || !query.data) return <ErrorState message={(query.error as Error)?.message || 'NCR not found'} />;

  const { ncr, fiveWhySteps, capas } = query.data;
  const isClosed = ncr.status === 'CLOSED';

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${ncr.ncrNumber}: ${ncr.title}`}
        description={ncr.description}
        breadcrumbs={[
          { label: 'Quality Control', to: ROUTES.QUALITY },
          { label: 'NCRs', to: ROUTES.QUALITY_NCRS },
          { label: ncr.ncrNumber },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <QualityStatusBadge status={ncr.severity} />
            <QualityStatusBadge status={ncr.status} />
            {canCloseNcr && !isClosed && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={async () => {
                  setErrMsg(null);
                  try {
                    await mutations.closeNcr.mutateAsync({ ncrId: ncr.id });
                  } catch (err) {
                    setErrMsg((err as Error).message);
                  }
                }}
              >
                Close NCR
              </Button>
            )}
          </div>
        }
      />

      <QualityWorkspaceNav />

      {errMsg && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">{errMsg}</div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="1. Containment & Fishbone Root Cause">
          <div className="space-y-3 text-xs">
            <div>
              <p className="font-semibold text-[#1E1F22]">Current Containment</p>
              <p className="text-[#5C5F66]">{ncr.containmentAction ?? 'Not recorded yet'}</p>
            </div>
            {canUpdateNcr && !isClosed && (
              <div className="flex gap-2">
                <input
                  placeholder="Immediate containment action..."
                  value={containment}
                  onChange={(e) => setContainment(e.target.value)}
                  className="h-8 flex-1 rounded border border-[#E5E2DA] px-2.5 text-xs"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    setErrMsg(null);
                    try {
                      await mutations.recordContainment.mutateAsync({ ncrId: ncr.id, containmentAction: containment });
                    } catch (err) {
                      setErrMsg((err as Error).message);
                    }
                  }}
                >
                  Save Containment
                </Button>
              </div>
            )}

            <hr className="border-[#E5E2DA]" />

            <div>
              <p className="font-semibold text-[#1E1F22]">
                Fishbone Category: {ncr.fishboneCategory ?? 'Unassigned'}
              </p>
              <p className="text-[#5C5F66]">{ncr.rootCauseSummary ?? 'Pending root cause summary'}</p>
            </div>
            {canUpdateNcr && !isClosed && (
              <div className="space-y-2">
                <select
                  value={fishbone}
                  onChange={(e) => setFishbone(e.target.value)}
                  className="h-8 w-full rounded border border-[#E5E2DA] bg-white px-2 text-xs"
                >
                  <option value="MAN">MAN</option>
                  <option value="MACHINE">MACHINE</option>
                  <option value="METHOD">METHOD</option>
                  <option value="MATERIAL">MATERIAL</option>
                  <option value="MEASUREMENT">MEASUREMENT</option>
                  <option value="ENVIRONMENT">ENVIRONMENT</option>
                </select>
                <div className="flex gap-2">
                  <input
                    placeholder="Verified root cause summary..."
                    value={rootCause}
                    onChange={(e) => setRootCause(e.target.value)}
                    className="h-8 flex-1 rounded border border-[#E5E2DA] px-2.5 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      setErrMsg(null);
                      try {
                        await mutations.updateRootCause.mutateAsync({
                          ncrId: ncr.id,
                          body: { fishboneCategory: fishbone, rootCauseSummary: rootCause },
                        });
                      } catch (err) {
                        setErrMsg((err as Error).message);
                      }
                    }}
                  >
                    Save Root Cause
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card title="2. Structured 5-Why Analysis">
          <div className="space-y-2.5 text-xs">
            {fiveWhySteps.map((s) => (
              <div key={s.id} className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5">
                <p className="font-bold text-[#1E1F22]">
                  Why #{s.whyLevel}: {s.questionPrompt}
                </p>
                <p className="text-[#5C5F66]">{s.answerText}</p>
              </div>
            ))}
            {canUpdateNcr && !isClosed && (
              <div className="space-y-2 pt-2">
                <Input label={`Why #${fiveWhySteps.length + 1} Question`} value={whyQuestion} onChange={(e) => setWhyQuestion(e.target.value)} />
                <Input label="Finding / Answer" value={whyAnswer} onChange={(e) => setWhyAnswer(e.target.value)} />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    setErrMsg(null);
                    try {
                      await mutations.upsertFiveWhy.mutateAsync({
                        ncrId: ncr.id,
                        steps: [{ whyLevel: fiveWhySteps.length + 1, questionPrompt: whyQuestion, answerText: whyAnswer }],
                      });
                      setWhyAnswer('');
                    } catch (err) {
                      setErrMsg((err as Error).message);
                    }
                  }}
                >
                  Add 5-Why Step
                </Button>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card title="3. Linked CAPA Actions (Required Verified Effective Before NCR Closure)">
        <div className="space-y-3 text-xs">
          {capas.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
              <div>
                <p className="font-bold text-[#1E1F22]">
                  {c.capaNumber} ({c.capaType}) — {c.title}
                </p>
                <p className="text-[#5C5F66]">{c.actionPlan} • Due: {c.targetDate}</p>
              </div>
              <div className="flex items-center gap-2">
                <QualityStatusBadge status={c.status} />
                {canManageCapa && c.status === 'OPEN' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await mutations.completeCapa.mutateAsync({
                        capaId: c.id,
                        implementationNotes: 'Corrective action implemented on shop floor',
                      });
                    }}
                  >
                    Mark Complete
                  </Button>
                )}
                {canManageCapa && c.status === 'PENDING_VERIFICATION' && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      await mutations.verifyCapa.mutateAsync({
                        capaId: c.id,
                        effectivenessResult: 'EFFECTIVE',
                        verificationNotes: 'Verified effective during follow-up audit',
                      });
                    }}
                  >
                    Verify Effective
                  </Button>
                )}
              </div>
            </div>
          ))}

          {canManageCapa && !isClosed && (
            <div className="grid gap-2 pt-2 md:grid-cols-4">
              <Input label="New CAPA Title" value={capaTitle} onChange={(e) => setCapaTitle(e.target.value)} />
              <Input label="Action Plan" value={capaPlan} onChange={(e) => setCapaPlan(e.target.value)} />
              <Input label="Target Date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
              <div className="flex items-end">
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  onClick={async () => {
                    setErrMsg(null);
                    try {
                      await mutations.createCapa.mutateAsync({
                        ncrId: ncr.id,
                        capaType: 'CORRECTIVE',
                        title: capaTitle,
                        actionPlan: capaPlan,
                        targetDate,
                      });
                      setCapaTitle('');
                      setCapaPlan('');
                    } catch (err) {
                      setErrMsg((err as Error).message);
                    }
                  }}
                >
                  Create CAPA
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
