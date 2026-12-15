import { zodResolver } from '@hookform/resolvers/zod';
import { Calculator, Edit2, Eye, Plus, Wrench, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState } from '@/components/feedback';
import { Button, Card, Input, Modal } from '@/components/ui';
import { cn } from '@/utils/cn';
import { useRfqItemMutations } from '../hooks/useRfqs';
import {
  cancelRfqItemFormSchema,
  getDefaultRfqItemFormValues,
  isEditableRfqItemStatus,
  mapRfqItemToFormValues,
  rfqItemFormSchema,
  toCreateRfqItemPayload,
  toUpdateRfqItemPayload,
  type CancelRfqItemFormValues,
  type RfqItemFormValues,
} from '../schemas/rfq.schema';
import type { RfqItemRecord, RfqStatus } from '../types/rfqs.types';
import {
  applyRfqApiFieldErrors,
  getSafeRfqErrorMessage,
  RFQ_ITEM_FORM_ALLOWED_FIELDS,
} from '../utils/rfqApiError';
import { RfqItemStatusBadge } from './RfqBadges';

function ItemModalForm({
  mode,
  initialValues,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: RfqItemFormValues;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: RfqItemFormValues,
    setError: UseFormSetError<RfqItemFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RfqItemFormValues>({
    resolver: zodResolver(rfqItemFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  return (
    <form
      onSubmit={(e) => void handleSubmit((values) => onSubmit(values, setError))(e)}
      className="space-y-4"
      noValidate
    >
      {serverError && (
        <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {serverError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Customer Part Number *"
          maxLength={120}
          error={errors.customerPartNumber?.message}
          {...register('customerPartNumber')}
        />
        <Input
          label="Part Name *"
          maxLength={200}
          error={errors.partName?.message}
          {...register('partName')}
        />
        <Input
          label="Quantity *"
          placeholder="e.g. 50.000"
          error={errors.quantity?.message}
          hint="Strict positive decimal (up to 3 decimal places)"
          {...register('quantity')}
        />
        <Input
          label="Unit of Measure *"
          maxLength={30}
          error={errors.uom?.message}
          {...register('uom')}
        />
        <Input
          label="Material Specification"
          maxLength={200}
          error={errors.materialSpec?.message}
          {...register('materialSpec')}
        />
        <Input
          label="Target Price (Optional)"
          placeholder="e.g. 145.5000"
          error={errors.targetPrice?.message}
          {...register('targetPrice')}
        />
        <Input
          label="Tooling Type"
          maxLength={120}
          error={errors.toolingType?.message}
          {...register('toolingType')}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="rfqItemDescription"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Part Description
        </label>
        <textarea
          id="rfqItemDescription"
          rows={2}
          maxLength={4000}
          className={cn(
            'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
            errors.description ? 'border-rose-500' : 'border-[#E5E2DA]',
          )}
          {...register('description')}
        />
        {errors.description && (
          <span className="text-xs text-rose-600">{errors.description.message}</span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="rfqItemTechNotes"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Technical Notes
        </label>
        <textarea
          id="rfqItemTechNotes"
          rows={2}
          maxLength={4000}
          className={cn(
            'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
            errors.technicalNotes ? 'border-rose-500' : 'border-[#E5E2DA]',
          )}
          {...register('technicalNotes')}
        />
        {errors.technicalNotes && (
          <span className="text-xs text-rose-600">{errors.technicalNotes.message}</span>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
          {mode === 'create' ? 'Add Item' : 'Save Item'}
        </Button>
      </div>
    </form>
  );
}

function CancelItemModal({
  item,
  isSubmitting,
  serverError,
  onClose,
  onConfirm,
}: {
  item: RfqItemRecord;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CancelRfqItemFormValues>({
    resolver: zodResolver(cancelRfqItemFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: { reason: '' },
  });

  return (
    <Modal open onClose={onClose} title={`Cancel Line ${item.lineNumber}: ${item.customerPartNumber}`}>
      <form
        onSubmit={(e) => void handleSubmit((v) => onConfirm(v.reason.trim()))(e)}
        className="space-y-4"
        noValidate
      >
        {serverError && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {serverError}
          </div>
        )}
        <p className="text-sm text-[#1E1F22]">
          Cancel <span className="font-semibold">{item.partName}</span> ({item.customerPartNumber})?
          Cancelled RFQ items are permanently locked and excluded from DFM, Costing, and Quotations.
        </p>
        <Input
          label="Cancellation Reason *"
          placeholder="e.g. Customer removed part from RFQ scope"
          maxLength={1000}
          error={errors.reason?.message}
          {...register('reason')}
        />
        <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
            Keep Item
          </Button>
          <Button type="submit" variant="danger" size="sm" isLoading={isSubmitting}>
            Cancel RFQ Item
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface RfqItemsSectionProps {
  rfqId: string;
  rfqStatus: RfqStatus;
  items: readonly RfqItemRecord[];
  canMutateItems: boolean;
  canReadDfm?: boolean;
  canReadCosting?: boolean;
  isParentEditable: boolean;
}

export function RfqItemsSection({
  rfqId,
  rfqStatus,
  items,
  canMutateItems,
  canReadDfm = false,
  canReadCosting = false,
  isParentEditable,
}: RfqItemsSectionProps) {
  const { createItem, updateItem, cancelItem } = useRfqItemMutations(rfqId);

  const [addOpen, setAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RfqItemRecord | null>(null);
  const [cancellingItem, setCancellingItem] = useState<RfqItemRecord | null>(null);
  const [viewingItem, setViewingItem] = useState<RfqItemRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const handleAddSubmit = async (
    values: RfqItemFormValues,
    setError: UseFormSetError<RfqItemFormValues>,
  ) => {
    setModalError(null);
    try {
      await createItem.mutateAsync(toCreateRfqItemPayload(values));
      setAddOpen(false);
    } catch (err) {
      setModalError(applyRfqApiFieldErrors(err, setError, RFQ_ITEM_FORM_ALLOWED_FIELDS));
    }
  };

  const handleEditSubmit = async (
    values: RfqItemFormValues,
    setError: UseFormSetError<RfqItemFormValues>,
  ) => {
    if (!editingItem) return;
    setModalError(null);
    try {
      await updateItem.mutateAsync({
        itemId: editingItem.id,
        payload: toUpdateRfqItemPayload(values),
      });
      setEditingItem(null);
    } catch (err) {
      setModalError(applyRfqApiFieldErrors(err, setError, RFQ_ITEM_FORM_ALLOWED_FIELDS));
    }
  };

  const handleCancelConfirm = async (reason: string) => {
    if (!cancellingItem) return;
    setModalError(null);
    try {
      await cancelItem.mutateAsync({ itemId: cancellingItem.id, reason });
      setCancellingItem(null);
    } catch (err) {
      setModalError(getSafeRfqErrorMessage(err));
    }
  };

  return (
    <Card
      title={`RFQ Line Items (${items.length})`}
      subtitle="Requested part lines, quantities, material specs, and item lifecycle lock states"
      actions={
        canMutateItems && isParentEditable ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setModalError(null);
              setAddOpen(true);
            }}
          >
            Add RFQ Item
          </Button>
        ) : undefined
      }
    >
      {!isParentEditable && (
        <div className="mb-4 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          RFQ line items are locked because parent RFQ is in status{' '}
          <span className="font-semibold text-[#1E1F22]">{rfqStatus}</span>.
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          title="No RFQ line items added yet"
          description="Add customer part numbers and requested quantities before submitting this RFQ for engineering feasibility."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">Line</th>
                <th className="px-3 py-2.5">Part Number & Name</th>
                <th className="px-3 py-2.5">Material / Tooling</th>
                <th className="px-3 py-2.5">Quantity</th>
                <th className="px-3 py-2.5">Target Price</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {items.map((item) => {
                const canMutateThisItem =
                  canMutateItems && isParentEditable && isEditableRfqItemStatus(item.status);
                return (
                  <tr key={item.id} className="hover:bg-[#FAF9F5]">
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                      #{item.lineNumber}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                        {item.customerPartNumber}
                      </div>
                      <div className="text-xs text-[#5C5F66]">{item.partName}</div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                      <div>{item.materialSpec || '—'}</div>
                      {item.toolingType && (
                        <div className="text-[11px] text-[#8E929B]">{item.toolingType}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-[#1E1F22]">
                      {item.quantity} {item.uom}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-[#5C5F66]">
                      {item.targetPrice ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <RfqItemStatusBadge status={item.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Eye className="h-3.5 w-3.5" />}
                          onClick={() => setViewingItem(item)}
                        >
                          Details
                        </Button>
                        {canReadDfm && item.status !== 'CANCELLED' && (
                          <Link to={ROUTES.engineeringItemDetail(item.id)}>
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<Wrench className="h-3.5 w-3.5" />}
                            >
                              Open DFM
                            </Button>
                          </Link>
                        )}
                        {canReadCosting &&
                          (item.status === 'DFM_APPROVED' ||
                            item.status === 'COSTED' ||
                            item.status === 'QUOTED') && (
                            <Link to={ROUTES.costingItemWorkspace(item.id)}>
                              <Button
                                size="sm"
                                variant="outline"
                                leftIcon={<Calculator className="h-3.5 w-3.5" />}
                              >
                                Open Costing
                              </Button>
                            </Link>
                          )}
                        {canMutateThisItem && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setModalError(null);
                                setEditingItem(item);
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<XCircle className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setModalError(null);
                                setCancellingItem(item);
                              }}
                            >
                              Cancel Line
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add RFQ Line Item">
        <ItemModalForm
          key="new-rfq-item"
          mode="create"
          initialValues={getDefaultRfqItemFormValues()}
          isSubmitting={createItem.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAddSubmit}
        />
      </Modal>

      <Modal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title={
          editingItem
            ? `Edit Line #${editingItem.lineNumber} (${editingItem.customerPartNumber})`
            : 'Edit RFQ Line Item'
        }
      >
        {editingItem && (
          <ItemModalForm
            key={`${editingItem.id}:${editingItem.updatedAt}`}
            mode="edit"
            initialValues={mapRfqItemToFormValues(editingItem)}
            isSubmitting={updateItem.isPending}
            serverError={modalError}
            onClose={() => setEditingItem(null)}
            onSubmit={handleEditSubmit}
          />
        )}
      </Modal>

      {cancellingItem && (
        <CancelItemModal
          key={`cancel:${cancellingItem.id}`}
          item={cancellingItem}
          isSubmitting={cancelItem.isPending}
          serverError={modalError}
          onClose={() => setCancellingItem(null)}
          onConfirm={handleCancelConfirm}
        />
      )}

      <Modal
        open={Boolean(viewingItem)}
        onClose={() => setViewingItem(null)}
        title={
          viewingItem
            ? `Line #${viewingItem.lineNumber}: ${viewingItem.customerPartNumber}`
            : 'RFQ Item Details'
        }
        footer={
          <Button size="sm" variant="outline" onClick={() => setViewingItem(null)}>
            Close
          </Button>
        }
      >
        {viewingItem && (
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Part Name</dt>
              <dd className="text-[#1E1F22]">{viewingItem.partName}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Status</dt>
              <dd className="mt-1">
                <RfqItemStatusBadge status={viewingItem.status} />
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Quantity & UOM</dt>
              <dd className="font-mono text-[#1E1F22]">
                {viewingItem.quantity} {viewingItem.uom}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Target Price</dt>
              <dd className="font-mono text-[#1E1F22]">{viewingItem.targetPrice ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Material Spec</dt>
              <dd className="text-[#1E1F22]">{viewingItem.materialSpec || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Tooling Type</dt>
              <dd className="text-[#1E1F22]">{viewingItem.toolingType || '—'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Description</dt>
              <dd className="whitespace-pre-wrap text-[#1E1F22]">
                {viewingItem.description || '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Technical Notes</dt>
              <dd className="whitespace-pre-wrap text-[#1E1F22]">
                {viewingItem.technicalNotes || '—'}
              </dd>
            </div>
          </dl>
        )}
      </Modal>
    </Card>
  );
}
