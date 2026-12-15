import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CheckCircle2, Edit2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useDfmObservationMutations } from '../hooks/useEngineering';
import {
  DFM_OBSERVATION_CATEGORIES,
  DFM_OBSERVATION_SEVERITIES,
  dfmObservationFormSchema,
  isDfmReviewEditable,
  toCreateDfmObservationPayload,
  type DfmObservationFormValues,
} from '../schemas/engineering.schema';
import type {
  DfmObservationRecord,
  DfmReviewDetailRecord,
  DrawingRevisionRecord,
} from '../types/engineering.types';
import {
  applyEngineeringApiFieldErrors,
  DFM_OBSERVATION_ALLOWED_FIELDS,
  getSafeEngineeringErrorMessage,
} from '../utils/engineeringApiError';
import { formatEngineeringLabel, formatEngineeringTimestamp } from '../utils/engineeringFormat';
import { ObservationResolutionBadge, ObservationSeverityBadge } from './EngineeringBadges';

interface DfmObservationsSectionProps {
  review: DfmReviewDetailRecord;
  revisions: DrawingRevisionRecord[];
  canUpdate: boolean;
}

function ObservationFormModal({
  open,
  mode,
  initialValues,
  revisions,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  initialValues: DfmObservationFormValues;
  revisions: DrawingRevisionRecord[];
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: DfmObservationFormValues,
    setError: UseFormSetError<DfmObservationFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<DfmObservationFormValues>({
    resolver: zodResolver(dfmObservationFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? 'Add DFM Finding / Observation' : 'Edit DFM Observation'}
    >
      <form
        onSubmit={(e) => void handleSubmit((vals) => onSubmit(vals, setError))(e)}
        className="space-y-4"
        noValidate
      >
        {serverError && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {serverError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Category *"
            error={errors.category?.message}
            options={DFM_OBSERVATION_CATEGORIES.map((c) => ({
              value: c,
              label: formatEngineeringLabel(c),
            }))}
            {...register('category')}
          />
          <Select
            label="Severity *"
            error={errors.severity?.message}
            options={DFM_OBSERVATION_SEVERITIES.map((s) => ({ value: s, label: s }))}
            {...register('severity')}
          />
        </div>

        <Select
          label="Linked Drawing Revision (Optional)"
          error={errors.drawingRevisionId?.message}
          options={[
            { value: '', label: 'General Item / No Specific Revision' },
            ...revisions.map((rev) => ({
              value: rev.id,
              label: `${rev.seriesKey} ${rev.revisionCode} (#${rev.revisionNumber}) — ${rev.status}`,
            })),
          ]}
          {...register('drawingRevisionId')}
        />

        <Input
          label="Title *"
          maxLength={200}
          placeholder="e.g. Minimum bend radius near cutout < 1.5x sheet thickness"
          error={errors.title?.message}
          {...register('title')}
        />

        <div>
          <label
            htmlFor="obs-description"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Description & Technical Recommendation *
          </label>
          <textarea
            id="obs-description"
            rows={4}
            placeholder="Describe tooling/forming impact, requested tolerance relaxation, or clarification question..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
            {...register('description')}
          />
          {errors.description?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
          )}
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
            {...register('requiresCustomerClarification')}
          />
          Requires Customer Clarification (blocks submission until resolved)
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            {mode === 'create' ? 'Create Observation' : 'Save Changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ResolveObservationModal({
  observation,
  isPending,
  serverError,
  onClose,
  onConfirm,
}: {
  observation: DfmObservationRecord;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (payload: {
    resolutionStatus: 'ADDRESSED' | 'WAIVED' | 'CLOSED';
    resolutionNotes?: string | null;
  }) => Promise<void>;
}) {
  const [resolutionStatus, setResolutionStatus] = useState<'ADDRESSED' | 'WAIVED' | 'CLOSED'>(
    'ADDRESSED',
  );
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSave = async () => {
    const trimmed = notes.trim();
    if (resolutionStatus === 'WAIVED' && trimmed.length < 3) {
      setLocalError('Waiving a DFM observation requires rationale notes (at least 3 characters).');
      return;
    }
    setLocalError(null);
    await onConfirm({
      resolutionStatus,
      resolutionNotes: trimmed || null,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Resolve Observation: ${observation.title}`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={isPending}
            onClick={() => void handleSave()}
          >
            Confirm Resolution
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {(localError || serverError) && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {localError || serverError}
          </div>
        )}
        <Select
          label="Resolution Status *"
          value={resolutionStatus}
          onChange={(e) =>
            setResolutionStatus(e.target.value as 'ADDRESSED' | 'WAIVED' | 'CLOSED')
          }
          options={[
            { value: 'ADDRESSED', label: 'ADDRESSED' },
            { value: 'WAIVED', label: 'WAIVED (Requires rationale)' },
            { value: 'CLOSED', label: 'CLOSED' },
          ]}
        />
        <div>
          <label
            htmlFor="obs-resolve-notes"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Resolution Notes {resolutionStatus === 'WAIVED' ? '*' : '(Optional)'}
          </label>
          <textarea
            id="obs-resolve-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Record customer confirmation, revised tolerance approval, or engineering waiver rationale..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          />
        </div>
      </div>
    </Modal>
  );
}

export function DfmObservationsSection({
  review,
  revisions,
  canUpdate,
}: DfmObservationsSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingObs, setEditingObs] = useState<DfmObservationRecord | null>(null);
  const [resolvingObs, setResolvingObs] = useState<DfmObservationRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const { createObservation, updateObservation, resolveObservation } = useDfmObservationMutations(
    review.rfqItemId,
    review.rfqId,
  );

  const editable = canUpdate && isDfmReviewEditable(review.status);
  const openClarifications = review.observations.filter(
    (o) => o.resolutionStatus === 'OPEN' && o.requiresCustomerClarification,
  );
  const openCriticalOrMajor = review.observations.filter(
    (o) => o.resolutionStatus === 'OPEN' && (o.severity === 'CRITICAL' || o.severity === 'MAJOR'),
  );

  const handleCreate = async (
    values: DfmObservationFormValues,
    setError: UseFormSetError<DfmObservationFormValues>,
  ) => {
    setModalError(null);
    try {
      await createObservation.mutateAsync({
        reviewId: review.id,
        payload: toCreateDfmObservationPayload(values),
      });
      setAddOpen(false);
    } catch (err) {
      setModalError(
        applyEngineeringApiFieldErrors(err, setError, DFM_OBSERVATION_ALLOWED_FIELDS),
      );
    }
  };

  const handleEdit = async (
    values: DfmObservationFormValues,
    setError: UseFormSetError<DfmObservationFormValues>,
  ) => {
    if (!editingObs) return;
    setModalError(null);
    try {
      await updateObservation.mutateAsync({
        reviewId: review.id,
        observationId: editingObs.id,
        payload: toCreateDfmObservationPayload(values),
      });
      setEditingObs(null);
    } catch (err) {
      setModalError(
        applyEngineeringApiFieldErrors(err, setError, DFM_OBSERVATION_ALLOWED_FIELDS),
      );
    }
  };

  const handleResolve = async (payload: {
    resolutionStatus: 'ADDRESSED' | 'WAIVED' | 'CLOSED';
    resolutionNotes?: string | null;
  }) => {
    if (!resolvingObs) return;
    setModalError(null);
    try {
      await resolveObservation.mutateAsync({
        reviewId: review.id,
        observationId: resolvingObs.id,
        payload,
      });
      setResolvingObs(null);
    } catch (err) {
      setModalError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Card
      title={`DFM Observations & Clarifications (${review.observations.length})`}
      subtitle="Structured manufacturability findings, tolerance risks, and customer clarification flags"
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
            Add Observation
          </Button>
        ) : undefined
      }
    >
      {(openClarifications.length > 0 || openCriticalOrMajor.length > 0) && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            {openClarifications.length > 0 && (
              <div>
                {openClarifications.length} open customer clarification finding(s) block DFM
                submission until resolved.
              </div>
            )}
            {openCriticalOrMajor.length > 0 && (
              <div>
                {openCriticalOrMajor.length} open CRITICAL/MAJOR finding(s) must be addressed or
                waived before approval.
              </div>
            )}
          </div>
        </div>
      )}

      {review.observations.length === 0 ? (
        <EmptyState
          title="No DFM observations logged"
          description="Log geometry, tolerance, tooling, or clarification observations identified during drawing analysis."
        />
      ) : (
        <div className="space-y-3">
          {review.observations.map((obs) => (
            <div
              key={obs.id}
              className="rounded-md border border-[#E5E2DA] bg-white p-3.5 transition-colors hover:bg-[#FAF9F5]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ObservationSeverityBadge severity={obs.severity} />
                    <Badge tone="neutral">{formatEngineeringLabel(obs.category)}</Badge>
                    <ObservationResolutionBadge status={obs.resolutionStatus} />
                    {obs.requiresCustomerClarification && (
                      <Badge tone="gold">Customer Clarification</Badge>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-[#1E1F22]">{obs.title}</h4>
                  <p className="whitespace-pre-wrap text-xs text-[#5C5F66]">{obs.description}</p>
                  {obs.resolutionNotes && (
                    <div className="mt-1 rounded bg-[#F5F4F0] px-2.5 py-1.5 text-xs text-[#1E1F22]">
                      <span className="font-semibold">Resolution Notes:</span> {obs.resolutionNotes}
                    </div>
                  )}
                  <div className="text-[11px] text-[#8E929B]">
                    Logged {formatEngineeringTimestamp(obs.createdAt)}
                    {obs.resolvedAt
                      ? ` • Resolved ${formatEngineeringTimestamp(obs.resolvedAt)}`
                      : ''}
                  </div>
                </div>

                {editable && obs.resolutionStatus === 'OPEN' && (
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setModalError(null);
                        setEditingObs(obs);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setModalError(null);
                        setResolvingObs(obs);
                      }}
                    >
                      Resolve
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {addOpen && (
        <ObservationFormModal
          key={`add-obs:${review.id}`}
          open
          mode="create"
          initialValues={{
            drawingRevisionId: review.targetRevisionId ?? '',
            category: 'TOLERANCE',
            severity: 'MINOR',
            title: '',
            description: '',
            requiresCustomerClarification: false,
          }}
          revisions={revisions}
          isPending={createObservation.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleCreate}
        />
      )}

      {editingObs && (
        <ObservationFormModal
          key={`edit-obs:${editingObs.id}:${editingObs.updatedAt}`}
          open
          mode="edit"
          initialValues={{
            drawingRevisionId: editingObs.drawingRevisionId ?? '',
            category: editingObs.category,
            severity: editingObs.severity,
            title: editingObs.title,
            description: editingObs.description,
            requiresCustomerClarification: editingObs.requiresCustomerClarification,
          }}
          revisions={revisions}
          isPending={updateObservation.isPending}
          serverError={modalError}
          onClose={() => setEditingObs(null)}
          onSubmit={handleEdit}
        />
      )}

      {resolvingObs && (
        <ResolveObservationModal
          key={`resolve-obs:${resolvingObs.id}`}
          observation={resolvingObs}
          isPending={resolveObservation.isPending}
          serverError={modalError}
          onClose={() => setResolvingObs(null)}
          onConfirm={handleResolve}
        />
      )}
    </Card>
  );
}
