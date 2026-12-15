import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import {
  costingRepository,
  type AffectedCostingForInvalidation,
} from '../costing/costing.repository.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import type { PublicDocumentMetadata } from '../documents/document.repository.js';
import { documentService } from '../documents/document.service.js';
import type { StreamedUploadResult } from '../documents/uploadStream.service.js';
import { enquiryRepository, type EnquiryRepositoryContract } from '../enquiries/enquiry.repository.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import { type RfqItemRecord, type RfqRecord, type RfqStatus } from '../rfqs/rfq.repository.js';
import {
  engineeringRepository,
  type DfmItemContextRecord,
  type DfmObservationRecord,
  type DfmQueueFilters,
  type DfmQueueItemSummary,
  type DfmReviewDetailRecord,
  type DfmReviewRecord,
  type DfmReviewStatus,
  type DrawingRevisionRecord,
  type EngineeringPaginationMeta,
  type EngineeringRepositoryContract,
  type EnquiryStatus,
} from './engineering.repository.js';
import type {
  AssignDfmReviewInput,
  CreateDfmObservationInput,
  OptionalNoteInput,
  ReasonRequiredInput,
  RegisterDrawingRevisionMetadata,
  RegisterExistingDocRevisionInput,
  ReopenDfmReviewInput,
  ResolveDfmObservationInput,
  StartDfmReviewInput,
  UpdateDfmAssessmentInput,
  UpdateDfmObservationInput,
} from './engineering.validation.js';

export const DFM_DOCUMENT_TYPE = 'DFM_REVIEW';

export const DFM_EDITABLE_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'CLARIFICATION_REQUIRED',
] as const satisfies readonly DfmReviewStatus[];

export const DFM_ASSIGNABLE_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'CLARIFICATION_REQUIRED',
  'SUBMITTED_FOR_APPROVAL',
] as const satisfies readonly DfmReviewStatus[];

export const DFM_TERMINAL_STATUSES = [
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'SUPERSEDED',
] as const satisfies readonly DfmReviewStatus[];

export const DFM_STATUS_TRANSITIONS: Record<DfmReviewStatus, readonly DfmReviewStatus[]> = {
  DRAFT: ['IN_REVIEW', 'CANCELLED'],
  IN_REVIEW: ['CLARIFICATION_REQUIRED', 'SUBMITTED_FOR_APPROVAL', 'CANCELLED'],
  CLARIFICATION_REQUIRED: ['IN_REVIEW', 'CANCELLED'],
  SUBMITTED_FOR_APPROVAL: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
  SUPERSEDED: [],
};

const EDITABLE_REVIEW_SET = new Set<DfmReviewStatus>(DFM_EDITABLE_STATUSES);
const ASSIGNABLE_REVIEW_SET = new Set<DfmReviewStatus>(DFM_ASSIGNABLE_STATUSES);
const TERMINAL_REVIEW_SET = new Set<DfmReviewStatus>(DFM_TERMINAL_STATUSES);
const ELIGIBLE_RFQ_FOR_DFM = new Set<RfqStatus>(['UNDER_REVIEW', 'FEASIBILITY_PENDING']);
const BLOCKED_RFQ_FOR_REVISION_AND_REOPEN = new Set<RfqStatus>(['QUOTED', 'CLOSED', 'CANCELLED']);
const NON_TERMINAL_ENQUIRY_BEFORE_COSTING = new Set<EnquiryStatus>(['RFQ_CREATED', 'DFM_PENDING']);

export function isDfmTerminalStatus(status: DfmReviewStatus): boolean {
  return TERMINAL_REVIEW_SET.has(status);
}

export function isDfmEditableStatus(status: DfmReviewStatus): boolean {
  return EDITABLE_REVIEW_SET.has(status);
}

export function validateDfmTransition(
  fromStatus: DfmReviewStatus,
  toStatus: DfmReviewStatus,
): void {
  if (fromStatus === toStatus) {
    throw ApiError.conflict(`DFM review is already in status ${toStatus}`);
  }
  if (isDfmTerminalStatus(fromStatus)) {
    throw ApiError.conflict(
      `DFM review in terminal status ${fromStatus} cannot transition to ${toStatus}`,
    );
  }
  if (!DFM_STATUS_TRANSITIONS[fromStatus].includes(toStatus)) {
    throw ApiError.conflict(
      `DFM review transition from ${fromStatus} to ${toStatus} is not permitted`,
    );
  }
}

interface PendingNotification {
  kind: 'user' | 'admins';
  recipientUserId?: string;
  category: 'ADMIN' | 'SECURITY' | 'SYSTEM';
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  excludeUserId?: string | null;
}

export interface EngineeringServiceDeps {
  engRepo?: EngineeringRepositoryContract;
  enquiryRepo?: Pick<EnquiryRepositoryContract, 'createActivity'>;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  documentSvc?: Pick<
    typeof documentService,
    | 'getUploadStorageProvider'
    | 'verifyOwnerBeforeUpload'
    | 'persistUploadedDocumentWithTx'
    | 'prepareDocumentDownload'
    | 'compensateAbortedUpload'
  >;
  notificationSvc?: Pick<typeof notificationService, 'createNotification' | 'notifyAdmins'>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  allowSelfApproval?: boolean;
  costingInvalidationHook?: typeof costingRepository.recordEngineeringInvalidationsForDfmReopen;
}

export class EngineeringService {
  private readonly engRepo: EngineeringRepositoryContract;
  private readonly enquiryRepo: Pick<EnquiryRepositoryContract, 'createActivity'>;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly documentSvc: Pick<
    typeof documentService,
    | 'getUploadStorageProvider'
    | 'verifyOwnerBeforeUpload'
    | 'persistUploadedDocumentWithTx'
    | 'prepareDocumentDownload'
    | 'compensateAbortedUpload'
  >;
  private readonly notificationSvc: Pick<
    typeof notificationService,
    'createNotification' | 'notifyAdmins'
  >;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  private readonly allowSelfApproval: boolean;
  private readonly costingInvalidationHook: typeof costingRepository.recordEngineeringInvalidationsForDfmReopen;

  constructor(deps: EngineeringServiceDeps = {}) {
    this.engRepo = deps.engRepo ?? engineeringRepository;
    this.enquiryRepo = deps.enquiryRepo ?? enquiryRepository;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.documentSvc = deps.documentSvc ?? documentService;
    this.notificationSvc = deps.notificationSvc ?? notificationService;
    this.runTx = deps.runTx ?? withTransaction;
    this.allowSelfApproval = deps.allowSelfApproval ?? false;
    this.costingInvalidationHook =
      deps.costingInvalidationHook ??
      (deps.engRepo
        ? async () => []
        : costingRepository.recordEngineeringInvalidationsForDfmReopen.bind(costingRepository));
  }

