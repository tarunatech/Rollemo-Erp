import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import { useQualityMutations, useQualityNcrsQuery } from '../hooks/useQuality';

export function QualityNcrsPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'quality.ncr.create');
  const query = useQualityNcrsQuery({ page: 1, limit: 30 });
  const mutations = useQualityMutations();

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [affectedQty, setAffectedQty] = useState('1');
  const [severity, setSeverity] = useState('HIGH');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (query.isLoading) return <LoadingState label="Loading Non-Conformance Reports..." />;
  if (query.isError) return <ErrorState message={(query.error as Error)?.message || 'Failed to load NCRs'} />;

  const items = query.data?.data ?? [];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await mutations.createNcr.mutateAsync({
        title,
        description,
        severity,
        checkpointType: 'IN_PROCESS_PHASE',
        affectedQty: Number(affectedQty),
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Non-Conformance Reports (NCR)"
        description="Structured containment, Fishbone categorization, 5-Why root-cause analysis, and CAPA verification."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'NCR & 5-Why' }]}
        actions={
          canCreate && (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreate(true)}>
              Raise NCR
            </Button>
          )
        }
      />

      <QualityWorkspaceNav />

      <Card title="NCR Register">
        {items.length === 0 ? (
          <EmptyState title="No Non-Conformance Reports raised" description="NCRs created manually or via failed inspections appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">NCR #</th>
                  <th className="py-2 pr-3 font-semibold">Title</th>
                  <th className="py-2 pr-3 font-semibold">Severity</th>
                  <th className="py-2 pr-3 font-semibold">Affected Qty</th>
                  <th className="py-2 pr-3 font-semibold">Fishbone</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr key={n.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-semibold">
                      <Link to={ROUTES.qualityNcrDetail(n.id)} className="text-[#1E1F22] underline decoration-[#F5B800]">
                        {n.ncrNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3">{n.title}</td>
                    <td className="py-2.5 pr-3"><QualityStatusBadge status={n.severity} /></td>
                    <td className="py-2.5 pr-3 font-mono">{n.affectedQty}</td>
                    <td className="py-2.5 pr-3 text-[#5C5F66]">{n.fishboneCategory ?? 'Pending'}</td>
                    <td className="py-2.5"><QualityStatusBadge status={n.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Raise Non-Conformance Report">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
          {errMsg && <p className="text-xs text-rose-700">{errMsg}</p>}
          <Input label="NCR Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Problem Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              className="w-full rounded-md border border-[#E5E2DA] p-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Affected Qty" type="number" min={0.001} step="0.001" value={affectedQty} onChange={(e) => setAffectedQty(e.target.value)} required />
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Severity</label>
              <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs">
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={mutations.createNcr.isPending}>Raise NCR</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
