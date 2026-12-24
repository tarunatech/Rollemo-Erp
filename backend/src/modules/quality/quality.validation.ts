import { z } from 'zod';

const uuidSchema = z.string().uuid();
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');
const nonEmptyTextSchema = z.string().trim().min(1);
const codeSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .transform((v) => v.toUpperCase());

export const checkpointTypeEnumSchema = z.enum([
  'INCOMING_RAW_MATERIAL',
  'CASTING_RECEIPT',
  'PLATED_PART_RECEIPT',
  'FIRST_PIECE',
  'IN_PROCESS_PHASE',
  'SUBCONTRACT_RETURN',
  'POLISHING_COMPLETION',
  'FINISHING_COMPLETION',
  'FINAL_CMM',
]);

export const characteristicSchema = z
  .object({
    sequenceNumber: z.coerce.number().int().min(1),
    characteristicName: z.string().trim().min(2).max(160),
    specificationText: z.string().trim().max(240).nullable().optional(),
    dataType: z.enum(['NUMERIC', 'PASS_FAIL']),
    criticality: z.enum(['CRITICAL', 'MAJOR', 'MINOR']).default('MAJOR'),
    nominalValue: z.coerce.number().finite().nullable().optional(),
    lowerLimit: z.coerce.number().finite().nullable().optional(),
    upperLimit: z.coerce.number().finite().nullable().optional(),
    uom: z.string().trim().max(32).nullable().optional(),
    requiredSampleCount: z.coerce.number().int().min(1).max(100).default(1),
    measurementMethod: z.string().trim().max(120).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.dataType === 'NUMERIC') {
      if (val.lowerLimit === null || val.lowerLimit === undefined || val.upperLimit === null || val.upperLimit === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'NUMERIC characteristic requires lowerLimit and upperLimit',
        });
      } else {
        if (val.lowerLimit > val.upperLimit) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'lowerLimit cannot exceed upperLimit',
          });
        }
        if (
          val.nominalValue !== null &&
          val.nominalValue !== undefined &&
          (val.nominalValue < val.lowerLimit || val.nominalValue > val.upperLimit)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'nominalValue must fall between lowerLimit and upperLimit',
          });
        }
      }
    }
  });

export const createInspectionPlanValidation = {
  body: z.object({
    planCode: codeSchema,
    title: z.string().trim().min(2).max(200),
    checkpointType: checkpointTypeEnumSchema,
    partId: uuidSchema.nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    activateImmediately: z.boolean().default(true),
    characteristics: z.array(characteristicSchema).min(1),
  }),
};

