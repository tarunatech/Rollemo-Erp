import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeIlikePattern, type RfqItemRecord, type RfqItemStatus, type RfqRecord, type RfqStatus } from '../rfqs/rfq.repository.js';

const {
  commercialDocumentLinks,
  customers,
  dfmObservations,
  dfmReviews,
  documents,
  enquiries,
  engineeringDrawingRevisions,
  rfqItems,
  rfqs,
  users,
} = schema;

export type DfmReviewStatus = (typeof schema.dfmReviewStatusEnum.enumValues)[number];
export type DfmFeasibilityOutcome = (typeof schema.dfmFeasibilityOutcomeEnum.enumValues)[number];
export type DfmRiskLevel = (typeof schema.dfmRiskLevelEnum.enumValues)[number];
export type DrawingRevisionStatus = (typeof schema.drawingRevisionStatusEnum.enumValues)[number];
export type DrawingType = (typeof schema.drawingTypeEnum.enumValues)[number];
export type DfmObservationCategory = (typeof schema.dfmObservationCategoryEnum.enumValues)[number];
export type DfmObservationSeverity = (typeof schema.dfmObservationSeverityEnum.enumValues)[number];
export type DfmObservationResolutionStatus =
  (typeof schema.dfmObservationResolutionStatusEnum.enumValues)[number];
export type EnquiryStatus = (typeof schema.enquiryStatusEnum.enumValues)[number];

export interface DrawingRevisionRecord {
  id: string;
  rfqItemId: string;
  documentId: string;
  seriesKey: string;
  drawingType: DrawingType;
  revisionCode: string;
  revisionNumber: number;
  status: DrawingRevisionStatus;
  supersededByRevisionId: string | null;
  changeSummary: string | null;
  isCustomerSupplied: boolean;
  createdBy: string;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  document?: {
    id: string;
    originalFilename: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Checksum: string;
    isActive: boolean;
  } | null;
}

