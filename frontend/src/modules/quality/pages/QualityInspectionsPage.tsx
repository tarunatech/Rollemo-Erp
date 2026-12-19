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
import { useQualityInspectionsQuery } from '../hooks/useQuality';
import { qualityService } from '../services/quality.service';

export function QualityInspectionsPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'quality.inspections.create');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [checkpointType, setCheckpointType] = useState('INCOMING_RAW_MATERIAL');
  const [inspectedQty, setInspectedQty] = useState('50');
  const [lotNumber, setLotNumber] = useState('');
  const [creating, setCreating] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const query = useQualityInspectionsQuery({
    page: 1,
    limit: 30,
    status: statusFilter || undefined,
    search: search || undefined,
  });

  if (query.isLoading) return <LoadingState label="Loading Quality Inspections..." />;
  if (query.isError) {
    return (
      <ErrorState
        message={(query.error as Error)?.message || 'Failed to load inspections'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const items = query.data?.data ?? [];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormErr(null);
    setCreating(true);
    try {
      await qualityService.createInspection({
        inspectionType: checkpointType === 'FINAL_CMM' ? 'FINAL_CMM' : checkpointType,
        checkpointType,
        inspectedQty: Number(inspectedQty),
        lotNumber: lotNumber || null,
      });
      setShowCreate(false);
      await query.refetch();
    } catch (err) {
      setFormErr((err as Error).message || 'Failed to create inspection');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality Inspections Register"
        description="Incoming raw material, casting/plating receipt, first piece, in-process phase gates, subcontract return, and final CMM inspections."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Inspections' }]}
        actions={
          canCreate && (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreate(true)}>
              New Standalone Inspection
            </Button>
          )
        }
      />

      <QualityWorkspaceNav />

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            type="search"
            placeholder="Search inspection #, WO #, lot..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-64 rounded-md border border-[#E5E2DA] px-3 text-xs text-[#1E1F22]"
          />
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-[#E5E2DA] bg-white px-3 text-xs text-[#1E1F22]"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="PASSED">Passed</option>
            <option value="PARTIALLY_ACCEPTED">Partially Accepted</option>
            <option value="REWORK_REQUIRED">Rework Required</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        {items.length === 0 ? (
          <EmptyState
            title="No matching quality inspections"
            description="Adjust filters or initiate an inspection from a phase handover or standalone receipt."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">Inspection #</th>
                  <th className="py-2 pr-3 font-semibold">Checkpoint</th>
                  <th className="py-2 pr-3 font-semibold">Work Order / Lot</th>
                  <th className="py-2 pr-3 font-semibold">Shift</th>
                  <th className="py-2 pr-3 font-semibold">Qty (Acc/Rew/Rej)</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((insp) => (
                  <tr key={insp.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-semibold">
                      <Link
                        to={ROUTES.qualityInspectionDetail(insp.id)}
                        className="text-[#1E1F22] underline decoration-[#F5B800] underline-offset-2"
                      >
                        {insp.inspectionNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 text-[#5C5F66]">
                      {insp.checkpointType.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 pr-3">
                      {insp.workOrderNumber ? (
                        <span>
                          {insp.workOrderNumber} (Phase {insp.phaseNumber})
                        </span>
                      ) : (
                        <span className="text-[#5C5F66]">{insp.lotNumber || 'Standalone Receipt'}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[#5C5F66]">
                      {insp.shiftCodeSnapshot || 'Unassigned'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {insp.inspectedQty} ({insp.acceptedQty}/{insp.reworkQty}/{insp.rejectedQty})
                    </td>
                    <td className="py-2.5">
                      <QualityStatusBadge status={insp.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Quality Inspection">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          {formErr && <p className="text-xs font-medium text-rose-700">{formErr}</p>}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">Checkpoint Type</label>
            <select
              value={checkpointType}
              onChange={(e) => setCheckpointType(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs"
            >
              <option value="INCOMING_RAW_MATERIAL">Incoming Raw Material</option>
              <option value="CASTING_RECEIPT">Casting Receipt</option>
              <option value="PLATED_PART_RECEIPT">Plated Part Receipt</option>
              <option value="FIRST_PIECE">First Piece</option>
              <option value="SUBCONTRACT_RETURN">Subcontract Return</option>
              <option value="POLISHING_COMPLETION">Polishing Completion</option>
              <option value="FINISHING_COMPLETION">Finishing Completion</option>
              <option value="FINAL_CMM">Final CMM</option>
            </select>
          </div>
          <Input
            label="Inspected Quantity"
            type="number"
            min={0.001}
            step="0.001"
            value={inspectedQty}
            onChange={(e) => setInspectedQty(e.target.value)}
            required
          />
          <Input
            label="Lot / Heat / GRN Reference"
            value={lotNumber}
            onChange={(e) => setLotNumber(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={creating}>
              Create Inspection
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
