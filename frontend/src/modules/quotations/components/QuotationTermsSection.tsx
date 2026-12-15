import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CheckCircle2, Edit2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import {
  mapTermsToPayloads,
  QUOTATION_TERM_CATEGORIES,
  quotationTermFormSchema,
  type QuotationTermFormValues,
} from '../schemas/quotation.schema';
import type {
  QuotationDetailRecord,
  QuotationTermRecord,
  UpdateDraftQuotationPayload,
} from '../types/quotations.types';
import { getSafeQuotationErrorMessage } from '../utils/quotationApiError';
import { formatQuotationLabel } from '../utils/quotationFormat';

function TermFormModal({
  mode,
  initialValues,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: QuotationTermFormValues;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (values: QuotationTermFormValues) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<QuotationTermFormValues>({
    resolver: zodResolver(quotationTermFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'Add Commercial Term Clause' : 'Edit Commercial Term Clause'}
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
        {serverError && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {serverError}
          </div>
        )}

        <Select
          label="Category *"
          error={errors.category?.message}
          options={QUOTATION_TERM_CATEGORIES.map((c) => ({
            value: c,
            label: formatQuotationLabel(c),
          }))}
          {...register('category')}
        />

        <Input
          label="Clause Title *"
          maxLength={160}
          placeholder="e.g. Payment Terms / Delivery Schedule"
          error={errors.title?.message}
          {...register('title')}
        />

        <div>
          <label
            htmlFor="qt-term-body"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Clause Body *
          </label>
          <textarea
            id="qt-term-body"
            rows={4}
            placeholder="Specify exact commercial terms..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
            {...register('body')}
          />
          {errors.body?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.body.message}</p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            {mode === 'create' ? 'Add Clause' : 'Save Clause'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface QuotationTermsSectionProps {
  detail: QuotationDetailRecord;
  canUpdate: boolean;
  isSaving: boolean;
  onUpdateDraft: (payload: UpdateDraftQuotationPayload) => Promise<void>;
}

export function QuotationTermsSection({
  detail,
  canUpdate,
  isSaving,
  onUpdateDraft,
}: QuotationTermsSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingTerm, setEditingTerm] = useState<QuotationTermRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const editable = canUpdate && detail.header.status === 'DRAFT';
  const categories = new Set(detail.terms.map((t) => t.category));
  const hasRequiredPaymentAndDelivery = categories.has('PAYMENT') && categories.has('DELIVERY');

  const handleSaveNewTerm = async (values: QuotationTermFormValues) => {
    setModalError(null);
    const nextTerms = [
      ...mapTermsToPayloads(detail.terms),
      {
        clauseOrder: detail.terms.length + 1,
        category: values.category,
        title: values.title.trim(),
        body: values.body.trim(),
      },
    ];
    try {
      await onUpdateDraft({ terms: nextTerms });
      setAddOpen(false);
    } catch (err) {
      setModalError(getSafeQuotationErrorMessage(err));
    }
  };

  const handleSaveEditTerm = async (values: QuotationTermFormValues) => {
    if (!editingTerm) return;
    setModalError(null);
    const nextTerms = detail.terms.map((t, idx) =>
      t.id === editingTerm.id
        ? {
            clauseOrder: t.clauseOrder ?? idx + 1,
            category: values.category,
            title: values.title.trim(),
            body: values.body.trim(),
          }
        : {
            clauseOrder: t.clauseOrder ?? idx + 1,
            category: t.category,
            title: t.title,
            body: t.body,
          },
    );
    try {
      await onUpdateDraft({ terms: nextTerms });
      setEditingTerm(null);
    } catch (err) {
      setModalError(getSafeQuotationErrorMessage(err));
    }
  };

  const handleDeleteTerm = async (termId: string) => {
    setModalError(null);
    const nextTerms = detail.terms
      .filter((t) => t.id !== termId)
      .map((t, idx) => ({
        clauseOrder: idx + 1,
        category: t.category,
        title: t.title,
        body: t.body,
      }));
    try {
      await onUpdateDraft({ terms: nextTerms });
    } catch (err) {
      setModalError(getSafeQuotationErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Commercial Terms & Conditions (${detail.terms.length})`}
      subtitle="Both PAYMENT and DELIVERY term clauses are required before submitting, approving, or issuing a quotation."
      actions={
        editable ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setModalError(null);
              setAddOpen(true);
            }}
          >
            Add Term Clause
          </Button>
        ) : undefined
      }
    >
      {!hasRequiredPaymentAndDelivery ? (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Missing required commercial terms:{' '}
            {!categories.has('PAYMENT') && <strong>PAYMENT</strong>}
            {!categories.has('PAYMENT') && !categories.has('DELIVERY') && ' and '}
            {!categories.has('DELIVERY') && <strong>DELIVERY</strong>} clause(s) must be present
            before submission/approval/issuance.
          </span>
        </div>
      ) : (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          Required PAYMENT and DELIVERY commercial terms are configured.
        </div>
      )}

      {modalError && !addOpen && !editingTerm && (
        <div
          role="alert"
          className="mb-4 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {modalError}
        </div>
      )}

      {detail.terms.length === 0 ? (
        <EmptyState
          title="No commercial terms configured"
          description="Add PAYMENT, DELIVERY, WARRANTY, PACKING, or TAX_STATUTORY clauses for customer presentation."
        />
      ) : (
        <div className="space-y-3">
          {detail.terms.map((term) => (
            <div
              key={term.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-[#E5E2DA] bg-white p-3.5"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#5C5F66]">
                    #{term.clauseOrder}
                  </span>
                  <Badge tone="gold">{formatQuotationLabel(term.category)}</Badge>
                  <span className="text-sm font-semibold text-[#1E1F22]">{term.title}</span>
                </div>
                <p className="whitespace-pre-wrap text-xs text-[#5C5F66]">{term.body}</p>
              </div>
              {editable && (
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setModalError(null);
                      setEditingTerm(term);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    isLoading={isSaving}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => void handleDeleteTerm(term.id)}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {addOpen && (
        <TermFormModal
          key={`add-term:${detail.terms.length}`}
          mode="create"
          initialValues={{ category: 'PAYMENT', title: '', body: '' }}
          isPending={isSaving}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleSaveNewTerm}
        />
      )}

      {editingTerm && (
        <TermFormModal
          key={`edit-term:${editingTerm.id}`}
          mode="edit"
          initialValues={{
            category: editingTerm.category,
            title: editingTerm.title,
            body: editingTerm.body,
          }}
          isPending={isSaving}
          serverError={modalError}
          onClose={() => setEditingTerm(null)}
          onSubmit={handleSaveEditTerm}
        />
      )}
    </Card>
  );
}