  /**
   * Canonical transaction lock order across Engineering & DFM workflows (matches Enquiry/RFQ/Document):
   * 1. enquiries (FOR UPDATE, pre-hinted via lockless lookup when enquiry sync may happen)
   * 2. rfqs (FOR UPDATE)
   * 3. rfq_items (FOR UPDATE)
   * 4. dfm_reviews (FOR UPDATE)
   * 5. engineering_drawing_revisions (FOR UPDATE)
   * 6. costing_sheets (FOR UPDATE — on DFM reopen invalidation)
   * 7. users (FOR SHARE)
   * 8. document_sequences (FOR UPDATE — always last)
   * Storage uploads also hold the disjoint two-int4 per-object advisory lock on storageKey.
   */
  private async lockItemChain(
    rfqItemId: string,
    tx: DbExecutor,
    options: { includeEnquiry?: boolean } = {},
  ): Promise<{
    enquiry: {
      id: string;
      enquiryNumber: string;
      status: EnquiryStatus;
      assignedToUserId: string | null;
    } | null;
    rfq: RfqRecord;
    item: RfqItemRecord;
  }> {
    const scopeHint = await this.engRepo.findRfqItemScopeHint(rfqItemId, tx);
    if (!scopeHint) {
      throw ApiError.notFound('RFQ item not found');
    }

    const enquiry =
      options.includeEnquiry && scopeHint.enquiryId
        ? await this.engRepo.findEnquiryForUpdate(scopeHint.enquiryId, tx)
        : null;

    const rfq = await this.engRepo.findRfqForUpdate(scopeHint.rfqId, tx);
    if (!rfq) {
      throw ApiError.notFound('Parent RFQ not found');
    }

    const item = await this.engRepo.findRfqItemForUpdate(rfqItemId, tx);
    if (!item || item.rfqId !== rfq.id) {
      throw ApiError.notFound('RFQ item not found');
    }

    return { enquiry, rfq, item };
  }

  private async lockReviewChain(
    reviewId: string,
    tx: DbExecutor,
    options: { includeEnquiry?: boolean } = {},
  ): Promise<{
    enquiry: {
      id: string;
      enquiryNumber: string;
      status: EnquiryStatus;
      assignedToUserId: string | null;
    } | null;
    rfq: RfqRecord;
    item: RfqItemRecord;
    review: DfmReviewRecord;
  }> {
    const scopeHint = await this.engRepo.findReviewScopeHint(reviewId, tx);
    if (!scopeHint) {
      throw ApiError.notFound('DFM review not found');
    }

    const enquiry =
      options.includeEnquiry && scopeHint.enquiryId
        ? await this.engRepo.findEnquiryForUpdate(scopeHint.enquiryId, tx)
        : null;

    const rfq = await this.engRepo.findRfqForUpdate(scopeHint.rfqId, tx);
    if (!rfq) {
      throw ApiError.notFound('Parent RFQ not found');
    }

    const item = await this.engRepo.findRfqItemForUpdate(scopeHint.rfqItemId, tx);
    if (!item || item.rfqId !== rfq.id) {
      throw ApiError.notFound('RFQ item not found');
    }

    const review = await this.engRepo.findReviewByIdForUpdate(reviewId, tx);
    if (!review || review.rfqItemId !== item.id) {
      throw ApiError.notFound('DFM review not found');
    }

    return { enquiry, rfq, item, review };
  }

  private async validateActiveUser(
    userId: string,
    tx: DbExecutor,
    label = 'Assigned engineer',
  ): Promise<{ id: string; email: string }> {
    const user = await this.engRepo.findUserByIdForShare(userId, tx);
    if (!user) {
      throw ApiError.notFound(`${label} user not found`);
    }
    if (user.status !== 'ACTIVE') {
      throw ApiError.conflict(`Cannot assign to user with status ${user.status}`);
    }
    return { id: user.id, email: user.email };
  }