export const createQualityGateValidation = {
  body: z.object({
    gateCode: codeSchema,
    gateName: z.string().trim().min(2).max(200),
    checkpointType: checkpointTypeEnumSchema,
    inspectionPlanId: uuidSchema,
    blocksNextPhase: z.boolean().default(true),
    requiresCalibrationCheck: z.boolean().default(true),
    requiresCocOnPass: z.boolean().default(false),
    description: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const createEquipmentValidation = {
  body: z.object({
    equipmentCode: codeSchema,
    equipmentName: z.string().trim().min(2).max(200),
    category: z.enum(['BRIDGE_CMM', 'FARO_ARM', 'AIR_GAUGE', 'BORE_GAUGE', 'MICROMETER', 'OTHER']),
    serialNumber: z.string().trim().max(120).nullable().optional(),
    manufacturer: z.string().trim().max(120).nullable().optional(),
    modelNumber: z.string().trim().max(120).nullable().optional(),
    locationDescription: z.string().trim().max(200).nullable().optional(),
    accuracySpecification: z.string().trim().max(120).nullable().optional(),
    calibrationFrequencyDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
    lastCalibrationDate: isoDateSchema.nullable().optional(),
    nextDueDate: isoDateSchema.nullable().optional(),
    calibrationAgency: z.string().trim().max(160).nullable().optional(),
    certificateNumber: z.string().trim().max(120).nullable().optional(),
  }),
};

export const recordCalibrationValidation = {
  params: z.object({ equipmentId: uuidSchema }),
  body: z.object({
    calibrationDate: isoDateSchema,
    nextDueDate: isoDateSchema,
    calibrationResult: z.enum(['PASS', 'FAIL', 'LIMITED']),
    certificateNumber: z.string().trim().min(2).max(120),
    performedByName: z.string().trim().max(160).nullable().optional(),
    agencyName: z.string().trim().max(160).nullable().optional(),
    asFoundDeviation: z.string().trim().max(1000).nullable().optional(),
    asLeftDeviation: z.string().trim().max(1000).nullable().optional(),
    remarks: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const markEquipmentOutOfToleranceValidation = {
  params: z.object({ equipmentId: uuidSchema }),
  body: z.object({
    status: z.enum(['OVERDUE', 'OUT_OF_TOLERANCE', 'INACTIVE']),
    reason: z.string().trim().min(5).max(1000),
    impactLookbackDays: z.coerce.number().int().min(1).max(365).default(30),
  }),
};

export const reviewCalibrationImpactValidation = {
  params: z.object({ impactReviewId: uuidSchema }),
  body: z.object({
    status: z.enum(['CONTAINED', 'CLEARED', 'REINSPECTED']),
    resolutionNotes: z.string().trim().min(5).max(2000),
  }),
};

export const createWorkOrderValidation = {
  body: z.object({
    sourceType: z.enum(['MANUFACTURING', 'SUBCONTRACT_RECEIPT', 'INCOMING_MATERIAL']).default('MANUFACTURING'),
    salesOrderId: uuidSchema.nullable().optional(),
    partId: uuidSchema.nullable().optional(),
    vendorId: uuidSchema.nullable().optional(),
    partNumberSnapshot: z.string().trim().min(1).max(120),
    partDescriptionSnapshot: z.string().trim().min(1).max(255),
    lotNumber: z.string().trim().max(80).nullable().optional(),
    uom: z.string().trim().min(1).max(30).default('NOS'),
    plannedQty: z.coerce.number().positive(),
    authoritativeWorkOrderId: uuidSchema.nullable().optional(),
    authoritativeRoutingId: uuidSchema.nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    phases: z
      .array(
        z.object({
          phaseNumber: z.coerce.number().int().min(10),
          phaseCode: codeSchema,
          phaseName: z.string().trim().min(2).max(160),
          machineId: uuidSchema.nullable().optional(),
          qualityGateId: uuidSchema.nullable().optional(),
          checkpointType: checkpointTypeEnumSchema.default('IN_PROCESS_PHASE'),
          isQcRequired: z.literal(true).default(true),
          isFinalPhase: z.boolean().default(false),
          authoritativeRoutingOperationId: uuidSchema.nullable().optional(),
          authoritativeWoOperationId: uuidSchema.nullable().optional(),
          stages: z
            .array(
              z.object({
                stageOrder: z.coerce.number().int().min(1),
                stageCode: codeSchema,
                stageName: z.string().trim().min(2).max(160),
                isFinalStage: z.boolean(),
                machineId: uuidSchema.nullable().optional(),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  }),
};

export const workOrderIdParamValidation = {
  params: z.object({ workOrderId: uuidSchema }),
};

export const stageActionParamValidation = {
  params: z.object({
    workOrderId: uuidSchema,
    phaseId: uuidSchema,
    stageId: uuidSchema,
  }),
};

export const startStageValidation = {
  ...stageActionParamValidation,
  body: z.object({
    machineId: uuidSchema.nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
};

export const completeStageValidation = {
  ...stageActionParamValidation,
  body: z.object({
    outputGoodQty: z.coerce.number().min(0),
    operatorScrapQty: z.coerce.number().min(0).default(0),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
};

export const createInspectionValidation = {
  body: z.object({
    inspectionType: z.enum([
      'PHASE_GATE',
      'INCOMING_RAW_MATERIAL',
      'CASTING_RECEIPT',
      'PLATED_PART_RECEIPT',
      'FIRST_PIECE',
      'SUBCONTRACT_RETURN',
      'POLISHING_COMPLETION',
      'FINISHING_COMPLETION',
      'FINAL_CMM',
      'REINSPECTION',
    ]),
    checkpointType: checkpointTypeEnumSchema,
    workOrderId: uuidSchema.nullable().optional(),
    phaseId: uuidSchema.nullable().optional(),
    handoverId: uuidSchema.nullable().optional(),
    vendorId: uuidSchema.nullable().optional(),
    partId: uuidSchema.nullable().optional(),
    machineId: uuidSchema.nullable().optional(),
    qualityGateId: uuidSchema.nullable().optional(),
    inspectionPlanId: uuidSchema.nullable().optional(),
    lotNumber: z.string().trim().max(80).nullable().optional(),
    heatNumber: z.string().trim().max(80).nullable().optional(),
    grnReference: z.string().trim().max(80).nullable().optional(),
    inspectedQty: z.coerce.number().positive(),
    remarks: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const inspectionIdParamValidation = {
  params: z.object({ inspectionId: uuidSchema }),
};

export const recordMeasurementsValidation = {
  params: z.object({ inspectionId: uuidSchema }),
  body: z.object({
    samples: z
      .array(
        z.object({
          characteristicSequence: z.coerce.number().int().min(1),
          sampleIndex: z.coerce.number().int().min(1),
          measuredNumericValue: z.coerce.number().finite().nullable().optional(),
          measuredPass: z.boolean().nullable().optional(),
          equipmentId: uuidSchema.nullable().optional(),
          notes: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1),
  }),
};

export const submitInspectionValidation = {
  params: z.object({ inspectionId: uuidSchema }),
  body: z.object({
    remarks: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const approveDispositionValidation = {
  params: z.object({ inspectionId: uuidSchema }),
  body: z.object({
    decision: z.enum(['PASS', 'FAIL', 'PARTIAL_ACCEPT', 'REWORK', 'SCRAP']),
    acceptedQty: z.coerce.number().min(0),
    reworkQty: z.coerce.number().min(0).default(0),
    rejectedQty: z.coerce.number().min(0).default(0),
    reworkInstructions: z.string().trim().max(2000).nullable().optional(),
    rejectionReasonCode: z.string().trim().max(64).nullable().optional(),
    rejectionReasonDescription: z.string().trim().max(1000).nullable().optional(),
    raiseNcrOnFail: z.boolean().default(true),
    ncrTitle: z.string().trim().max(240).nullable().optional(),
    ncrSeverity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('HIGH'),
    remarks: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const reworkIdParamValidation = {
  params: z.object({ reworkOrderId: uuidSchema }),
};

export const startReworkValidation = {
  ...reworkIdParamValidation,
  body: z.object({
    assignedEmployeeId: uuidSchema.nullable().optional(),
  }),
};

export const completeReworkValidation = {
  ...reworkIdParamValidation,
  body: z
    .object({
      completedReworkQty: z.coerce.number().min(0),
      scrapDuringReworkQty: z.coerce.number().min(0).default(0),
      notes: z.string().trim().max(2000).nullable().optional(),
    })
    .refine(
      (val) => val.completedReworkQty + val.scrapDuringReworkQty > 0,
      'At least one unit must be completed or scrapped in a rework submission',
    ),
};

export const resolveHeldQtyValidation = {
  params: z.object({
    workOrderId: uuidSchema,
    phaseId: uuidSchema,
  }),
  body: z.object({
    resolutionType: z.enum([
      'RELEASE_TO_NEXT_PHASE',
      'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
      'SCRAP_HELD_QTY',
    ]),
    resolvedQty: z.coerce.number().positive(),
    targetPhaseId: uuidSchema.nullable().optional(),
    reason: z.string().trim().min(5).max(1000),
    rejectionReasonCode: codeSchema.optional(),
  }),
};

export const createRejectionValidation = {
  body: z.object({
    sourceType: z.enum(['RAW_MATERIAL', 'CASTING', 'PLATING', 'SUBCONTRACT_RETURN', 'IN_PROCESS', 'FINAL']),
    workOrderId: uuidSchema.nullable().optional(),
    phaseId: uuidSchema.nullable().optional(),
    inspectionId: uuidSchema.nullable().optional(),
    vendorId: uuidSchema.nullable().optional(),
    partId: uuidSchema.nullable().optional(),
    rejectedQty: z.coerce.number().positive(),
    uom: z.string().trim().min(1).max(30).default('NOS'),
    reasonCode: codeSchema,
    reasonDescription: z.string().trim().min(5).max(1000),
    disposition: z.enum(['SCRAP', 'RETURN_TO_VENDOR', 'REWORK_SCRAP']).default('SCRAP'),
  }),
};

export const createNcrValidation = {
  body: z.object({
    title: z.string().trim().min(4).max(240),
    description: z.string().trim().min(5).max(4000),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('HIGH'),
    checkpointType: checkpointTypeEnumSchema,
    workOrderId: uuidSchema.nullable().optional(),
    phaseId: uuidSchema.nullable().optional(),
    inspectionId: uuidSchema.nullable().optional(),
    vendorId: uuidSchema.nullable().optional(),
    partId: uuidSchema.nullable().optional(),
    affectedQty: z.coerce.number().positive(),
  }),
};

export const ncrIdParamValidation = {
  params: z.object({ ncrId: uuidSchema }),
};

export const recordNcrContainmentValidation = {
  ...ncrIdParamValidation,
  body: z.object({
    containmentAction: z.string().trim().min(5).max(2000),
  }),
};

export const upsertFiveWhyValidation = {
  ...ncrIdParamValidation,
  body: z.object({
    steps: z
      .array(
        z.object({
          whyLevel: z.coerce.number().int().min(1).max(7),
          questionPrompt: nonEmptyTextSchema.max(1000),
          answerText: nonEmptyTextSchema.max(2000),
          evidenceNotes: z.string().trim().max(1000).nullable().optional(),
        }),
      )
      .min(1),
  }),
};

export const updateNcrRootCauseValidation = {
  ...ncrIdParamValidation,
  body: z.object({
    fishboneCategory: z.enum(['MAN', 'MACHINE', 'METHOD', 'MATERIAL', 'MEASUREMENT', 'ENVIRONMENT']),
    rootCauseSummary: z.string().trim().min(5).max(2000),
    dispositionNotes: z.string().trim().max(2000).nullable().optional(),
  }),
};

export const createCapaValidation = {
  body: z.object({
    ncrId: uuidSchema,
    capaType: z.enum(['CORRECTIVE', 'PREVENTIVE']),
    title: z.string().trim().min(4).max(240),
    actionPlan: z.string().trim().min(5).max(4000),
    ownerEmployeeId: uuidSchema.nullable().optional(),
    ownerUserId: uuidSchema.nullable().optional(),
    targetDate: isoDateSchema,
  }),
};

export const capaIdParamValidation = {
  params: z.object({ capaId: uuidSchema }),
};

export const completeCapaValidation = {
  ...capaIdParamValidation,
  body: z.object({
    implementationNotes: z.string().trim().min(5).max(4000),
  }),
};

export const verifyCapaValidation = {
  ...capaIdParamValidation,
  body: z.object({
    effectivenessResult: z.enum(['EFFECTIVE', 'INEFFECTIVE']),
    verificationNotes: z.string().trim().min(5).max(4000),
  }),
};

export const closeNcrValidation = {
  ...ncrIdParamValidation,
  body: z.object({
    dispositionNotes: z.string().trim().min(3).max(2000).optional(),
  }),
};

export const issueCertificateValidation = {
  body: z.object({
    inspectionId: uuidSchema,
    remarks: z.string().trim().max(1000).nullable().optional(),
  }),
};

export const certificateIdParamValidation = {
  params: z.object({ certificateId: uuidSchema }),
};

export const authorizeDispatchValidation = {
  body: z.object({
    workOrderId: uuidSchema,
    dispatchQty: z.coerce.number().positive(),
  }),
};

export const listFilterQueryValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z.string().trim().max(64).optional(),
    checkpointType: checkpointTypeEnumSchema.optional(),
    workOrderId: uuidSchema.optional(),
    vendorId: uuidSchema.optional(),
    category: z.string().trim().max(64).optional(),
  }),
};
