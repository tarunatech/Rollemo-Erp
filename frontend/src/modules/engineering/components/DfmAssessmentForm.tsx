import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Save } from 'lucide-react';
import { useImperativeHandle, useState, type Ref } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { Button, Card, Input, Select } from '@/components/ui';
import {
  DFM_FEASIBILITY_OUTCOMES,
  DFM_RISK_LEVELS,
  dfmAssessmentFormSchema,
  isDfmReviewEditable,
  mapDfmReviewToAssessmentForm,
  toUpdateDfmAssessmentPayload,
  type DfmAssessmentFormValues,
} from '../schemas/engineering.schema';
import type {
  DfmReviewDetailRecord,
  DrawingRevisionRecord,
} from '../types/engineering.types';
import {
  applyEngineeringApiFieldErrors,
  DFM_ASSESSMENT_ALLOWED_FIELDS,
} from '../utils/engineeringApiError';
import { formatEngineeringLabel } from '../utils/engineeringFormat';

export interface DfmAssessmentFormHandle {
  saveIfDirty: () => Promise<{ ok: boolean; error?: string }>;
  validateForSubmit: () => { valid: boolean; missingFields: string[] };
}

interface DfmAssessmentFormProps {
  review: DfmReviewDetailRecord;
  revisions: DrawingRevisionRecord[];
  canUpdate: boolean;
  isSaving: boolean;
  onSave: (payload: ReturnType<typeof toUpdateDfmAssessmentPayload>) => Promise<void>;
  formRef?: Ref<DfmAssessmentFormHandle>;
}