export interface DfmReviewRecord {
  id: string;
  dfmNumber: string;
  rfqId: string;
  rfqItemId: string;
    reviewCycleNumber: number;
  targetRevisionId: string | null;
  noDrawingWaiverReason: string | null;
  supersedesReviewId: string | null;
  status: DfmReviewStatus;
  assignedEngineerId: string | null;
  feasibilityOutcome: DfmFeasibilityOutcome | null;
  recommendedMaterial: string | null;
  materialHardness: string | null;
  materialThicknessMm: string | null;
  materialWidthMm: string | null;
  surfaceTreatment: string | null;
  recommendedProcess: string | null;
  recommendedToolingType: string | null;
  estimatedPressTonnage: string | null;
  machineClass: string | null;
  machineCapacityNotes: string | null;
  bedSizeRequirementMm: string | null;
  shutHeightMm: string | null;
  edmRequired: boolean;
  wireCutRequired: boolean;
  vmcRequired: boolean;
  otherCapabilityNotes: string | null;
  cavityCount: number | null;
  surfaceFinish: string | null;
  toleranceClass: string | null;
  cycleTimeEstimateSec: string | null;
  subcontractingRequired: boolean;
  riskLevel: DfmRiskLevel | null;
  engineeringSummary: string | null;
  conditionsSummary: string | null;
  technicalNotes: string | null;
  supplementalAttributes: Record<string, string | number | boolean | null> | null;
  clarificationReason: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  submittedAt: Date | null;
  submittedBy: string | null;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DfmObservationRecord {
  id: string;
  dfmReviewId: string;
  rfqItemId: string;
  drawingRevisionId: string | null;
  category: DfmObservationCategory;
  severity: DfmObservationSeverity;
  title: string;
  description: string;
  requiresCustomerClarification: boolean;
  resolutionStatus: DfmObservationResolutionStatus;
  resolutionNotes: string | null;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DfmQueueItemSummary {
  rfqItemId: string;
  rfqId: string;
  rfqNumber: string;
  rfqStatus: RfqStatus;
  rfqDate: Date;
  submissionDeadline: Date | null;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  toolingType: string | null;
  itemStatus: RfqItemStatus;
  customer: {
    id: string;
    customerCode: string;
    name: string;
  };
  enquiry: {
    id: string;
    enquiryNumber: string;
    status: EnquiryStatus;
  } | null;
  activeReview: {
    id: string;
    dfmNumber: string;
    reviewCycleNumber: number;
    status: DfmReviewStatus;
    riskLevel: DfmRiskLevel | null;
    feasibilityOutcome: DfmFeasibilityOutcome | null;
    assignedEngineer: { id: string; email: string } | null;
    createdAt: Date;
  } | null;
}

export interface DfmItemContextRecord {
  item: RfqItemRecord;
  rfq: {
    id: string;
    rfqNumber: string;
    customerRfqRef: string | null;
    status: RfqStatus;
    rfqDate: Date;
    submissionDeadline: Date | null;
    currency: string;
    assignedToUserId: string | null;
    enquiryId: string | null;
  };
  customer: {
    id: string;
    customerCode: string;
    name: string;
    isActive: boolean;
  };
  enquiry: {
    id: string;
    enquiryNumber: string;
    subject: string;
    status: EnquiryStatus;
    assignedToUserId: string | null;
  } | null;
  drawingRevisions: DrawingRevisionRecord[];
  reviews: DfmReviewRecord[];
  activeReview: DfmReviewDetailRecord | null;
}

export interface DfmReviewDetailRecord extends DfmReviewRecord {
  assignedEngineer: { id: string; email: string } | null;
  targetRevision: DrawingRevisionRecord | null;
  observations: DfmObservationRecord[];
}

export interface EngineeringPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DfmQueueFilters {
  page?: number;
  limit?: number;
  search?: string;
  rfqId?: string;
  rfqStatus?: RfqStatus;
  itemStatus?: RfqItemStatus;
  reviewStatus?: DfmReviewStatus;
  assignedEngineerId?: string;
  unassignedOnly?: boolean;
  riskLevel?: DfmRiskLevel;
  deadlineFrom?: Date;
  deadlineTo?: Date;
  createdFrom?: Date;
  createdTo?: Date;
  sortBy?:
    | 'rfqDate'
    | 'submissionDeadline'
    | 'dfmCreatedAt'
    | 'rfqNumber'
    | 'lineNumber'
    | 'reviewStatus'
    | 'riskLevel';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateDfmReviewRepoInput {
  dfmNumber: string;
  rfqId: string;
  rfqItemId: string;
  reviewCycleNumber: number;
  targetRevisionId: string | null;
  noDrawingWaiverReason: string | null;
  supersedesReviewId: string | null;
  status: DfmReviewStatus;
  assignedEngineerId: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateDfmReviewRepoInput {
  targetRevisionId?: string | null;
  noDrawingWaiverReason?: string | null;
  status?: DfmReviewStatus;
  assignedEngineerId?: string | null;
  feasibilityOutcome?: DfmFeasibilityOutcome | null;
  recommendedMaterial?: string | null;
  materialHardness?: string | null;
  materialThicknessMm?: string | null;
  materialWidthMm?: string | null;
  surfaceTreatment?: string | null;
  recommendedProcess?: string | null;
  recommendedToolingType?: string | null;
  estimatedPressTonnage?: string | null;
  machineClass?: string | null;
  machineCapacityNotes?: string | null;
  bedSizeRequirementMm?: string | null;
  shutHeightMm?: string | null;
  edmRequired?: boolean;
  wireCutRequired?: boolean;
  vmcRequired?: boolean;
  otherCapabilityNotes?: string | null;
  cavityCount?: number | null;
  surfaceFinish?: string | null;
  toleranceClass?: string | null;
  cycleTimeEstimateSec?: string | null;
  subcontractingRequired?: boolean;
  riskLevel?: DfmRiskLevel | null;
  engineeringSummary?: string | null;
  conditionsSummary?: string | null;
  technicalNotes?: string | null;
  supplementalAttributes?: Record<string, string | number | boolean | null> | null;
  clarificationReason?: string | null;
  rejectionReason?: string | null;
  cancellationReason?: string | null;
  submittedAt?: Date | null;
  submittedBy?: string | null;
  reviewedAt?: Date | null;
  reviewedBy?: string | null;
  approvedAt?: Date | null;
  approvedBy?: string | null;
  updatedBy: string;
}

export interface CreateDrawingRevisionRepoInput {
  rfqItemId: string;
  documentId: string;
  seriesKey: string;
  drawingType: DrawingType;
  revisionCode: string;
  revisionNumber: number;
  changeSummary: string | null;
  isCustomerSupplied: boolean;
  createdBy: string;
}

export interface CreateDfmObservationRepoInput {
  dfmReviewId: string;
  rfqItemId: string;
  drawingRevisionId: string | null;
  category: DfmObservationCategory;
  severity: DfmObservationSeverity;
  title: string;
  description: string;
  requiresCustomerClarification: boolean;
  createdBy: string;
}

export interface UpdateDfmObservationRepoInput {
  drawingRevisionId?: string | null;
  category?: DfmObservationCategory;
  severity?: DfmObservationSeverity;
  title?: string;
  description?: string;
  requiresCustomerClarification?: boolean;
  resolutionStatus?: DfmObservationResolutionStatus;
  resolutionNotes?: string | null;
  resolvedAt?: Date | null;
  resolvedBy?: string | null;
  updatedBy: string;
}

export interface EngineeringRepositoryContract {
  findRfqItemScopeHint(
    rfqItemId: string,
    tx?: DbExecutor,
  ): Promise<{ rfqId: string; enquiryId: string | null } | null>;
  findReviewScopeHint(
    reviewId: string,
    tx?: DbExecutor,
  ): Promise<{ rfqId: string; rfqItemId: string; enquiryId: string | null } | null>;
  findEnquiryForUpdate(
    enquiryId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; enquiryNumber: string; status: EnquiryStatus; assignedToUserId: string | null } | null>;
  updateEnquiryStatus(
    enquiryId: string,
    status: EnquiryStatus,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<void>;
  findRfqForUpdate(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null>;
  updateRfqStatus(
    rfqId: string,
    status: RfqStatus,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<RfqRecord>;
  findRfqItemForUpdate(rfqItemId: string, tx: DbExecutor): Promise<RfqItemRecord | null>;
  listRfqItemsForRfq(rfqId: string, tx: DbExecutor): Promise<RfqItemRecord[]>;
  updateRfqItemStatus(
    rfqItemId: string,
    status: RfqItemStatus,
    tx: DbExecutor,
  ): Promise<RfqItemRecord>;
  findUserByIdForShare(
    userId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; email: string; status: 'ACTIVE' | 'DISABLED' | 'LOCKED' } | null>;

  listQueue(
    filters: DfmQueueFilters,
    tx?: DbExecutor,
  ): Promise<{ items: DfmQueueItemSummary[]; meta: EngineeringPaginationMeta }>;
  getItemContext(rfqItemId: string, tx?: DbExecutor): Promise<DfmItemContextRecord | null>;

  findReviewById(reviewId: string, tx?: DbExecutor): Promise<DfmReviewDetailRecord | null>;
  findReviewByIdForUpdate(reviewId: string, tx: DbExecutor): Promise<DfmReviewRecord | null>;
  findActiveReviewByItemForUpdate(rfqItemId: string, tx: DbExecutor): Promise<DfmReviewRecord | null>;
  findMaxReviewCycleForItem(rfqItemId: string, tx: DbExecutor): Promise<number>;
  createReview(input: CreateDfmReviewRepoInput, tx: DbExecutor): Promise<DfmReviewRecord>;
  updateReview(
    reviewId: string,
    input: UpdateDfmReviewRepoInput,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord>;

  listDrawingRevisions(rfqItemId: string, tx?: DbExecutor): Promise<DrawingRevisionRecord[]>;
  findDrawingRevisionById(
    rfqItemId: string,
    revisionId: string,
    tx?: DbExecutor,
  ): Promise<DrawingRevisionRecord | null>;
  findDrawingRevisionByIdForUpdate(
    rfqItemId: string,
    revisionId: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord | null>;
  findSeriesRevisionsForUpdate(
    rfqItemId: string,
    seriesKey: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord[]>;
  findDocumentLinkedToItemForShare(
    rfqItemId: string,
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; isActive: boolean; originalFilename: string } | null>;
  findRevisionByDocumentIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string } | null>;
  createDrawingRevision(
    input: CreateDrawingRevisionRepoInput,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord>;
  supersedeDrawingRevision(
    revisionId: string,
    supersededByRevisionId: string,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord>;
  voidDrawingRevision(
    revisionId: string,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord>;
  isRevisionReferencedByAnyReviewOrObservation(
    revisionId: string,
    tx: DbExecutor,
  ): Promise<boolean>;

  listObservations(reviewId: string, tx?: DbExecutor): Promise<DfmObservationRecord[]>;
  findObservationByIdForUpdate(
    reviewId: string,
    observationId: string,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord | null>;
  createObservation(
    input: CreateDfmObservationRepoInput,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord>;
  updateObservation(
    reviewId: string,
    observationId: string,
    input: UpdateDfmObservationRepoInput,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord>;
}

interface PgErrorShape {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

export function extractEngineeringPgError(error: unknown): {
  code?: string;
  constraint?: string;
} {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const candidate = current as PgErrorShape;
    if (typeof candidate.code === 'string') {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === 'string' ? candidate.constraint : undefined,
      };
    }
    current = candidate.cause;
  }
  return {};
}

export function translateEngineeringDbError(error: unknown): never {
  const { code, constraint } = extractEngineeringPgError(error);
  const attachCause = (apiErr: ApiError): never => {
    const details =
      apiErr.details && typeof apiErr.details === 'object'
        ? { ...(apiErr.details as Record<string, unknown>), pgCode: code, constraint }
        : { pgCode: code, constraint };
    const enriched = new ApiError(apiErr.statusCode, apiErr.message, apiErr.code, details);
    (enriched as Error & { cause?: unknown }).cause = error;
    throw enriched;
  };

  if (code === '23505') {
    if (constraint === 'dfm_reviews_dfm_number_uq') {
      attachCause(ApiError.conflict('Generated DFM number already exists'));
    }
    if (constraint === 'dfm_reviews_active_item_uq') {
      attachCause(ApiError.conflict('An active DFM review already exists for this RFQ item'));
    }
    if (constraint === 'dfm_reviews_item_cycle_uq') {
      attachCause(ApiError.conflict('DFM review cycle number conflicts with an existing cycle'));
    }
    if (constraint === 'eng_draw_rev_active_series_uq') {
      attachCause(
        ApiError.conflict('An active drawing revision already exists for this drawing series'),
      );
    }
    if (constraint === 'eng_draw_rev_series_num_uq') {
      attachCause(ApiError.conflict('Drawing revision number already exists in this series'));
    }
    if (constraint === 'eng_draw_rev_series_code_uq') {
      attachCause(ApiError.conflict('Drawing revision code already exists in this series'));
    }
    if (constraint === 'eng_draw_rev_document_uq') {
      attachCause(
        ApiError.conflict('Document is already registered as an engineering drawing revision'),
      );
    }
    attachCause(ApiError.conflict('Engineering record conflicts with an existing unique constraint'));
  }

  if (code === '23503') {
    if (constraint === 'dfm_reviews_target_revision_fk' || constraint === 'dfm_observations_revision_item_fk') {
      attachCause(
        ApiError.badRequest('Selected drawing revision does not belong to the target RFQ item'),
      );
    }
    if (constraint === 'dfm_reviews_rfq_item_fk') {
      attachCause(ApiError.badRequest('RFQ item does not belong to the referenced RFQ'));
    }
    attachCause(ApiError.badRequest('Referenced RFQ, item, revision, or user does not exist'));
  }

  if (code === '23514') {
    if (constraint === 'dfm_reviews_approval_consistency_chk') {
      attachCause(ApiError.badRequest('DFM review approval metadata violates integrity constraints'));
    }
    if (constraint === 'dfm_reviews_rejection_reason_chk') {
      attachCause(ApiError.badRequest('Rejection reason is required when rejecting a DFM review'));
    }
    if (constraint === 'dfm_reviews_submission_consistency_chk') {
      attachCause(
        ApiError.badRequest('DFM review submission requires outcome, drawing revision or waiver'),
      );
    }
    if (constraint === 'dfm_observations_waive_notes_chk') {
      attachCause(ApiError.badRequest('Waiving an observation requires resolution rationale'));
    }
    attachCause(ApiError.badRequest('Engineering data violates a database check constraint'));
  }

  throw error;
}

function buildQueueWhereClause(filters: DfmQueueFilters): SQL | undefined {
  const conditions: SQL[] = [ne(rfqItems.status, 'CANCELLED')];

  if (filters.rfqId) {
    conditions.push(eq(rfqItems.rfqId, filters.rfqId));
  }
  if (filters.rfqStatus) {
    conditions.push(eq(rfqs.status, filters.rfqStatus));
  } else {
    conditions.push(ne(rfqs.status, 'CANCELLED'), ne(rfqs.status, 'CLOSED'));
  }
  if (filters.itemStatus) {
    conditions.push(eq(rfqItems.status, filters.itemStatus));
  }
  if (filters.reviewStatus) {
    conditions.push(eq(dfmReviews.status, filters.reviewStatus));
  }
  if (filters.unassignedOnly) {
    conditions.push(isNull(dfmReviews.assignedEngineerId));
  } else if (filters.assignedEngineerId) {
    conditions.push(eq(dfmReviews.assignedEngineerId, filters.assignedEngineerId));
  }
  if (filters.riskLevel) {
    conditions.push(eq(dfmReviews.riskLevel, filters.riskLevel));
  }
  if (filters.deadlineFrom) {
    conditions.push(gte(rfqs.submissionDeadline, filters.deadlineFrom));
  }
  if (filters.deadlineTo) {
    conditions.push(lte(rfqs.submissionDeadline, filters.deadlineTo));
  }
  if (filters.createdFrom) {
    conditions.push(gte(dfmReviews.createdAt, filters.createdFrom));
  }
  if (filters.createdTo) {
    conditions.push(lte(dfmReviews.createdAt, filters.createdTo));
  }

  const search = filters.search?.trim();
  if (search) {
    const pattern = `%${escapeIlikePattern(search)}%`;
    conditions.push(
      or(
        ilike(rfqs.rfqNumber, pattern),
        ilike(customers.name, pattern),
        ilike(customers.customerCode, pattern),
        ilike(rfqItems.customerPartNumber, pattern),
        ilike(rfqItems.partName, pattern),
        ilike(dfmReviews.dfmNumber, pattern),
      )!,
    );
  }

  return and(...conditions);
}

function resolveQueueSortColumn(sortBy: DfmQueueFilters['sortBy']) {
  switch (sortBy) {
    case 'submissionDeadline':
      return rfqs.submissionDeadline;
    case 'dfmCreatedAt':
      return dfmReviews.createdAt;
    case 'rfqNumber':
      return rfqs.rfqNumber;
    case 'lineNumber':
      return rfqItems.lineNumber;
    case 'reviewStatus':
      return dfmReviews.status;
    case 'riskLevel':
      return dfmReviews.riskLevel;
    case 'rfqDate':
    default:
      return rfqs.rfqDate;
  }
}

export class EngineeringRepository implements EngineeringRepositoryContract {
  private executor(tx?: DbExecutor): DbExecutor {
    return tx ?? getDb();
  }

  async findRfqItemScopeHint(
    rfqItemId: string,
    tx?: DbExecutor,
  ): Promise<{ rfqId: string; enquiryId: string | null } | null> {
    const db = this.executor(tx);
    const [row] = await db
      .select({
        rfqId: rfqItems.rfqId,
        enquiryId: rfqs.enquiryId,
      })
      .from(rfqItems)
      .innerJoin(rfqs, eq(rfqs.id, rfqItems.rfqId))
      .where(eq(rfqItems.id, rfqItemId))
      .limit(1);

    return row ?? null;
  }

  async findReviewScopeHint(
    reviewId: string,
    tx?: DbExecutor,
  ): Promise<{ rfqId: string; rfqItemId: string; enquiryId: string | null } | null> {
    const db = this.executor(tx);
    const [row] = await db
      .select({
        rfqId: dfmReviews.rfqId,
        rfqItemId: dfmReviews.rfqItemId,
        enquiryId: rfqs.enquiryId,
      })
      .from(dfmReviews)
      .innerJoin(rfqs, eq(rfqs.id, dfmReviews.rfqId))
      .where(eq(dfmReviews.id, reviewId))
      .limit(1);

    return row ?? null;
  }

  async findEnquiryForUpdate(enquiryId: string, tx: DbExecutor) {
    const [row] = await tx
      .select({
        id: enquiries.id,
        enquiryNumber: enquiries.enquiryNumber,
        status: enquiries.status,
        assignedToUserId: enquiries.assignedToUserId,
      })
      .from(enquiries)
      .where(eq(enquiries.id, enquiryId))
      .limit(1)
      .for('update');

    return row ?? null;
  }

  async updateEnquiryStatus(
    enquiryId: string,
    status: EnquiryStatus,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<void> {
    await tx
      .update(enquiries)
      .set({
        status,
        updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(enquiries.id, enquiryId));
  }

  async findRfqForUpdate(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null> {
    const [row] = await tx
      .select()
      .from(rfqs)
      .where(eq(rfqs.id, rfqId))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async updateRfqStatus(
    rfqId: string,
    status: RfqStatus,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<RfqRecord> {
    try {
      const [updated] = await tx
        .update(rfqs)
        .set({
          status,
          updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(rfqs.id, rfqId))
        .returning();
      if (!updated) throw ApiError.notFound('RFQ not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async findRfqItemForUpdate(rfqItemId: string, tx: DbExecutor): Promise<RfqItemRecord | null> {
    const [row] = await tx
      .select()
      .from(rfqItems)
      .where(eq(rfqItems.id, rfqItemId))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async listRfqItemsForRfq(rfqId: string, tx: DbExecutor): Promise<RfqItemRecord[]> {
    return tx
      .select()
      .from(rfqItems)
      .where(eq(rfqItems.rfqId, rfqId))
      .orderBy(asc(rfqItems.lineNumber), asc(rfqItems.id));
  }

  async updateRfqItemStatus(
    rfqItemId: string,
    status: RfqItemStatus,
    tx: DbExecutor,
  ): Promise<RfqItemRecord> {
    try {
      const [updated] = await tx
        .update(rfqItems)
        .set({
          status,
          updatedAt: new Date(),
        })
        .where(eq(rfqItems.id, rfqItemId))
        .returning();
      if (!updated) throw ApiError.notFound('RFQ item not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async findUserByIdForShare(userId: string, tx: DbExecutor) {
    const [row] = await tx
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async listQueue(
    filters: DfmQueueFilters,
    tx?: DbExecutor,
  ): Promise<{ items: DfmQueueItemSummary[]; meta: EngineeringPaginationMeta }> {
    const db = this.executor(tx);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;
    const whereClause = buildQueueWhereClause(filters);

    const activeJoinCond = and(
      eq(dfmReviews.rfqItemId, rfqItems.id),
      sql`${dfmReviews.status} NOT IN ('APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED')`,
    );

    const countRows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(rfqItems)
      .innerJoin(rfqs, eq(rfqs.id, rfqItems.rfqId))
      .innerJoin(customers, eq(customers.id, rfqs.customerId))
      .leftJoin(enquiries, eq(enquiries.id, rfqs.enquiryId))
      .leftJoin(dfmReviews, activeJoinCond)
      .where(whereClause);

    const total = Number(countRows[0]?.total ?? 0);
    const sortCol = resolveQueueSortColumn(filters.sortBy);
    const sortDir = filters.sortOrder === 'asc' ? asc(sortCol) : desc(sortCol);

    const rows = await db
      .select({
        rfqItemId: rfqItems.id,
        rfqId: rfqs.id,
        rfqNumber: rfqs.rfqNumber,
        rfqStatus: rfqs.status,
        rfqDate: rfqs.rfqDate,
        submissionDeadline: rfqs.submissionDeadline,
        lineNumber: rfqItems.lineNumber,
        customerPartNumber: rfqItems.customerPartNumber,
        partName: rfqItems.partName,
        materialSpec: rfqItems.materialSpec,
        quantity: rfqItems.quantity,
        uom: rfqItems.uom,
        toolingType: rfqItems.toolingType,
        itemStatus: rfqItems.status,
        customer: {
          id: customers.id,
          customerCode: customers.customerCode,
          name: customers.name,
        },
        enquiry: {
          id: enquiries.id,
          enquiryNumber: enquiries.enquiryNumber,
          status: enquiries.status,
        },
        activeReview: {
          id: dfmReviews.id,
          dfmNumber: dfmReviews.dfmNumber,
          reviewCycleNumber: dfmReviews.reviewCycleNumber,
          status: dfmReviews.status,
          riskLevel: dfmReviews.riskLevel,
          feasibilityOutcome: dfmReviews.feasibilityOutcome,
          createdAt: dfmReviews.createdAt,
        },
        engineer: {
          id: users.id,
          email: users.email,
        },
      })
      .from(rfqItems)
      .innerJoin(rfqs, eq(rfqs.id, rfqItems.rfqId))
      .innerJoin(customers, eq(customers.id, rfqs.customerId))
      .leftJoin(enquiries, eq(enquiries.id, rfqs.enquiryId))
      .leftJoin(dfmReviews, activeJoinCond)
      .leftJoin(users, eq(users.id, dfmReviews.assignedEngineerId))
      .where(whereClause)
      .orderBy(sortDir, asc(rfqItems.lineNumber), asc(rfqItems.id))
      .limit(limit)
      .offset(offset);

    return {
      items: rows.map((row) => ({
        rfqItemId: row.rfqItemId,
        rfqId: row.rfqId,
        rfqNumber: row.rfqNumber,
        rfqStatus: row.rfqStatus,
        rfqDate: row.rfqDate,
        submissionDeadline: row.submissionDeadline,
        lineNumber: row.lineNumber,
        customerPartNumber: row.customerPartNumber,
        partName: row.partName,
        materialSpec: row.materialSpec,
        quantity: row.quantity,
        uom: row.uom,
        toolingType: row.toolingType,
        itemStatus: row.itemStatus,
        customer: row.customer,
        enquiry: row.enquiry?.id ? row.enquiry : null,
        activeReview: row.activeReview?.id
          ? {
              ...row.activeReview,
              assignedEngineer: row.engineer?.id ? row.engineer : null,
            }
          : null,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getItemContext(rfqItemId: string, tx?: DbExecutor): Promise<DfmItemContextRecord | null> {
    const db = this.executor(tx);
    const [row] = await db
      .select({
        item: rfqItems,
        rfq: {
          id: rfqs.id,
          rfqNumber: rfqs.rfqNumber,
          customerRfqRef: rfqs.customerRfqRef,
          status: rfqs.status,
          rfqDate: rfqs.rfqDate,
          submissionDeadline: rfqs.submissionDeadline,
          currency: rfqs.currency,
          assignedToUserId: rfqs.assignedToUserId,
          enquiryId: rfqs.enquiryId,
        },
        customer: {
          id: customers.id,
          customerCode: customers.customerCode,
          name: customers.name,
          isActive: customers.isActive,
        },
        enquiry: {
          id: enquiries.id,
          enquiryNumber: enquiries.enquiryNumber,
          subject: enquiries.subject,
          status: enquiries.status,
          assignedToUserId: enquiries.assignedToUserId,
        },
      })
      .from(rfqItems)
      .innerJoin(rfqs, eq(rfqs.id, rfqItems.rfqId))
      .innerJoin(customers, eq(customers.id, rfqs.customerId))
      .leftJoin(enquiries, eq(enquiries.id, rfqs.enquiryId))
      .where(eq(rfqItems.id, rfqItemId))
      .limit(1);

    if (!row) return null;

    const [revisions, rawReviews] = await Promise.all([
      this.listDrawingRevisions(rfqItemId, db),
      db
        .select()
        .from(dfmReviews)
        .where(eq(dfmReviews.rfqItemId, rfqItemId))
        .orderBy(desc(dfmReviews.reviewCycleNumber), asc(dfmReviews.id)),
    ]);

    const hydratedReviews = (
      await Promise.all(rawReviews.map((r) => this.findReviewById(r.id, db)))
    ).filter((r): r is DfmReviewDetailRecord => r !== null);

    const activeReview =
      hydratedReviews.find(
        (r) => !['APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED'].includes(r.status),
      ) ?? null;

    return {
      item: row.item,
      rfq: row.rfq,
      customer: row.customer,
      enquiry: row.enquiry?.id ? row.enquiry : null,
      drawingRevisions: revisions,
      reviews: hydratedReviews,
      activeReview,
    };
  }

  async findReviewById(reviewId: string, tx?: DbExecutor): Promise<DfmReviewDetailRecord | null> {
    const db = this.executor(tx);
    const [row] = await db
      .select({
        review: dfmReviews,
        engineer: {
          id: users.id,
          email: users.email,
        },
      })
      .from(dfmReviews)
      .leftJoin(users, eq(users.id, dfmReviews.assignedEngineerId))
      .where(eq(dfmReviews.id, reviewId))
      .limit(1);

    if (!row) return null;

    const [observations, targetRevision] = await Promise.all([
      this.listObservations(reviewId, db),
      row.review.targetRevisionId
        ? this.findDrawingRevisionById(row.review.rfqItemId, row.review.targetRevisionId, db)
        : Promise.resolve(null),
    ]);

    return {
      ...row.review,
      assignedEngineer: row.engineer?.id ? row.engineer : null,
      targetRevision,
      observations,
    };
  }

  async findReviewByIdForUpdate(reviewId: string, tx: DbExecutor): Promise<DfmReviewRecord | null> {
    const [row] = await tx
      .select()
      .from(dfmReviews)
      .where(eq(dfmReviews.id, reviewId))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findActiveReviewByItemForUpdate(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord | null> {
    const [row] = await tx
      .select()
      .from(dfmReviews)
      .where(
        and(
          eq(dfmReviews.rfqItemId, rfqItemId),
          sql`${dfmReviews.status} NOT IN ('APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED')`,
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findMaxReviewCycleForItem(rfqItemId: string, tx: DbExecutor): Promise<number> {
    const [row] = await tx
      .select({
        maxCycle: sql<number>`coalesce(max(${dfmReviews.reviewCycleNumber}), 0)::int`,
      })
      .from(dfmReviews)
      .where(eq(dfmReviews.rfqItemId, rfqItemId));
    return Number(row?.maxCycle ?? 0);
  }

  async createReview(
    input: CreateDfmReviewRepoInput,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord> {
    try {
      const [created] = await tx
        .insert(dfmReviews)
        .values({
          dfmNumber: input.dfmNumber,
          rfqId: input.rfqId,
          rfqItemId: input.rfqItemId,
          reviewCycleNumber: input.reviewCycleNumber,
          targetRevisionId: input.targetRevisionId,
          noDrawingWaiverReason: input.noDrawingWaiverReason,
          supersedesReviewId: input.supersedesReviewId,
          status: input.status,
          assignedEngineerId: input.assignedEngineerId,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
        })
        .returning();
      return created;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async updateReview(
    reviewId: string,
    input: UpdateDfmReviewRepoInput,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord> {
    const patch: Record<string, unknown> = {
      updatedBy: input.updatedBy,
      updatedAt: new Date(),
    };

    const assignableKeys: Array<keyof UpdateDfmReviewRepoInput> = [
      'targetRevisionId',
      'noDrawingWaiverReason',
      'status',
      'assignedEngineerId',
      'feasibilityOutcome',
      'recommendedMaterial',
      'materialHardness',
      'materialThicknessMm',
      'materialWidthMm',
      'surfaceTreatment',
      'recommendedProcess',
      'recommendedToolingType',
      'estimatedPressTonnage',
      'machineClass',
      'machineCapacityNotes',
      'bedSizeRequirementMm',
      'shutHeightMm',
      'edmRequired',
      'wireCutRequired',
      'vmcRequired',
      'otherCapabilityNotes',
      'cavityCount',
      'surfaceFinish',
      'toleranceClass',
      'cycleTimeEstimateSec',
      'subcontractingRequired',
      'riskLevel',
      'engineeringSummary',
      'conditionsSummary',
      'technicalNotes',
      'supplementalAttributes',
      'clarificationReason',
      'rejectionReason',
      'cancellationReason',
      'submittedAt',
      'submittedBy',
      'reviewedAt',
      'reviewedBy',
      'approvedAt',
      'approvedBy',
    ];
    for (const key of assignableKeys) {
      if (input[key] !== undefined) {
        patch[key] = input[key];
      }
    }

    try {
      const [updated] = await tx
        .update(dfmReviews)
        .set(patch)
        .where(eq(dfmReviews.id, reviewId))
        .returning();
      if (!updated) throw ApiError.notFound('DFM review not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async listDrawingRevisions(
    rfqItemId: string,
    tx?: DbExecutor,
  ): Promise<DrawingRevisionRecord[]> {
    const db = this.executor(tx);
    const rows = await db
      .select({
        revision: engineeringDrawingRevisions,
        document: {
          id: documents.id,
          originalFilename: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
        },
      })
      .from(engineeringDrawingRevisions)
      .innerJoin(documents, eq(documents.id, engineeringDrawingRevisions.documentId))
      .where(eq(engineeringDrawingRevisions.rfqItemId, rfqItemId))
      .orderBy(
        asc(engineeringDrawingRevisions.seriesKey),
        desc(engineeringDrawingRevisions.revisionNumber),
        asc(engineeringDrawingRevisions.id),
      );

    return rows.map((r) => ({
      ...r.revision,
      document: r.document,
    }));
  }

  async findDrawingRevisionById(
    rfqItemId: string,
    revisionId: string,
    tx?: DbExecutor,
  ): Promise<DrawingRevisionRecord | null> {
    const db = this.executor(tx);
    const [row] = await db
      .select({
        revision: engineeringDrawingRevisions,
        document: {
          id: documents.id,
          originalFilename: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
        },
      })
      .from(engineeringDrawingRevisions)
      .innerJoin(documents, eq(documents.id, engineeringDrawingRevisions.documentId))
      .where(
        and(
          eq(engineeringDrawingRevisions.id, revisionId),
          eq(engineeringDrawingRevisions.rfqItemId, rfqItemId),
        ),
      )
      .limit(1);

    return row ? { ...row.revision, document: row.document } : null;
  }

  async findDrawingRevisionByIdForUpdate(
    rfqItemId: string,
    revisionId: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord | null> {
    const [row] = await tx
      .select()
      .from(engineeringDrawingRevisions)
      .where(
        and(
          eq(engineeringDrawingRevisions.id, revisionId),
          eq(engineeringDrawingRevisions.rfqItemId, rfqItemId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findSeriesRevisionsForUpdate(
    rfqItemId: string,
    seriesKey: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord[]> {
    return tx
      .select()
      .from(engineeringDrawingRevisions)
      .where(
        and(
          eq(engineeringDrawingRevisions.rfqItemId, rfqItemId),
          eq(engineeringDrawingRevisions.seriesKey, seriesKey),
        ),
      )
      .orderBy(desc(engineeringDrawingRevisions.revisionNumber))
      .for('update');
  }

  async findDocumentLinkedToItemForShare(
    rfqItemId: string,
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; isActive: boolean; originalFilename: string } | null> {
    const [row] = await tx
      .select({
        id: documents.id,
        isActive: documents.isActive,
        originalFilename: documents.originalFilename,
      })
      .from(documents)
      .innerJoin(commercialDocumentLinks, eq(commercialDocumentLinks.documentId, documents.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(commercialDocumentLinks.rfqItemId, rfqItemId),
        ),
      )
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async findRevisionByDocumentIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string } | null> {
    const [row] = await tx
      .select({ id: engineeringDrawingRevisions.id })
      .from(engineeringDrawingRevisions)
      .where(eq(engineeringDrawingRevisions.documentId, documentId))
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async createDrawingRevision(
    input: CreateDrawingRevisionRepoInput,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord> {
    try {
      const [created] = await tx
        .insert(engineeringDrawingRevisions)
        .values({
          rfqItemId: input.rfqItemId,
          documentId: input.documentId,
          seriesKey: input.seriesKey,
          drawingType: input.drawingType,
          revisionCode: input.revisionCode,
          revisionNumber: input.revisionNumber,
          status: 'ACTIVE',
          supersededByRevisionId: null,
          changeSummary: input.changeSummary,
          isCustomerSupplied: input.isCustomerSupplied,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return created;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async supersedeDrawingRevision(
    revisionId: string,
    supersededByRevisionId: string,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord> {
    try {
      const [updated] = await tx
        .update(engineeringDrawingRevisions)
        .set({
          status: 'SUPERSEDED',
          supersededByRevisionId,
          updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(engineeringDrawingRevisions.id, revisionId))
        .returning();
      if (!updated) throw ApiError.notFound('Drawing revision not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async voidDrawingRevision(
    revisionId: string,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord> {
    try {
      const [updated] = await tx
        .update(engineeringDrawingRevisions)
        .set({
          status: 'VOIDED',
          updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(engineeringDrawingRevisions.id, revisionId))
        .returning();
      if (!updated) throw ApiError.notFound('Drawing revision not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async isRevisionReferencedByAnyReviewOrObservation(
    revisionId: string,
    tx: DbExecutor,
  ): Promise<boolean> {
    const [reviewRef] = await tx
      .select({ id: dfmReviews.id })
      .from(dfmReviews)
      .where(eq(dfmReviews.targetRevisionId, revisionId))
      .limit(1);
    if (reviewRef) return true;

    const [obsRef] = await tx
      .select({ id: dfmObservations.id })
      .from(dfmObservations)
      .where(eq(dfmObservations.drawingRevisionId, revisionId))
      .limit(1);
    return Boolean(obsRef);
  }

  async listObservations(reviewId: string, tx?: DbExecutor): Promise<DfmObservationRecord[]> {
    const db = this.executor(tx);
    return db
      .select()
      .from(dfmObservations)
      .where(eq(dfmObservations.dfmReviewId, reviewId))
      .orderBy(asc(dfmObservations.createdAt), asc(dfmObservations.id));
  }

  async findObservationByIdForUpdate(
    reviewId: string,
    observationId: string,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord | null> {
    const [row] = await tx
      .select()
      .from(dfmObservations)
      .where(
        and(
          eq(dfmObservations.id, observationId),
          eq(dfmObservations.dfmReviewId, reviewId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async createObservation(
    input: CreateDfmObservationRepoInput,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord> {
    try {
      const [created] = await tx
        .insert(dfmObservations)
        .values({
          dfmReviewId: input.dfmReviewId,
          rfqItemId: input.rfqItemId,
          drawingRevisionId: input.drawingRevisionId,
          category: input.category,
          severity: input.severity,
          title: input.title,
          description: input.description,
          requiresCustomerClarification: input.requiresCustomerClarification,
          resolutionStatus: 'OPEN',
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return created;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }

  async updateObservation(
    reviewId: string,
    observationId: string,
    input: UpdateDfmObservationRepoInput,
    tx: DbExecutor,
  ): Promise<DfmObservationRecord> {
    const patch: Record<string, unknown> = {
      updatedBy: input.updatedBy,
      updatedAt: new Date(),
    };
    if (input.drawingRevisionId !== undefined) patch.drawingRevisionId = input.drawingRevisionId;
    if (input.category !== undefined) patch.category = input.category;
    if (input.severity !== undefined) patch.severity = input.severity;
    if (input.title !== undefined) patch.title = input.title;
    if (input.description !== undefined) patch.description = input.description;
    if (input.requiresCustomerClarification !== undefined) {
      patch.requiresCustomerClarification = input.requiresCustomerClarification;
    }
    if (input.resolutionStatus !== undefined) patch.resolutionStatus = input.resolutionStatus;
    if (input.resolutionNotes !== undefined) patch.resolutionNotes = input.resolutionNotes;
    if (input.resolvedAt !== undefined) patch.resolvedAt = input.resolvedAt;
    if (input.resolvedBy !== undefined) patch.resolvedBy = input.resolvedBy;

    try {
      const [updated] = await tx
        .update(dfmObservations)
        .set(patch)
        .where(
          and(
            eq(dfmObservations.id, observationId),
            eq(dfmObservations.dfmReviewId, reviewId),
          ),
        )
        .returning();
      if (!updated) throw ApiError.notFound('DFM observation not found');
      return updated;
    } catch (error) {
      translateEngineeringDbError(error);
    }
  }
}

export const engineeringRepository = new EngineeringRepository();