  private async validateActiveTargetRevision(
    rfqItemId: string,
    revisionId: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord> {
    const rev = await this.engRepo.findDrawingRevisionByIdForUpdate(rfqItemId, revisionId, tx);
    if (!rev) {
      throw ApiError.badRequest(
        'Selected drawing revision does not exist or does not belong to this RFQ item',
      );
    }
    if (rev.status !== 'ACTIVE') {
      throw ApiError.conflict(
        `Drawing revision ${rev.revisionCode} is in status ${rev.status}; only ACTIVE revisions may be targeted`,
      );
    }
    return rev;
  }

  private async dispatchPostCommitNotifications(items: readonly PendingNotification[]): Promise<void> {
    const seen = new Set<string>();
    for (const item of items) {
      const dedupeKey = `${item.kind}:${item.recipientUserId ?? 'ADMINS'}:${item.title}:${item.entityId}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      try {
        if (item.kind === 'user' && item.recipientUserId) {
          await this.notificationSvc.createNotification({
            recipientUserId: item.recipientUserId,
            category: item.category,
            title: item.title,
            message: item.message,
            entityType: item.entityType,
            entityId: item.entityId,
          });
        } else if (item.kind === 'admins') {
          await this.notificationSvc.notifyAdmins({
            category: item.category,
            title: item.title,
            message: item.message,
            entityType: item.entityType,
            entityId: item.entityId,
            excludeUserId: item.excludeUserId ?? null,
          });
        }
      } catch (notifyErr) {
        logger.warn(
          {
            entityType: item.entityType,
            entityId: item.entityId,
            title: item.title,
            errMessage: notifyErr instanceof Error ? notifyErr.message : 'Notification dispatch failed',
          },
          'Post-commit engineering notification failed; business transaction remains committed',
        );
      }
    }
  }

  async listDfmQueue(
    filters: DfmQueueFilters,
  ): Promise<{ items: DfmQueueItemSummary[]; meta: EngineeringPaginationMeta }> {
    return this.engRepo.listQueue(filters);
  }

  async getItemDfmContext(rfqItemId: string): Promise<DfmItemContextRecord> {
    const ctx = await this.engRepo.getItemContext(rfqItemId);
    if (!ctx) {
      throw ApiError.notFound('RFQ item not found');
    }
    return ctx;
  }

  async getReviewById(reviewId: string): Promise<DfmReviewDetailRecord> {
    const review = await this.engRepo.findReviewById(reviewId);
    if (!review) {
      throw ApiError.notFound('DFM review not found');
    }
    return review;
  }

  async startDfmReview(
    rfqItemId: string,
    input: StartDfmReviewInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    const createdId = await this.runTx(async (tx) => {
      const { enquiry, rfq, item } = await this.lockItemChain(rfqItemId, tx, {
        includeEnquiry: true,
      });

      if (!ELIGIBLE_RFQ_FOR_DFM.has(rfq.status)) {
        throw ApiError.conflict(
          `Cannot start DFM review when parent RFQ is in status ${rfq.status}; RFQ must be UNDER_REVIEW or FEASIBILITY_PENDING`,
        );
      }
      if (item.status === 'CANCELLED') {
        throw ApiError.conflict('Cancelled RFQ items cannot enter DFM review');
      }
      if (item.status === 'DFM_APPROVED' || item.status === 'COSTED' || item.status === 'QUOTED') {
        throw ApiError.conflict(
          `RFQ item in status ${item.status} cannot start a new DFM review; use controlled reopening for approved items`,
        );
      }

      const existingActive = await this.engRepo.findActiveReviewByItemForUpdate(item.id, tx);
      if (existingActive) {
        throw ApiError.conflict(
          `An active DFM review (${existingActive.dfmNumber}) already exists for this RFQ item`,
        );
      }

      if (input.targetRevisionId) {
        await this.validateActiveTargetRevision(item.id, input.targetRevisionId, tx);
      }

      let assignee: { id: string; email: string } | null = null;
      if (input.assignedEngineerId) {
        assignee = await this.validateActiveUser(input.assignedEngineerId, tx);
      }

      const maxCycle = await this.engRepo.findMaxReviewCycleForItem(item.id, tx);
      const nextCycle = maxCycle + 1;

      const allocated = await this.sequenceService.allocateNextNumber(DFM_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const created = await this.engRepo.createReview(
        {
          dfmNumber: allocated.documentNumber,
          rfqId: rfq.id,
          rfqItemId: item.id,
          reviewCycleNumber: nextCycle,
          targetRevisionId: input.targetRevisionId ?? null,
          noDrawingWaiverReason: input.noDrawingWaiverReason ?? null,
          supersedesReviewId: null,
          status: 'DRAFT',
          assignedEngineerId: input.assignedEngineerId ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      // Parent status synchronization (same tx)
      const prevItemStatus = item.status;
      const prevRfqStatus = rfq.status;
      const prevEnquiryStatus = enquiry?.status ?? null;

      if (item.status === 'PENDING_REVIEW') {
        await this.engRepo.updateRfqItemStatus(item.id, 'DFM_IN_PROGRESS', tx);
      }
      if (rfq.status === 'UNDER_REVIEW') {
        await this.engRepo.updateRfqStatus(rfq.id, 'FEASIBILITY_PENDING', actor.userId, tx);
      }
      if (enquiry && enquiry.status === 'RFQ_CREATED') {
        await this.engRepo.updateEnquiryStatus(enquiry.id, 'DFM_PENDING', actor.userId, tx);
        await this.enquiryRepo.createActivity(
          {
            enquiryId: enquiry.id,
            activityType: 'STATUS_CHANGE',
            summary: `Enquiry ${enquiry.enquiryNumber} moved to DFM_PENDING`,
            details: `Started DFM review ${created.dfmNumber} for RFQ ${rfq.rfqNumber} line ${item.lineNumber}`,
            createdByUserId: actor.userId,
          },
          tx,
        );
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_CREATED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: created.id,
          previousValues: {
            rfqItemStatus: prevItemStatus,
            rfqStatus: prevRfqStatus,
            enquiryStatus: prevEnquiryStatus,
          },
          updatedValues: {
            dfmNumber: created.dfmNumber,
            rfqId: created.rfqId,
            rfqItemId: created.rfqItemId,
            reviewCycleNumber: created.reviewCycleNumber,
            status: created.status,
            assignedEngineerId: created.assignedEngineerId,
            rfqItemStatus: prevItemStatus === 'PENDING_REVIEW' ? 'DFM_IN_PROGRESS' : prevItemStatus,
            rfqStatus: prevRfqStatus === 'UNDER_REVIEW' ? 'FEASIBILITY_PENDING' : prevRfqStatus,
            enquiryStatus: prevEnquiryStatus === 'RFQ_CREATED' ? 'DFM_PENDING' : prevEnquiryStatus,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      if (assignee && assignee.id !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: assignee.id,
          category: 'SYSTEM',
          title: 'DFM Review Assigned',
          message: `DFM review ${created.dfmNumber} (${item.customerPartNumber}) has been assigned to you.`,
          entityType: 'dfm_review',
          entityId: created.id,
        });
      }

      return created.id;
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(createdId);
  }

  async assignDfmReview(
    reviewId: string,
    input: AssignDfmReviewInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);

      if (!ASSIGNABLE_REVIEW_SET.has(review.status)) {
        throw ApiError.conflict(
          `DFM review in status ${review.status} cannot be reassigned`,
        );
      }
      if (rfq.status === 'CLOSED' || rfq.status === 'CANCELLED' || rfq.status === 'QUOTED') {
        throw ApiError.conflict(`Parent RFQ in status ${rfq.status} locks DFM assignments`);
      }

      if (review.assignedEngineerId === input.assignedEngineerId) {
        return;
      }

      let assignee: { id: string; email: string } | null = null;
      if (input.assignedEngineerId !== null) {
        assignee = await this.validateActiveUser(input.assignedEngineerId, tx);
      }

      const updated = await this.engRepo.updateReview(
        review.id,
        {
          assignedEngineerId: input.assignedEngineerId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_ASSIGNED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { assignedEngineerId: review.assignedEngineerId },
          updatedValues: { assignedEngineerId: updated.assignedEngineerId },
          metadata: {
            dfmNumber: review.dfmNumber,
            rfqItemId: item.id,
            assigneeEmail: assignee?.email ?? null,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      if (assignee && assignee.id !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: assignee.id,
          category: 'SYSTEM',
          title: 'DFM Review Assigned',
          message: `DFM review ${review.dfmNumber} (${item.customerPartNumber}) was assigned to you.`,
          entityType: 'dfm_review',
          entityId: review.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(reviewId);
  }

  async updateDfmAssessment(
    reviewId: string,
    input: UpdateDfmAssessmentInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);

      if (!isDfmEditableStatus(review.status)) {
        throw ApiError.conflict(
          `Technical assessment cannot be modified when DFM review is in status ${review.status}`,
        );
      }
      if (rfq.status === 'CLOSED' || rfq.status === 'CANCELLED' || rfq.status === 'QUOTED') {
        throw ApiError.conflict(`Parent RFQ in status ${rfq.status} locks DFM edits`);
      }

      if (input.targetRevisionId !== undefined && input.targetRevisionId !== null) {
        await this.validateActiveTargetRevision(item.id, input.targetRevisionId, tx);
      }

      const updated = await this.engRepo.updateReview(
        review.id,
        {
          ...input,
          updatedBy: actor.userId,
        },
        tx,
      );

      const changedFields: string[] = [];
      for (const [k, v] of Object.entries(input)) {
        if (v !== undefined) changedFields.push(k);
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_ASSESSMENT_UPDATED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: {
            feasibilityOutcome: review.feasibilityOutcome,
            riskLevel: review.riskLevel,
            targetRevisionId: review.targetRevisionId,
            recommendedProcess: review.recommendedProcess,
            recommendedMaterial: review.recommendedMaterial,
            estimatedPressTonnage: review.estimatedPressTonnage,
          },
          updatedValues: {
            feasibilityOutcome: updated.feasibilityOutcome,
            riskLevel: updated.riskLevel,
            targetRevisionId: updated.targetRevisionId,
            recommendedProcess: updated.recommendedProcess,
            recommendedMaterial: updated.recommendedMaterial,
            estimatedPressTonnage: updated.estimatedPressTonnage,
          },
          metadata: { changedFields, dfmNumber: review.dfmNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getReviewById(reviewId);
  }

  async startReviewExecution(
    reviewId: string,
    input: OptionalNoteInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);
      validateDfmTransition(review.status, 'IN_REVIEW');

      if (!ELIGIBLE_RFQ_FOR_DFM.has(rfq.status) || item.status === 'CANCELLED') {
        throw ApiError.conflict('Parent RFQ/item state does not allow entering IN_REVIEW');
      }

      const now = new Date();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'IN_REVIEW',
          reviewedAt: review.reviewedAt ?? now,
          reviewedBy: review.reviewedBy ?? actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_STARTED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status },
          updatedValues: { status: updated.status },
          metadata: { dfmNumber: review.dfmNumber, notes: input.notes ?? null },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getReviewById(reviewId);
  }

  async requestClarification(
    reviewId: string,
    input: ReasonRequiredInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { enquiry, rfq, item, review } = await this.lockReviewChain(reviewId, tx, {
        includeEnquiry: true,
      });
      validateDfmTransition(review.status, 'CLARIFICATION_REQUIRED');

      const reason = input.reason.trim();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'CLARIFICATION_REQUIRED',
          clarificationReason: reason,
          updatedBy: actor.userId,
        },
        tx,
      );

      if (enquiry) {
        await this.enquiryRepo.createActivity(
          {
            enquiryId: enquiry.id,
            activityType: 'NOTE',
            summary: `DFM clarification requested on ${review.dfmNumber} (${item.customerPartNumber})`,
            details: reason,
            createdByUserId: actor.userId,
          },
          tx,
        );
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_CLARIFICATION_REQUESTED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status },
          updatedValues: { status: updated.status, clarificationReason: reason },
          metadata: { dfmNumber: review.dfmNumber, rfqId: rfq.id, rfqItemId: item.id },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const commercialOwnerId = rfq.assignedToUserId ?? enquiry?.assignedToUserId ?? null;
      if (commercialOwnerId && commercialOwnerId !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: commercialOwnerId,
          category: 'SYSTEM',
          title: 'DFM Clarification Required',
          message: `DFM review ${review.dfmNumber} for RFQ ${rfq.rfqNumber} requires customer clarification: ${reason}`,
          entityType: 'dfm_review',
          entityId: review.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(reviewId);
  }

  async resumeReviewAfterClarification(
    reviewId: string,
    input: OptionalNoteInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);
      validateDfmTransition(review.status, 'IN_REVIEW');

      if (!ELIGIBLE_RFQ_FOR_DFM.has(rfq.status) || item.status === 'CANCELLED') {
        throw ApiError.conflict('Parent RFQ/item state does not allow resuming review');
      }

      const observations = await this.engRepo.listObservations(review.id, tx);
      const openClarifications = observations.filter(
        (obs) => obs.requiresCustomerClarification && obs.resolutionStatus === 'OPEN',
      );
      if (openClarifications.length > 0 && !input.notes?.trim()) {
        throw ApiError.conflict(
          'Resolve customer clarification observations or supply explicit clarification response notes before resuming review',
        );
      }

      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'IN_REVIEW',
          reviewedAt: new Date(),
          reviewedBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_CLARIFICATION_RESUMED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status },
          updatedValues: { status: updated.status },
          metadata: {
            dfmNumber: review.dfmNumber,
            notes: input.notes ?? null,
            openClarificationCount: openClarifications.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getReviewById(reviewId);
  }

  async submitDfmReview(
    reviewId: string,
    input: OptionalNoteInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);
      validateDfmTransition(review.status, 'SUBMITTED_FOR_APPROVAL');

      if (!ELIGIBLE_RFQ_FOR_DFM.has(rfq.status) || item.status === 'CANCELLED') {
        throw ApiError.conflict('Parent RFQ/item state does not permit DFM submission');
      }

      if (!review.feasibilityOutcome) {
        throw ApiError.conflict('Feasibility outcome must be set before submitting for approval');
      }
      if (!review.recommendedMaterial?.trim() || !review.recommendedProcess?.trim()) {
        throw ApiError.conflict(
          'Recommended material and manufacturing process are required before submission',
        );
      }
      if (!review.riskLevel) {
        throw ApiError.conflict('Risk level must be assessed before submission');
      }
      if (!review.engineeringSummary?.trim()) {
        throw ApiError.conflict('Engineering summary is required before submission');
      }
      if (review.feasibilityOutcome === 'FEASIBLE_WITH_CONDITIONS' && !review.conditionsSummary?.trim()) {
        throw ApiError.conflict(
          'Conditions summary is required when feasibility outcome is FEASIBLE_WITH_CONDITIONS',
        );
      }

      if (review.targetRevisionId) {
        await this.validateActiveTargetRevision(item.id, review.targetRevisionId, tx);
      } else if (!review.noDrawingWaiverReason?.trim()) {
        throw ApiError.conflict(
          'An active target drawing revision or explicit no-drawing waiver rationale is required before submission',
        );
      }

      const observations = await this.engRepo.listObservations(review.id, tx);
      const openCritical = observations.filter(
        (obs) => obs.resolutionStatus === 'OPEN' && obs.severity === 'CRITICAL',
      );
      if (openCritical.length > 0) {
        throw ApiError.conflict(
          'Unresolved CRITICAL observations must be addressed or waived before submitting for approval',
        );
      }

      const openClarifications = observations.filter(
        (obs) => obs.resolutionStatus === 'OPEN' && obs.requiresCustomerClarification,
      );
      if (openClarifications.length > 0) {
        throw ApiError.conflict(
          'Unresolved customer clarification observations block DFM submission',
        );
      }

      const openMajor = observations.filter(
        (obs) => obs.resolutionStatus === 'OPEN' && obs.severity === 'MAJOR',
      );
      if (openMajor.length > 0 && review.feasibilityOutcome !== 'NOT_FEASIBLE') {
        throw ApiError.conflict(
          'Unresolved MAJOR observations must be addressed or waived before submitting a feasible outcome',
        );
      }

      const now = new Date();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'SUBMITTED_FOR_APPROVAL',
          submittedAt: now,
          submittedBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_SUBMITTED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status },
          updatedValues: {
            status: updated.status,
            feasibilityOutcome: updated.feasibilityOutcome,
            targetRevisionId: updated.targetRevisionId,
            submittedAt: updated.submittedAt,
            submittedBy: updated.submittedBy,
          },
          metadata: {
            dfmNumber: review.dfmNumber,
            notes: input.notes ?? null,
            waivedCount: observations.filter((o) => o.resolutionStatus === 'WAIVED').length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getReviewById(reviewId);
  }

  async approveDfmReview(
    reviewId: string,
    input: OptionalNoteInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { enquiry, rfq, item, review } = await this.lockReviewChain(reviewId, tx, {
        includeEnquiry: true,
      });
      validateDfmTransition(review.status, 'APPROVED');

      if (!ELIGIBLE_RFQ_FOR_DFM.has(rfq.status) || item.status === 'CANCELLED') {
        throw ApiError.conflict('Parent RFQ/item state does not allow DFM approval');
      }

      if (!this.allowSelfApproval && !actor.isSuperAdmin && review.submittedBy === actor.userId) {
        throw ApiError.conflict('Submitter cannot self-approve their own DFM review');
      }

      if (review.feasibilityOutcome === 'NOT_FEASIBLE') {
        throw ApiError.conflict(
          'A NOT_FEASIBLE DFM assessment cannot be approved; record an explicit rejection decision instead',
        );
      }
      if (
        review.feasibilityOutcome !== 'FEASIBLE' &&
        review.feasibilityOutcome !== 'FEASIBLE_WITH_CONDITIONS'
      ) {
        throw ApiError.conflict('Review must have a valid feasible outcome prior to approval');
      }

      if (review.targetRevisionId) {
        await this.validateActiveTargetRevision(item.id, review.targetRevisionId, tx);
      }

      const observations = await this.engRepo.listObservations(review.id, tx);
      const blockingObs = observations.filter(
        (obs) =>
          obs.resolutionStatus === 'OPEN' &&
          (obs.severity === 'CRITICAL' || obs.requiresCustomerClarification || obs.severity === 'MAJOR'),
      );
      if (blockingObs.length > 0) {
        throw ApiError.conflict(
          'Cannot approve DFM review while CRITICAL, MAJOR, or customer-clarification observations remain OPEN',
        );
      }

      const now = new Date();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'APPROVED',
          approvedAt: now,
          approvedBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      const prevRfqStatus = rfq.status;
      const prevEnquiryStatus = enquiry?.status ?? null;
      await this.engRepo.updateRfqItemStatus(item.id, 'DFM_APPROVED', tx);

      const allItems = await this.engRepo.listRfqItemsForRfq(rfq.id, tx);
      const activeItems = allItems.filter((it) => it.status !== 'CANCELLED');
      const allActiveApproved =
        activeItems.length > 0 &&
        activeItems.every((it) => it.id === item.id || it.status === 'DFM_APPROVED');

      let nextRfqStatus: RfqStatus = rfq.status;
      let nextEnquiryStatus: EnquiryStatus | null = enquiry?.status ?? null;

      if (allActiveApproved && rfq.status === 'FEASIBILITY_PENDING') {
        await this.engRepo.updateRfqStatus(rfq.id, 'COSTING_READY', actor.userId, tx);
        nextRfqStatus = 'COSTING_READY';

        if (enquiry && NON_TERMINAL_ENQUIRY_BEFORE_COSTING.has(enquiry.status)) {
          await this.engRepo.updateEnquiryStatus(enquiry.id, 'COSTING_PENDING', actor.userId, tx);
          nextEnquiryStatus = 'COSTING_PENDING';
          await this.enquiryRepo.createActivity(
            {
              enquiryId: enquiry.id,
              activityType: 'STATUS_CHANGE',
              summary: `Enquiry ${enquiry.enquiryNumber} ready for costing`,
              details: `All active items on RFQ ${rfq.rfqNumber} passed DFM approval`,
              createdByUserId: actor.userId,
            },
            tx,
          );
        }
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_APPROVED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: {
            status: review.status,
            rfqItemStatus: item.status,
            rfqStatus: prevRfqStatus,
            enquiryStatus: prevEnquiryStatus,
          },
          updatedValues: {
            status: updated.status,
            approvedAt: updated.approvedAt,
            approvedBy: updated.approvedBy,
            rfqItemStatus: 'DFM_APPROVED',
            rfqStatus: nextRfqStatus,
            enquiryStatus: nextEnquiryStatus,
          },
          metadata: {
            dfmNumber: review.dfmNumber,
            notes: input.notes ?? null,
            rfqMovedToCostingReady: nextRfqStatus === 'COSTING_READY' && prevRfqStatus !== 'COSTING_READY',
            selfApprovalOverride: review.submittedBy === actor.userId,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      if (review.assignedEngineerId && review.assignedEngineerId !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: review.assignedEngineerId,
          category: 'SYSTEM',
          title: 'DFM Review Approved',
          message: `DFM review ${review.dfmNumber} (${item.customerPartNumber}) has been approved.`,
          entityType: 'dfm_review',
          entityId: review.id,
        });
      }
      if (nextRfqStatus === 'COSTING_READY' && prevRfqStatus !== 'COSTING_READY') {
        const commercialOwner = rfq.assignedToUserId ?? enquiry?.assignedToUserId ?? null;
        if (commercialOwner && commercialOwner !== actor.userId) {
          notifications.push({
            kind: 'user',
            recipientUserId: commercialOwner,
            category: 'SYSTEM',
            title: 'RFQ Ready for Costing',
            message: `RFQ ${rfq.rfqNumber} completed engineering DFM approval and is now COSTING_READY.`,
            entityType: 'rfq',
            entityId: rfq.id,
          });
        }
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(reviewId);
  }

  async rejectDfmReview(
    reviewId: string,
    input: ReasonRequiredInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);
      validateDfmTransition(review.status, 'REJECTED');

      if (rfq.status === 'CLOSED' || rfq.status === 'CANCELLED' || rfq.status === 'QUOTED') {
        throw ApiError.conflict(`Parent RFQ in status ${rfq.status} cannot record rejections`);
      }

      const reason = input.reason.trim();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'REJECTED',
          rejectionReason: reason,
          reviewedAt: new Date(),
          reviewedBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      // Revert item to PENDING_REVIEW so commercial/engineering can either start a new cycle or cancel item
      const prevItemStatus = item.status;
      if (item.status === 'DFM_IN_PROGRESS') {
        await this.engRepo.updateRfqItemStatus(item.id, 'PENDING_REVIEW', tx);
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_REJECTED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status, rfqItemStatus: prevItemStatus },
          updatedValues: {
            status: updated.status,
            rejectionReason: reason,
            rfqItemStatus: prevItemStatus === 'DFM_IN_PROGRESS' ? 'PENDING_REVIEW' : prevItemStatus,
          },
          metadata: { dfmNumber: review.dfmNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const targetUserId = review.submittedBy ?? review.assignedEngineerId;
      if (targetUserId && targetUserId !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: targetUserId,
          category: 'SYSTEM',
          title: 'DFM Review Rejected',
          message: `DFM review ${review.dfmNumber} (${item.customerPartNumber}) was rejected: ${reason}`,
          entityType: 'dfm_review',
          entityId: review.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(reviewId);
  }

  async cancelDfmReview(
    reviewId: string,
    input: ReasonRequiredInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, review } = await this.lockReviewChain(reviewId, tx);
      validateDfmTransition(review.status, 'CANCELLED');

      if (rfq.status === 'QUOTED') {
        throw ApiError.conflict('Cannot cancel DFM review on a QUOTED RFQ');
      }

      const reason = input.reason.trim();
      const updated = await this.engRepo.updateReview(
        review.id,
        {
          status: 'CANCELLED',
          cancellationReason: reason,
          updatedBy: actor.userId,
        },
        tx,
      );

      const prevItemStatus = item.status;
      if (item.status === 'DFM_IN_PROGRESS') {
        await this.engRepo.updateRfqItemStatus(item.id, 'PENDING_REVIEW', tx);
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_CANCELLED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: updated.id,
          previousValues: { status: review.status, rfqItemStatus: prevItemStatus },
          updatedValues: {
            status: updated.status,
            cancellationReason: reason,
            rfqItemStatus: prevItemStatus === 'DFM_IN_PROGRESS' ? 'PENDING_REVIEW' : prevItemStatus,
          },
          metadata: { dfmNumber: review.dfmNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getReviewById(reviewId);
  }

  async reopenDfmReview(
    reviewId: string,
    input: ReopenDfmReviewInput,
    actor: ActorContext,
  ): Promise<DfmReviewDetailRecord> {
    const notifications: PendingNotification[] = [];

    const newReviewId = await this.runTx(async (tx) => {
      const { enquiry, rfq, item, review } = await this.lockReviewChain(reviewId, tx, {
        includeEnquiry: true,
      });

      if (review.status !== 'APPROVED') {
        throw ApiError.conflict(
          `Only APPROVED DFM reviews can be reopened; current status is ${review.status}`,
        );
      }
      if (BLOCKED_RFQ_FOR_REVISION_AND_REOPEN.has(rfq.status)) {
        throw ApiError.conflict(
          `Cannot reopen engineering when parent RFQ is in protected status ${rfq.status}`,
        );
      }
      if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
        throw ApiError.conflict(
          `Cannot reopen engineering when RFQ item is in status ${item.status}`,
        );
      }

      const activeExisting = await this.engRepo.findActiveReviewByItemForUpdate(item.id, tx);
      if (activeExisting) {
        throw ApiError.conflict(
          `An active DFM review (${activeExisting.dfmNumber}) already exists for this RFQ item`,
        );
      }

      const targetRev = await this.validateActiveTargetRevision(
        item.id,
        input.targetRevisionId,
        tx,
      );
      if (review.targetRevisionId && targetRev.id === review.targetRevisionId) {
        throw ApiError.conflict(
          'Reopening requires a newly active drawing revision different from the already-approved revision',
        );
      }

      const nextAssigneeId =
        input.assignedEngineerId !== undefined
          ? input.assignedEngineerId
          : review.assignedEngineerId;
      let assignee: { id: string; email: string } | null = null;
      if (nextAssigneeId) {
        assignee = await this.validateActiveUser(nextAssigneeId, tx);
      }

      const reason = input.reason.trim();

      // Mark historical approved review SUPERSEDED (without mutating its technical fields)
      await this.engRepo.updateReview(
        review.id,
        {
          status: 'SUPERSEDED',
          updatedBy: actor.userId,
        },
        tx,
      );

      const maxCycle = await this.engRepo.findMaxReviewCycleForItem(item.id, tx);
      const allocated = await this.sequenceService.allocateNextNumber(DFM_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const created = await this.engRepo.createReview(
        {
          dfmNumber: allocated.documentNumber,
          rfqId: rfq.id,
          rfqItemId: item.id,
          reviewCycleNumber: maxCycle + 1,
          targetRevisionId: targetRev.id,
          noDrawingWaiverReason: null,
          supersedesReviewId: review.id,
          status: 'IN_REVIEW',
          assignedEngineerId: nextAssigneeId ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.engRepo.updateRfqItemStatus(item.id, 'DFM_IN_PROGRESS', tx);

      const prevRfqStatus = rfq.status;
      const prevEnquiryStatus = enquiry?.status ?? null;
      let nextRfqStatus: RfqStatus = rfq.status;
      let nextEnquiryStatus: EnquiryStatus | null = enquiry?.status ?? null;

      if (rfq.status === 'COSTING_READY') {
        await this.engRepo.updateRfqStatus(rfq.id, 'FEASIBILITY_PENDING', actor.userId, tx);
        nextRfqStatus = 'FEASIBILITY_PENDING';
      }
      if (enquiry && enquiry.status === 'COSTING_PENDING') {
        await this.engRepo.updateEnquiryStatus(enquiry.id, 'DFM_PENDING', actor.userId, tx);
        nextEnquiryStatus = 'DFM_PENDING';
        await this.enquiryRepo.createActivity(
          {
            enquiryId: enquiry.id,
            activityType: 'STATUS_CHANGE',
            summary: `Enquiry ${enquiry.enquiryNumber} reopened for DFM revision`,
            details: `DFM ${review.dfmNumber} superseded by ${created.dfmNumber}: ${reason}`,
            createdByUserId: actor.userId,
          },
          tx,
        );
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_REVIEW_REOPENED',
          module: 'engineering',
          entityType: 'dfm_review',
          entityId: created.id,
          previousValues: {
            supersededReviewId: review.id,
            supersededDfmNumber: review.dfmNumber,
            supersededStatus: 'APPROVED',
            rfqItemStatus: item.status,
            rfqStatus: prevRfqStatus,
            enquiryStatus: prevEnquiryStatus,
          },
          updatedValues: {
            newReviewId: created.id,
            newDfmNumber: created.dfmNumber,
            reviewCycleNumber: created.reviewCycleNumber,
            targetRevisionId: created.targetRevisionId,
            rfqItemStatus: 'DFM_IN_PROGRESS',
            rfqStatus: nextRfqStatus,
            enquiryStatus: nextEnquiryStatus,
          },
          metadata: { reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const affectedCostings: AffectedCostingForInvalidation[] =
        await this.costingInvalidationHook(
          {
            rfqItemId: item.id,
            supersededDfmReviewId: review.id,
            reopenedDfmReviewId: created.id,
            supersededDrawingRevisionId: review.targetRevisionId ?? null,
            newDrawingRevisionId: created.targetRevisionId ?? null,
            reason,
            actorUserId: actor.userId,
          },
          tx,
        );

      for (const affected of affectedCostings) {
        await this.auditService.record(
          {
            actorUserId: actor.userId,
            action: 'COSTING_ENGINEERING_INVALIDATED',
            module: 'costing',
            entityType: 'costing_sheet',
            entityId: affected.id,
            previousValues: {
              status: affected.status,
              dfmReviewId: review.id,
            },
            updatedValues: {
              engineeringValid: false,
              supersededDfmReviewId: review.id,
              reopenedDfmReviewId: created.id,
            },
            metadata: {
              costingNumber: affected.costingNumber,
              reason,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        const notifiedRecipients = new Set<string>();
        for (const candidate of [
          affected.assignedToUserId,
          affected.createdBy,
          affected.approvedBy,
        ]) {
          if (candidate && candidate !== actor.userId && !notifiedRecipients.has(candidate)) {
            notifiedRecipients.add(candidate);
            notifications.push({
              kind: 'user',
              recipientUserId: candidate,
              category: 'SYSTEM',
              title: 'Costing Invalidated by Engineering DFM Reopen',
              message: `Costing sheet ${affected.costingNumber} (${item.customerPartNumber}) is now invalid because DFM ${review.dfmNumber} was reopened as ${created.dfmNumber}: ${reason}`,
              entityType: 'costing_sheet',
              entityId: affected.id,
            });
          }
        }
      }

      if (assignee && assignee.id !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: assignee.id,
          category: 'SYSTEM',
          title: 'DFM Review Reopened',
          message: `DFM review ${review.dfmNumber} (${item.customerPartNumber}) reopened as ${created.dfmNumber}: ${reason}`,
          entityType: 'dfm_review',
          entityId: created.id,
        });
      }

      if (prevRfqStatus === 'COSTING_READY') {
        const commercialOwner = rfq.assignedToUserId ?? enquiry?.assignedToUserId ?? null;
        if (commercialOwner && commercialOwner !== actor.userId) {
          notifications.push({
            kind: 'user',
            recipientUserId: commercialOwner,
            category: 'SYSTEM',
            title: 'RFQ Costing Readiness Reverted',
            message: `RFQ ${rfq.rfqNumber} reverted from COSTING_READY to FEASIBILITY_PENDING due to reopened DFM (${created.dfmNumber}).`,
            entityType: 'rfq',
            entityId: rfq.id,
          });
        }
        notifications.push({
          kind: 'admins',
          category: 'ADMIN',
          title: 'Engineering Reopened After Costing Ready',
          message: `RFQ ${rfq.rfqNumber} item ${item.customerPartNumber} reopened for DFM revision (${created.dfmNumber}).`,
          entityType: 'dfm_review',
          entityId: created.id,
          excludeUserId: actor.userId,
        });
      }

      return created.id;
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getReviewById(newReviewId);
  }

  // -------------------------------------------------------------------------
  // Observations
  // -------------------------------------------------------------------------

  async listObservations(reviewId: string): Promise<DfmObservationRecord[]> {
    const review = await this.engRepo.findReviewById(reviewId);
    if (!review) {
      throw ApiError.notFound('DFM review not found');
    }
    return review.observations;
  }

  async createObservation(
    reviewId: string,
    input: CreateDfmObservationInput,
    actor: ActorContext,
  ): Promise<DfmObservationRecord> {
    return this.runTx(async (tx) => {
      const { item, review } = await this.lockReviewChain(reviewId, tx);

      if (!isDfmEditableStatus(review.status)) {
        throw ApiError.conflict(
          `Cannot add observations when DFM review is in status ${review.status}`,
        );
      }

      if (input.drawingRevisionId) {
        const rev = await this.engRepo.findDrawingRevisionByIdForUpdate(
          item.id,
          input.drawingRevisionId,
          tx,
        );
        if (!rev) {
          throw ApiError.badRequest(
            'Observation drawing revision does not exist or does not belong to this RFQ item',
          );
        }
      }

      const created = await this.engRepo.createObservation(
        {
          dfmReviewId: review.id,
          rfqItemId: item.id,
          drawingRevisionId: input.drawingRevisionId ?? null,
          category: input.category,
          severity: input.severity,
          title: input.title,
          description: input.description,
          requiresCustomerClarification: input.requiresCustomerClarification,
          createdBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_OBSERVATION_CREATED',
          module: 'engineering',
          entityType: 'dfm_observation',
          entityId: created.id,
          updatedValues: {
            dfmReviewId: created.dfmReviewId,
            category: created.category,
            severity: created.severity,
            title: created.title,
            requiresCustomerClarification: created.requiresCustomerClarification,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return created;
    });
  }

  async updateObservation(
    reviewId: string,
    observationId: string,
    input: UpdateDfmObservationInput,
    actor: ActorContext,
  ): Promise<DfmObservationRecord> {
    return this.runTx(async (tx) => {
      const { item, review } = await this.lockReviewChain(reviewId, tx);

      if (!isDfmEditableStatus(review.status)) {
        throw ApiError.conflict(
          `Cannot update observations when DFM review is in status ${review.status}`,
        );
      }

      const previous = await this.engRepo.findObservationByIdForUpdate(review.id, observationId, tx);
      if (!previous) {
        throw ApiError.notFound('DFM observation not found');
      }
      if (previous.resolutionStatus !== 'OPEN') {
        throw ApiError.conflict(
          `Resolved or waived observation (${previous.resolutionStatus}) cannot be edited`,
        );
      }

      if (input.drawingRevisionId) {
        const rev = await this.engRepo.findDrawingRevisionByIdForUpdate(
          item.id,
          input.drawingRevisionId,
          tx,
        );
        if (!rev) {
          throw ApiError.badRequest(
            'Observation drawing revision does not exist or does not belong to this RFQ item',
          );
        }
      }

      const updated = await this.engRepo.updateObservation(
        review.id,
        previous.id,
        {
          ...input,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DFM_OBSERVATION_UPDATED',
          module: 'engineering',
          entityType: 'dfm_observation',
          entityId: updated.id,
          previousValues: {
            category: previous.category,
            severity: previous.severity,
            title: previous.title,
            requiresCustomerClarification: previous.requiresCustomerClarification,
          },
          updatedValues: {
            category: updated.category,
            severity: updated.severity,
            title: updated.title,
            requiresCustomerClarification: updated.requiresCustomerClarification,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async resolveObservation(
    reviewId: string,
    observationId: string,
    input: ResolveDfmObservationInput,
    actor: ActorContext,
  ): Promise<DfmObservationRecord> {
    return this.runTx(async (tx) => {
      const { review } = await this.lockReviewChain(reviewId, tx);

      if (!isDfmEditableStatus(review.status)) {
        throw ApiError.conflict(
          `Cannot resolve observations when DFM review is in status ${review.status}`,
        );
      }

      const previous = await this.engRepo.findObservationByIdForUpdate(review.id, observationId, tx);
      if (!previous) {
        throw ApiError.notFound('DFM observation not found');
      }
      if (previous.resolutionStatus !== 'OPEN') {
        throw ApiError.conflict(
          `Observation is already in resolution status ${previous.resolutionStatus}`,
        );
      }

      const now = new Date();
      const updated = await this.engRepo.updateObservation(
        review.id,
        previous.id,
        {
          resolutionStatus: input.resolutionStatus,
          resolutionNotes: input.resolutionNotes ?? null,
          resolvedAt: now,
          resolvedBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action:
            input.resolutionStatus === 'WAIVED'
              ? 'DFM_OBSERVATION_WAIVED'
              : 'DFM_OBSERVATION_RESOLVED',
          module: 'engineering',
          entityType: 'dfm_observation',
          entityId: updated.id,
          previousValues: {
            resolutionStatus: previous.resolutionStatus,
            resolutionNotes: previous.resolutionNotes,
          },
          updatedValues: {
            resolutionStatus: updated.resolutionStatus,
            resolutionNotes: updated.resolutionNotes,
            resolvedAt: updated.resolvedAt,
            resolvedBy: updated.resolvedBy,
          },
          metadata: { dfmReviewId: review.id, dfmNumber: review.dfmNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  // -------------------------------------------------------------------------
  // Drawing Revision Management & Secure Document Integration
  // -------------------------------------------------------------------------

  async listDrawingRevisions(rfqItemId: string): Promise<DrawingRevisionRecord[]> {
    const scopeHint = await this.engRepo.findRfqItemScopeHint(rfqItemId);
    if (!scopeHint) {
      throw ApiError.notFound('RFQ item not found');
    }
    return this.engRepo.listDrawingRevisions(rfqItemId);
  }

  private async registerRevisionInLockedTx(
    tx: DbExecutor,
    params: {
      rfq: RfqRecord;
      item: RfqItemRecord;
      documentId: string;
      metadata: RegisterDrawingRevisionMetadata;
      actor: ActorContext;
    },
  ): Promise<DrawingRevisionRecord> {
    const { rfq, item, documentId, metadata, actor } = params;

    if (BLOCKED_RFQ_FOR_REVISION_AND_REOPEN.has(rfq.status)) {
      throw ApiError.conflict(
        `Cannot register drawing revisions when parent RFQ is in status ${rfq.status}`,
      );
    }
    if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
      throw ApiError.conflict(
        `Cannot register drawing revisions when RFQ item is in status ${item.status}`,
      );
    }

    const existingForDoc = await this.engRepo.findRevisionByDocumentIdForShare(documentId, tx);
    if (existingForDoc) {
      throw ApiError.conflict('Document is already bound to an engineering drawing revision');
    }

    const seriesRevisions = await this.engRepo.findSeriesRevisionsForUpdate(
      item.id,
      metadata.seriesKey,
      tx,
    );

    if (
      seriesRevisions.some(
        (rev) => rev.revisionCode.toLowerCase() === metadata.revisionCode.toLowerCase(),
      )
    ) {
      throw ApiError.conflict(
        `Revision code ${metadata.revisionCode} already exists in series ${metadata.seriesKey}`,
      );
    }

    const maxRevNum = seriesRevisions.reduce(
      (max, rev) => (rev.revisionNumber > max ? rev.revisionNumber : max),
      0,
    );
    const activePrev = seriesRevisions.find((rev) => rev.status === 'ACTIVE');

    const created = await this.engRepo.createDrawingRevision(
      {
        rfqItemId: item.id,
        documentId,
        seriesKey: metadata.seriesKey,
        drawingType: metadata.drawingType,
        revisionCode: metadata.revisionCode,
        revisionNumber: maxRevNum + 1,
        changeSummary: metadata.changeSummary ?? null,
        isCustomerSupplied: metadata.isCustomerSupplied,
        createdBy: actor.userId,
      },
      tx,
    );

    if (activePrev) {
      await this.engRepo.supersedeDrawingRevision(activePrev.id, created.id, actor.userId, tx);
      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DRAWING_REVISION_SUPERSEDED',
          module: 'engineering',
          entityType: 'engineering_drawing_revision',
          entityId: activePrev.id,
          previousValues: { status: 'ACTIVE', supersededByRevisionId: null },
          updatedValues: { status: 'SUPERSEDED', supersededByRevisionId: created.id },
          metadata: { rfqItemId: item.id, seriesKey: metadata.seriesKey },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    }

    await this.auditService.record(
      {
        actorUserId: actor.userId,
        action: 'DRAWING_REVISION_REGISTERED',
        module: 'engineering',
        entityType: 'engineering_drawing_revision',
        entityId: created.id,
        updatedValues: {
          rfqItemId: created.rfqItemId,
          documentId: created.documentId,
          seriesKey: created.seriesKey,
          drawingType: created.drawingType,
          revisionCode: created.revisionCode,
          revisionNumber: created.revisionNumber,
          status: created.status,
          changeSummary: created.changeSummary,
        },
        metadata: {
          supersededRevisionId: activePrev?.id ?? null,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );

    const hydrated = await this.engRepo.findDrawingRevisionById(item.id, created.id, tx);
    if (!hydrated) {
      throw ApiError.notFound('Drawing revision not found');
    }
    return hydrated;
  }

  async registerExistingDocumentAsRevision(
    rfqItemId: string,
    input: RegisterExistingDocRevisionInput,
    actor: ActorContext,
  ): Promise<DrawingRevisionRecord> {
    return this.runTx(async (tx) => {
      const { rfq, item } = await this.lockItemChain(rfqItemId, tx);

      const linkedDoc = await this.engRepo.findDocumentLinkedToItemForShare(
        item.id,
        input.documentId,
        tx,
      );
      if (!linkedDoc) {
        throw ApiError.notFound('Document not found or not attached to this RFQ item');
      }
      if (!linkedDoc.isActive) {
        throw ApiError.conflict('Cannot register a soft-deleted document as a drawing revision');
      }

      return this.registerRevisionInLockedTx(tx, {
        rfq,
        item,
        documentId: linkedDoc.id,
        metadata: input,
        actor,
      });
    });
  }

  async verifyBeforeDrawingUpload(rfqItemId: string) {
    return this.documentSvc.verifyOwnerBeforeUpload({
      ownerType: 'RFQ_ITEM',
      ownerId: rfqItemId,
      purpose: 'DRAWING_REVISION_UPLOAD',
    });
  }

  getUploadStorageProvider() {
    return this.documentSvc.getUploadStorageProvider();
  }

  async compensateAbortedDrawingUpload(uploaded: StreamedUploadResult) {
    return this.documentSvc.compensateAbortedUpload(uploaded);
  }

  async persistUploadedDrawingRevision(
    rfqItemId: string,
    uploaded: StreamedUploadResult,
    metadata: RegisterDrawingRevisionMetadata,
    actor: ActorContext,
  ): Promise<DrawingRevisionRecord> {
    let lockedContext: { rfq: RfqRecord; item: RfqItemRecord } | null = null;

    return this.documentSvc.persistUploadedDocumentWithTx<DrawingRevisionRecord>(
      {
        ownerType: 'RFQ_ITEM',
        ownerId: rfqItemId,
        purpose: 'DRAWING_REVISION_UPLOAD',
      },
      uploaded,
      actor,
      {
        beforeCreate: async (tx) => {
          const { rfq, item } = await this.lockItemChain(rfqItemId, tx);
          lockedContext = { rfq, item };
        },
        afterCreate: async (tx, docMeta: PublicDocumentMetadata) => {
          if (!lockedContext) {
            throw new Error('Missing locked RFQ item context');
          }
          return this.registerRevisionInLockedTx(tx, {
            rfq: lockedContext.rfq,
            item: lockedContext.item,
            documentId: docMeta.id,
            metadata,
            actor,
          });
        },
      },
    );
  }

  async prepareDrawingRevisionDownload(
    rfqItemId: string,
    revisionId: string,
    actor: ActorContext,
  ) {
    const revision = await this.engRepo.findDrawingRevisionById(rfqItemId, revisionId);
    if (!revision) {
      throw ApiError.notFound('Drawing revision not found');
    }
    return this.documentSvc.prepareDocumentDownload(
      {
        ownerType: 'RFQ_ITEM',
        ownerId: rfqItemId,
      },
      revision.documentId,
      actor,
    );
  }

  async voidDrawingRevision(
    rfqItemId: string,
    revisionId: string,
    input: ReasonRequiredInput,
    actor: ActorContext,
  ): Promise<DrawingRevisionRecord> {
    return this.runTx(async (tx) => {
      const { rfq, item } = await this.lockItemChain(rfqItemId, tx);

      if (BLOCKED_RFQ_FOR_REVISION_AND_REOPEN.has(rfq.status)) {
        throw ApiError.conflict(`Parent RFQ in status ${rfq.status} locks drawing revisions`);
      }

      const rev = await this.engRepo.findDrawingRevisionByIdForUpdate(item.id, revisionId, tx);
      if (!rev) {
        throw ApiError.notFound('Drawing revision not found');
      }
      if (rev.status !== 'ACTIVE') {
        throw ApiError.conflict(
          `Only ACTIVE drawing revisions can be voided; current status is ${rev.status}`,
        );
      }

      const referenced = await this.engRepo.isRevisionReferencedByAnyReviewOrObservation(
        rev.id,
        tx,
      );
      if (referenced) {
        throw ApiError.conflict(
          'Drawing revision is referenced by a DFM review or observation and cannot be voided',
        );
      }

      const voided = await this.engRepo.voidDrawingRevision(rev.id, actor.userId, tx);

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'DRAWING_REVISION_VOIDED',
          module: 'engineering',
          entityType: 'engineering_drawing_revision',
          entityId: voided.id,
          previousValues: { status: rev.status },
          updatedValues: { status: voided.status },
          metadata: {
            rfqItemId: item.id,
            seriesKey: rev.seriesKey,
            revisionCode: rev.revisionCode,
            reason: input.reason.trim(),
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const hydrated = await this.engRepo.findDrawingRevisionById(item.id, voided.id, tx);
      if (!hydrated) {
        throw ApiError.notFound('Drawing revision not found');
      }
      return hydrated;
    });
  }
}

export const engineeringService = new EngineeringService();