function InnerAssessmentForm({
  review,
  revisions,
  canUpdate,
  isSaving,
  onSave,
  formRef,
}: DfmAssessmentFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const editable = canUpdate && isDfmReviewEditable(review.status);

  const activeRevisions = revisions.filter((rev) => rev.status === 'ACTIVE');
  // Preserve visibility of a previously targeted revision even if later superseded/voided so the select isn't blank.
  const targetRevisionOptions = activeRevisions.some((r) => r.id === review.targetRevisionId)
    ? activeRevisions
    : review.targetRevision
      ? [review.targetRevision, ...activeRevisions]
      : activeRevisions;

  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<DfmAssessmentFormValues>({
    resolver: zodResolver(dfmAssessmentFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: mapDfmReviewToAssessmentForm(review),
  });

  const selectedTargetRevId = useWatch({ control, name: 'targetRevisionId' });

  const submitForm = async (
    values: DfmAssessmentFormValues,
    formSetError: UseFormSetError<DfmAssessmentFormValues>,
  ): Promise<boolean> => {
    setServerError(null);
    try {
      await onSave(toUpdateDfmAssessmentPayload(values));
      return true;
    } catch (err) {
      setServerError(
        applyEngineeringApiFieldErrors(err, formSetError, DFM_ASSESSMENT_ALLOWED_FIELDS),
      );
      return false;
    }
  };

  useImperativeHandle(formRef, () => ({
    async saveIfDirty(): Promise<{ ok: boolean; error?: string }> {
      if (!editable || !isDirty) {
        return { ok: true };
      }
      let result: { ok: boolean; error?: string } = { ok: false };
      await handleSubmit(
        async (vals) => {
          const ok = await submitForm(vals, setError);
          result = ok
            ? { ok: true }
            : { ok: false, error: 'Failed to save DFM assessment. Check highlighted fields.' };
        },
        (fieldErrors) => {
          const firstMsg = Object.values(fieldErrors)[0]?.message;
          result = {
            ok: false,
            error:
              typeof firstMsg === 'string'
                ? firstMsg
                : 'Fix validation errors in the DFM assessment before submitting.',
          };
        },
      )();
      return result;
    },

    validateForSubmit(): { valid: boolean; missingFields: string[] } {
      const vals = getValues();
      const missingFields: string[] = [];

      if (!vals.targetRevisionId.trim() && vals.noDrawingWaiverReason.trim().length < 5) {
        setError('noDrawingWaiverReason', {
          type: 'manual',
          message:
            'Select an active drawing revision or enter a no-drawing waiver rationale (min 5 chars).',
        });
        missingFields.push('Target Active Drawing Revision or No-Drawing Waiver Rationale');
      }
      if (!vals.feasibilityOutcome) {
        setError('feasibilityOutcome', {
          type: 'manual',
          message: 'Feasibility outcome is required before submission.',
        });
        missingFields.push('Feasibility Outcome');
      }
      if (!vals.riskLevel) {
        setError('riskLevel', {
          type: 'manual',
          message: 'Risk level is required before submission.',
        });
        missingFields.push('Risk Level');
      }
      if (!vals.engineeringSummary.trim()) {
        setError('engineeringSummary', {
          type: 'manual',
          message: 'Engineering summary is required before submission.',
        });
        missingFields.push('Engineering Summary');
      }
      if (
        vals.feasibilityOutcome === 'FEASIBLE_WITH_CONDITIONS' &&
        !vals.conditionsSummary.trim()
      ) {
        setError('conditionsSummary', {
          type: 'manual',
          message: 'Conditions summary is required for FEASIBLE_WITH_CONDITIONS.',
        });
        missingFields.push('Conditions Summary');
      }
      if (!vals.recommendedMaterial.trim()) {
        setError('recommendedMaterial', {
          type: 'manual',
          message: 'Recommended material is required before submission.',
        });
        missingFields.push('Recommended Material');
      }
      if (!vals.recommendedProcess.trim()) {
        setError('recommendedProcess', {
          type: 'manual',
          message: 'Recommended manufacturing process is required before submission.',
        });
        missingFields.push('Recommended Process');
      }
      return { valid: missingFields.length === 0, missingFields };
    },
  }));

  return (
    <Card
      title={`Technical DFM Assessment — ${review.dfmNumber} (Cycle #${review.reviewCycleNumber})`}
      subtitle="Engineering feasibility, material, process, press tonnage, machine capabilities, and cycle parameters"
      actions={
        editable ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSaving}
            leftIcon={<Save className="h-3.5 w-3.5" />}
            onClick={() => void handleSubmit((vals) => submitForm(vals, setError))()}
          >
            Save Assessment
          </Button>
        ) : undefined
      }
    >
      {!editable && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Assessment fields are read-only because review status is{' '}
          <span className="font-semibold text-[#1E1F22]">
            {formatEngineeringLabel(review.status)}
          </span>
          {!canUpdate ? ' or update permission is not assigned.' : '.'}
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {serverError}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit((vals) => submitForm(vals, setError))(e)}
        className="space-y-6"
        noValidate
      >
        <fieldset disabled={!editable} className="space-y-6 disabled:opacity-80">
          {/* Section 1: Drawing Baseline & Feasibility */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              1. Drawing Baseline & Feasibility Decision
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Select
                label="Target Active Drawing Revision"
                error={errors.targetRevisionId?.message}
                options={[
                  { value: '', label: 'None (Use No-Drawing Waiver)' },
                  ...targetRevisionOptions.map((rev) => ({
                    value: rev.id,
                    label: `${rev.seriesKey} ${rev.revisionCode} (#${rev.revisionNumber}) — ${rev.status}`,
                  })),
                ]}
                {...register('targetRevisionId', {
                  onChange: (e) => {
                    if (e.target.value) {
                      setValue('noDrawingWaiverReason', '', { shouldDirty: true });
                    }
                  },
                })}
              />

              <Input
                label={selectedTargetRevId ? 'No-Drawing Waiver Rationale' : 'No-Drawing Waiver Rationale *'}
                disabled={!editable || Boolean(selectedTargetRevId)}
                placeholder="Required only when proceeding without an active drawing revision"
                error={errors.noDrawingWaiverReason?.message}
                hint={
                  selectedTargetRevId
                    ? 'Cleared automatically because an active drawing revision is selected.'
                    : 'Minimum 5 characters when submitting without a drawing revision.'
                }
                {...register('noDrawingWaiverReason')}
              />

              <Select
                label="Feasibility Outcome *"
                error={errors.feasibilityOutcome?.message}
                options={[
                  { value: '', label: 'Select outcome...' },
                  ...DFM_FEASIBILITY_OUTCOMES.map((outcome) => ({
                    value: outcome,
                    label: formatEngineeringLabel(outcome),
                  })),
                ]}
                {...register('feasibilityOutcome')}
              />

              <Select
                label="Risk Level *"
                error={errors.riskLevel?.message}
                options={[
                  { value: '', label: 'Select risk level...' },
                  ...DFM_RISK_LEVELS.map((level) => ({
                    value: level,
                    label: level,
                  })),
                ]}
                {...register('riskLevel')}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label
                  htmlFor="dfm-engineering-summary"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Engineering Summary
                  <span className="ml-0.5 text-rose-600" aria-hidden="true">
                    *
                  </span>
                </label>
                <textarea
                  id="dfm-engineering-summary"
                  rows={3}
                  aria-invalid={Boolean(errors.engineeringSummary) || undefined}
                  placeholder="Summarize manufacturability findings, critical tolerances, and process rationale..."
                  className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0] ${
                    errors.engineeringSummary ? 'border-rose-500' : 'border-[#E5E2DA]'
                  }`}
                  {...register('engineeringSummary')}
                />
                {errors.engineeringSummary?.message && (
                  <p className="mt-1 text-xs text-rose-600">{errors.engineeringSummary.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="dfm-conditions-summary"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Conditions Summary (if Feasible with Conditions)
                </label>
                <textarea
                  id="dfm-conditions-summary"
                  rows={3}
                  aria-invalid={Boolean(errors.conditionsSummary) || undefined}
                  placeholder="Specify deviation tolerances, fixture requirements, or commercial caveats..."
                  className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0] ${
                    errors.conditionsSummary ? 'border-rose-500' : 'border-[#E5E2DA]'
                  }`}
                  {...register('conditionsSummary')}
                />
                {errors.conditionsSummary?.message && (
                  <p className="mt-1 text-xs text-rose-600">{errors.conditionsSummary.message}</p>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Material & Manufacturing Process */}
          <div className="space-y-3 border-t border-[#E5E2DA] pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              2. Material & Process Recommendations
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label="Recommended Material *"
                placeholder="e.g. CRCA IS 513 D"
                error={errors.recommendedMaterial?.message}
                {...register('recommendedMaterial')}
              />
              <Input
                label="Material Hardness"
                placeholder="e.g. 58-60 HRC"
                error={errors.materialHardness?.message}
                {...register('materialHardness')}
              />
              <Input
                label="Thickness (mm)"
                placeholder="e.g. 2.500"
                hint="Positive decimal (up to 3 decimals)"
                error={errors.materialThicknessMm?.message}
                {...register('materialThicknessMm')}
              />
              <Input
                label="Strip / Blank Width (mm)"
                placeholder="e.g. 120.000"
                hint="Positive decimal (up to 3 decimals)"
                error={errors.materialWidthMm?.message}
                {...register('materialWidthMm')}
              />
              <Input
                label="Recommended Process *"
                placeholder="e.g. Progressive Stamping"
                error={errors.recommendedProcess?.message}
                {...register('recommendedProcess')}
              />
              <Input
                label="Recommended Tooling Type"
                placeholder="e.g. 6-Stage Progressive Die"
                error={errors.recommendedToolingType?.message}
                {...register('recommendedToolingType')}
              />
              <Input
                label="Surface Treatment"
                placeholder="e.g. Zinc Trivalent Passivation"
                error={errors.surfaceTreatment?.message}
                {...register('surfaceTreatment')}
              />
              <Input
                label="Surface Finish / Tolerance"
                placeholder="e.g. Ra 1.6 µm"
                error={errors.surfaceFinish?.message}
                {...register('surfaceFinish')}
              />
            </div>
          </div>

          {/* Section 3: Press, Machine & Tooling Capabilities */}
          <div className="space-y-3 border-t border-[#E5E2DA] pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              3. Press, Machine Capacity & Tooling Parameters
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label="Est. Press Tonnage"
                placeholder="e.g. 110.00"
                hint="Positive decimal (up to 2 decimals)"
                error={errors.estimatedPressTonnage?.message}
                {...register('estimatedPressTonnage')}
              />
              <Input
                label="Machine Class"
                placeholder="e.g. 110T C-Frame Mechanical"
                error={errors.machineClass?.message}
                {...register('machineClass')}
              />
              <Input
                label="Bed Size Req. (mm)"
                placeholder="e.g. 1100 x 650"
                error={errors.bedSizeRequirementMm?.message}
                {...register('bedSizeRequirementMm')}
              />
              <Input
                label="Shut Height (mm)"
                placeholder="e.g. 320.00"
                hint="Positive decimal (up to 2 decimals)"
                error={errors.shutHeightMm?.message}
                {...register('shutHeightMm')}
              />
              <Input
                label="Cavity Count"
                placeholder="e.g. 2"
                hint="Whole integer 1-1000"
                error={errors.cavityCount?.message}
                {...register('cavityCount')}
              />
              <Input
                label="Cycle Time Estimate (sec)"
                placeholder="e.g. 4.50"
                hint="Positive decimal (up to 2 decimals)"
                error={errors.cycleTimeEstimateSec?.message}
                {...register('cycleTimeEstimateSec')}
              />
              <Input
                label="Tolerance Class"
                placeholder="e.g. ISO 2768-mK"
                error={errors.toleranceClass?.message}
                {...register('toleranceClass')}
              />
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                  {...register('edmRequired')}
                />
                EDM Required
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                  {...register('wireCutRequired')}
                />
                Wire Cut Required
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                  {...register('vmcRequired')}
                />
                VMC Machining Required
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                  {...register('subcontractingRequired')}
                />
                Subcontracting Required
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label
                  htmlFor="dfm-machine-capacity-notes"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Machine Capacity Notes
                </label>
                <textarea
                  id="dfm-machine-capacity-notes"
                  rows={2}
                  className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
                  {...register('machineCapacityNotes')}
                />
              </div>
              <div>
                <label
                  htmlFor="dfm-other-capability-notes"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Special Capability / Secondary Ops Notes
                </label>
                <textarea
                  id="dfm-other-capability-notes"
                  rows={2}
                  className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
                  {...register('otherCapabilityNotes')}
                />
              </div>
              <div>
                <label
                  htmlFor="dfm-technical-notes"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Internal Technical Notes
                </label>
                <textarea
                  id="dfm-technical-notes"
                  rows={2}
                  className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
                  {...register('technicalNotes')}
                />
              </div>
            </div>
          </div>

          {editable && (
            <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-3">
              <span className="text-xs text-[#5C5F66]">
                {isDirty ? 'Unsaved technical changes pending' : 'All assessment changes saved'}
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                leftIcon={<Save className="h-3.5 w-3.5" />}
              >
                Save Assessment
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

export function DfmAssessmentForm(props: DfmAssessmentFormProps) {
  return (
    <InnerAssessmentForm
      key={`${props.review.id}:${props.review.updatedAt}`}
      {...props}
    />
  );
}
