import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import type { EngineeringSnapshotPayload } from '../../database/schema/costing.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import type { DfmReviewRecord, DrawingRevisionRecord } from '../engineering/engineering.repository.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import type { RfqItemRecord, RfqRecord } from '../rfqs/rfq.repository.js';
import {
  calculateCostingSheet as runPureCalculation,
  computeCostingInputHash,
  validateQuantityBreakIntervals,
} from './costing.calculator.js';
import {
  costingRepository,
  type CostingEngineeringInvalidationRecord,
  type CostingMaterialItemRecord,
  type CostingProcessOpRecord,
  type CostingQuantityBreakRecord,
  type CostingRepositoryContract,
  type CostingSheetDetailRecord,
  type CostingSheetListItem,
  type CostingSheetRecord,
  type CostingStatus,
  type CostingToolingChargeRecord,
  type RfqCostingSummaryRecord,
} from './costing.repository.js';
import type {
  AssignCostingSheetInput,
  CreateCostingSheetInput,
  CreateMaterialItemInput,
  CreateProcessOpInput,
  CreateQuantityBreakInput,
  CreateToolingChargeInput,
  ListCostingSheetsQuery,
  OptionalNoteCostingInput,
  ReasonRequiredCostingInput,
  ReviseCostingSheetInput,
  UpdateCostingSheetInput,
  UpdateMaterialItemInput,
  UpdateProcessOpInput,
  UpdateQuantityBreakInput,
  UpdateToolingChargeInput,
} from './costing.validation.js';

export const COSTING_DOCUMENT_TYPE = 'COSTING_SHEET';

const BLOCKED_RFQ_FOR_COSTING_MUTATIONS = new Set(['CLOSED', 'CANCELLED', 'QUOTED']);
const REVISABLE_COSTING_STATUSES = new Set<CostingStatus>(['APPROVED', 'REJECTED', 'CANCELLED']);

type PendingNotification = {
  kind: 'user';
  recipientUserId: string;
  category: 'SYSTEM';
  title: string;
  message: string;
  entityType: string;
  entityId: string;
};

export interface CostingServiceDeps {
  costingRepo?: CostingRepositoryContract;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  notificationSvc?: Pick<typeof notificationService, 'createNotification'>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  allowSelfApproval?: boolean;
}

export class CostingService {
  private readonly costingRepo: CostingRepositoryContract;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly notificationSvc: Pick<typeof notificationService, 'createNotification'>;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  private readonly allowSelfApproval: boolean;

  constructor(deps: CostingServiceDeps = {}) {
    this.costingRepo = deps.costingRepo ?? costingRepository;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.notificationSvc = deps.notificationSvc ?? notificationService;
    this.runTx = deps.runTx ?? withTransaction;
    this.allowSelfApproval = deps.allowSelfApproval ?? false;
  }

  /**
   * Canonical transaction lock order across Costing workflows (extends Phase 2E):
   * 1. rfqs (FOR SHARE — prevents concurrent close/cancel/quote transition while allowing sibling items to progress)
   * 2. rfq_items (FOR UPDATE — serializes item-level single-active/single-approved costing constraints)
   * 3. dfm_reviews (FOR SHARE — blocks concurrent DFM reopen/mutation during costing transition)
   * 4. engineering_drawing_revisions (FOR SHARE, if bound)
   * 5. costing_sheets (FOR UPDATE)
   * 6. child lines (FOR UPDATE where mutated)
   * 7. users (FOR SHARE)
   * 8. document_sequences (FOR UPDATE via allocateNextNumber)
   */
  private async lockSheetChain(
    sheetId: string,
    tx: DbExecutor,
  ): Promise<{
    rfq: RfqRecord;
    item: RfqItemRecord;
    dfmReview: DfmReviewRecord;
    drawingRevision: DrawingRevisionRecord | null;
    sheet: CostingSheetRecord;
  }> {
    const hint = await this.costingRepo.findSheetScopeHint(sheetId);
    if (!hint) {
      throw ApiError.notFound('Costing sheet not found');
    }

    const rfq = await this.costingRepo.findRfqForShare(hint.rfqId, tx);
    if (!rfq) {
      throw ApiError.notFound('Parent RFQ not found');
    }
    const item = await this.costingRepo.findRfqItemForUpdate(hint.rfqItemId, tx);
    if (!item || item.rfqId !== rfq.id) {
      throw ApiError.notFound('Parent RFQ item not found');
    }
    const dfmReview = await this.costingRepo.findDfmReviewForShare(hint.dfmReviewId, tx);
    if (!dfmReview || dfmReview.rfqItemId !== item.id) {
      throw ApiError.notFound('Linked DFM review not found');
    }
    let drawingRevision: DrawingRevisionRecord | null = null;
    if (hint.drawingRevisionId) {
      drawingRevision = await this.costingRepo.findDrawingRevisionForShare(
        hint.drawingRevisionId,
        tx,
      );
      if (!drawingRevision || drawingRevision.rfqItemId !== item.id) {
        throw ApiError.notFound('Linked engineering drawing revision not found');
      }
    }
    const sheet = await this.costingRepo.findByIdForUpdate(sheetId, tx);
    if (!sheet || sheet.rfqItemId !== item.id) {
      throw ApiError.notFound('Costing sheet not found');
    }

    return { rfq, item, dfmReview, drawingRevision, sheet };
  }

  private async lockItemAndApprovedDfmForNewCosting(
    rfqItemId: string,
    requestedDfmReviewId: string | undefined,
    tx: DbExecutor,
  ): Promise<{
    rfq: RfqRecord;
    item: RfqItemRecord;
    dfmReview: DfmReviewRecord;
    drawingRevision: DrawingRevisionRecord | null;
  }> {
    const hint = await this.costingRepo.findRfqItemScopeHint(rfqItemId);
    if (!hint) {
      throw ApiError.notFound('RFQ item not found');
    }
    const rfq = await this.costingRepo.findRfqForShare(hint.rfqId, tx);
    if (!rfq) {
      throw ApiError.notFound('Parent RFQ not found');
    }
    const item = await this.costingRepo.findRfqItemForUpdate(rfqItemId, tx);
    if (!item || item.rfqId !== rfq.id) {
      throw ApiError.notFound('RFQ item not found');
    }

    if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
      throw ApiError.conflict(
        `Cannot create costing sheet when parent RFQ is in status ${rfq.status}`,
      );
    }
    if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
      throw ApiError.conflict(
        `Cannot create costing sheet when RFQ item is in status ${item.status}`,
      );
    }
    if (item.status !== 'DFM_APPROVED' && item.status !== 'COSTED') {
      throw ApiError.conflict(
        `RFQ item must have DFM approved before costing (current status: ${item.status})`,
      );
    }

    const dfmReview = requestedDfmReviewId
      ? await this.costingRepo.findDfmReviewForShare(requestedDfmReviewId, tx)
      : await this.costingRepo.findLatestApprovedDfmReviewForShare(item.id, tx);

    if (!dfmReview || dfmReview.rfqItemId !== item.id) {
      throw ApiError.conflict('No matching DFM review found for this RFQ item');
    }
    if (dfmReview.status !== 'APPROVED') {
      throw ApiError.conflict(
        `Costing requires an APPROVED DFM review; ${dfmReview.dfmNumber} is in status ${dfmReview.status}`,
      );
    }
    if (dfmReview.feasibilityOutcome === 'NOT_FEASIBLE') {
      throw ApiError.conflict(
        `Cannot create costing sheet for DFM review ${dfmReview.dfmNumber} because feasibilityOutcome is NOT_FEASIBLE`,
      );
    }

    let drawingRevision: DrawingRevisionRecord | null = null;
    if (dfmReview.targetRevisionId) {
      drawingRevision = await this.costingRepo.findDrawingRevisionForShare(
        dfmReview.targetRevisionId,
        tx,
      );
      if (!drawingRevision || drawingRevision.status !== 'ACTIVE') {
        throw ApiError.conflict(
          'DFM target drawing revision is no longer ACTIVE; reopen DFM review before costing',
        );
      }
    }

    return { rfq, item, dfmReview, drawingRevision };
  }

  private buildEngineeringSnapshot(
    dfmReview: DfmReviewRecord,
    drawingRevision: DrawingRevisionRecord | null,
  ): EngineeringSnapshotPayload {
    return {
      dfmReviewId: dfmReview.id,
      dfmNumber: dfmReview.dfmNumber,
      reviewCycleNumber: dfmReview.reviewCycleNumber,
      feasibilityOutcome: dfmReview.feasibilityOutcome,
      riskLevel: dfmReview.riskLevel,
      recommendedMaterial: dfmReview.recommendedMaterial,
      recommendedProcess: dfmReview.recommendedProcess,
      recommendedToolingType: dfmReview.recommendedToolingType,
      surfaceTreatment: dfmReview.surfaceTreatment,
      machineClass: dfmReview.machineClass,
      cavityCount: dfmReview.cavityCount,
      cycleTimeEstimateSec: dfmReview.cycleTimeEstimateSec,
      subcontractingRequired: dfmReview.subcontractingRequired,
      conditionsSummary: dfmReview.conditionsSummary,
      technicalNotes: dfmReview.technicalNotes,
      noDrawingWaiverReason: dfmReview.noDrawingWaiverReason,
      targetRevisionId: drawingRevision?.id ?? null,
      revisionCode: drawingRevision?.revisionCode ?? null,
      revisionNumber: drawingRevision?.revisionNumber ?? null,
      drawingType: drawingRevision?.drawingType ?? null,
      documentId: drawingRevision?.documentId ?? null,
      capturedAt: new Date().toISOString(),
    };
  }

  private async validateActiveUser(
    userId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; email: string }> {
    const user = await this.costingRepo.findUserByIdForShare(userId, tx);
    if (!user) {
      throw ApiError.notFound('Assigned user not found');
    }
    if (!user.isActive) {
      throw ApiError.conflict('Cannot assign costing sheet to an inactive user');
    }
    return { id: user.id, email: user.email };
  }

  private assertDraftEditable(
    rfq: RfqRecord,
    item: RfqItemRecord,
    sheet: CostingSheetRecord,
  ): void {
    if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
      throw ApiError.conflict(`Cannot edit costing when parent RFQ is ${rfq.status}`);
    }
    if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
      throw ApiError.conflict(`Cannot edit costing when RFQ item is ${item.status}`);
    }
    if (sheet.status !== 'DRAFT') {
      throw ApiError.conflict(
        `Costing sheet ${sheet.costingNumber} is ${sheet.status} and cannot be edited directly; create a new revision instead`,
      );
    }
  }

  private async assertEngineeringValidForProgression(
    sheet: CostingSheetRecord,
    dfmReview: DfmReviewRecord,
    drawingRevision: DrawingRevisionRecord | null,
    tx: DbExecutor,
  ): Promise<void> {
    const invalidations = await this.costingRepo.listInvalidations(sheet.id, tx);
    if (invalidations.length > 0) {
      throw ApiError.conflict(
        `Costing sheet ${sheet.costingNumber} was invalidated by an engineering DFM reopen and cannot proceed`,
      );
    }
    if (dfmReview.status !== 'APPROVED') {
      throw ApiError.conflict(
        `Linked DFM review ${dfmReview.dfmNumber} is no longer APPROVED (current status: ${dfmReview.status})`,
      );
    }
    if (dfmReview.feasibilityOutcome === 'NOT_FEASIBLE') {
      throw ApiError.conflict('Cannot submit or approve costing for a NOT_FEASIBLE DFM review');
    }
    if (drawingRevision && drawingRevision.status !== 'ACTIVE') {
      throw ApiError.conflict(
        `Linked drawing revision ${drawingRevision.revisionCode} is ${drawingRevision.status}`,
      );
    }
    if (dfmReview.targetRevisionId !== sheet.drawingRevisionId) {
      throw ApiError.conflict(
        'Costing sheet drawing revision no longer matches the linked DFM review target revision',
      );
    }
  }

  private async loadAndComputeCurrentHash(
    sheet: CostingSheetRecord,
    tx: DbExecutor,
  ): Promise<{
    hash: string;
    materials: CostingMaterialItemRecord[];
    processOps: CostingProcessOpRecord[];
    toolingCharges: CostingToolingChargeRecord[];
    quantityBreaks: CostingQuantityBreakRecord[];
  }> {
    const [materials, processOps, toolingCharges, quantityBreaks] = await Promise.all([
      this.costingRepo.listMaterials(sheet.id, tx),
      this.costingRepo.listProcessOperations(sheet.id, tx),
      this.costingRepo.listToolingAndCharges(sheet.id, tx),
      this.costingRepo.listQuantityBreaks(sheet.id, tx),
    ]);

    const hash = computeCostingInputHash({
      dfmReviewId: sheet.dfmReviewId,
      drawingRevisionId: sheet.drawingRevisionId,
      currencyCode: sheet.currencyCode,
      exchangeRateToInr: sheet.exchangeRateToInr,
      baseQuantity: sheet.baseQuantity,
      unitOfMeasure: sheet.unitOfMeasure,
      pricingMethod: sheet.pricingMethod,
      targetMarginOrMarkupPct: sheet.targetMarginOrMarkupPct,
      contingencyPct: sheet.contingencyPct,
      roundingStep: sheet.roundingStep,
      roundingMode: sheet.roundingMode,
      materialItems: materials,
      processOperations: processOps,
      toolingAndCharges: toolingCharges,
      quantityBreaks,
    });

    return { hash, materials, processOps, toolingCharges, quantityBreaks };
  }

  private async dispatchPostCommitNotifications(items: PendingNotification[]): Promise<void> {
    for (const item of items) {
      try {
        await this.notificationSvc.createNotification({
          recipientUserId: item.recipientUserId,
          category: item.category,
          title: item.title,
          message: item.message,
          entityType: item.entityType,
          entityId: item.entityId,
        });
      } catch (err) {
        logger.warn(
          { err, title: item.title, entityId: item.entityId },
          'Post-commit notification failed after costing transaction',
        );
      }
    }
  }

  async listCostingSheets(query: ListCostingSheetsQuery): Promise<{
    items: CostingSheetListItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const { items, total } = await this.costingRepo.list(query);
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  }

  async getCostingSheetById(costingSheetId: string): Promise<CostingSheetDetailRecord> {
    const detail = await this.costingRepo.findDetailById(costingSheetId);
    if (!detail) {
      throw ApiError.notFound('Costing sheet not found');
    }
    return detail;
  }

  async listRfqItemCostingSheets(rfqItemId: string): Promise<CostingSheetListItem[]> {
    const hint = await this.costingRepo.findRfqItemScopeHint(rfqItemId);
    if (!hint) {
      throw ApiError.notFound('RFQ item not found');
    }
    return this.costingRepo.listByRfqItem(rfqItemId);
  }

  async getRfqCostingSummary(rfqId: string): Promise<RfqCostingSummaryRecord> {
    const summary = await this.costingRepo.getRfqCostingSummary(rfqId);
    if (!summary) {
      throw ApiError.notFound('RFQ not found');
    }
    return summary;
  }

  async createCostingSheet(
    rfqItemId: string,
    input: CreateCostingSheetInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    const notifications: PendingNotification[] = [];

    const sheetId = await this.runTx(async (tx) => {
      const { rfq, item, dfmReview, drawingRevision } =
        await this.lockItemAndApprovedDfmForNewCosting(rfqItemId, input.dfmReviewId, tx);

      const existingWorking = await this.costingRepo.findActiveWorkingForItemForUpdate(
        item.id,
        tx,
      );
      if (existingWorking) {
        throw ApiError.conflict(
          `An active costing sheet (${existingWorking.costingNumber}, status ${existingWorking.status}) already exists for this RFQ item`,
        );
      }

      if (input.assignedToUserId) {
        await this.validateActiveUser(input.assignedToUserId, tx);
      }

      const maxVersion = await this.costingRepo.findMaxVersionForItem(item.id, tx);
      const allocated = await this.sequenceService.allocateNextNumber(COSTING_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const created = await this.costingRepo.createSheet(
        {
          costingNumber: allocated.documentNumber,
          rfqId: rfq.id,
          rfqItemId: item.id,
          dfmReviewId: dfmReview.id,
          drawingRevisionId: drawingRevision?.id ?? null,
          supersedesCostingId: null,
          versionNumber: maxVersion + 1,
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr,
          baseQuantity: input.baseQuantity ?? item.quantity,
          unitOfMeasure: input.unitOfMeasure ?? item.uom,
          pricingMethod: input.pricingMethod,
          targetMarginOrMarkupPct: input.targetMarginOrMarkupPct,
          contingencyPct: input.contingencyPct,
          roundingStep: input.roundingStep,
          roundingMode: input.roundingMode,
          validityDays: input.validityDays,
          paymentTerms: input.paymentTerms ?? null,
          deliveryTerms: input.deliveryTerms ?? null,
          leadTimeDays: input.leadTimeDays ?? null,
          assumptions: input.assumptions ?? null,
          internalNotes: input.internalNotes ?? null,
          engineeringSnapshotJson: this.buildEngineeringSnapshot(dfmReview, drawingRevision),
          assignedToUserId: input.assignedToUserId ?? null,
          revisionReason: null,
          createdBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_CREATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: created.id,
          previousValues: null,
          updatedValues: {
            costingNumber: created.costingNumber,
            versionNumber: created.versionNumber,
            rfqId: rfq.id,
            rfqItemId: item.id,
            dfmReviewId: dfmReview.id,
            drawingRevisionId: created.drawingRevisionId,
            baseQuantity: created.baseQuantity,
            currencyCode: created.currencyCode,
          },
          metadata: {
            rfqNumber: rfq.rfqNumber,
            customerPartNumber: item.customerPartNumber,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      if (created.assignedToUserId && created.assignedToUserId !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: created.assignedToUserId,
          category: 'SYSTEM',
          title: 'Costing Sheet Assigned',
          message: `Costing sheet ${created.costingNumber} (${item.customerPartNumber}, RFQ ${rfq.rfqNumber}) was assigned to you.`,
          entityType: 'costing_sheet',
          entityId: created.id,
        });
      }

      return created.id;
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getCostingSheetById(sheetId);
  }

  async reviseCostingSheet(
    costingSheetId: string,
    input: ReviseCostingSheetInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    const newSheetId = await this.runTx(async (tx) => {
      // Acquire locks strictly in canonical order (never locking costing_sheets before dfm_reviews):
      // 1. rfqs (FOR SHARE) -> 2. rfq_items (FOR UPDATE) -> 3. dfm_reviews (FOR SHARE)
      // -> 4. engineering_drawing_revisions (FOR SHARE) -> 5. costing_sheets (FOR UPDATE)
      const hint = await this.costingRepo.findSheetScopeHint(costingSheetId);
      if (!hint) {
        throw ApiError.notFound('Costing sheet not found');
      }

      const rfq = await this.costingRepo.findRfqForShare(hint.rfqId, tx);
      if (!rfq) {
        throw ApiError.notFound('Parent RFQ not found');
      }
      const item = await this.costingRepo.findRfqItemForUpdate(hint.rfqItemId, tx);
      if (!item || item.rfqId !== rfq.id) {
        throw ApiError.notFound('Parent RFQ item not found');
      }

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(
          `Cannot revise costing sheet when parent RFQ is in status ${rfq.status}`,
        );
      }
      if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
        throw ApiError.conflict(
          `Cannot revise costing sheet when RFQ item is in status ${item.status}`,
        );
      }
      if (item.status !== 'DFM_APPROVED' && item.status !== 'COSTED') {
        throw ApiError.conflict(
          `RFQ item must have DFM approved before revising costing (current status: ${item.status})`,
        );
      }

      const targetDfmReview = input.dfmReviewId
        ? await this.costingRepo.findDfmReviewForShare(input.dfmReviewId, tx)
        : await this.costingRepo.findLatestApprovedDfmReviewForShare(item.id, tx);

      if (!targetDfmReview || targetDfmReview.rfqItemId !== item.id) {
        throw ApiError.conflict('No matching DFM review found for this RFQ item');
      }
      if (targetDfmReview.status !== 'APPROVED') {
        throw ApiError.conflict(
          `Costing revision requires an APPROVED DFM review; ${targetDfmReview.dfmNumber} is in status ${targetDfmReview.status}`,
        );
      }
      if (targetDfmReview.feasibilityOutcome === 'NOT_FEASIBLE') {
        throw ApiError.conflict(
          `Cannot revise costing sheet for DFM review ${targetDfmReview.dfmNumber} because feasibilityOutcome is NOT_FEASIBLE`,
        );
      }

      let drawingRevision: DrawingRevisionRecord | null = null;
      if (targetDfmReview.targetRevisionId) {
        drawingRevision = await this.costingRepo.findDrawingRevisionForShare(
          targetDfmReview.targetRevisionId,
          tx,
        );
        if (!drawingRevision || drawingRevision.status !== 'ACTIVE') {
          throw ApiError.conflict(
            'DFM target drawing revision is no longer ACTIVE; reopen DFM review before costing',
          );
        }
      }

      const source = await this.costingRepo.findByIdForUpdate(costingSheetId, tx);
      if (!source || source.rfqItemId !== item.id) {
        throw ApiError.notFound('Costing sheet not found');
      }

      if (!REVISABLE_COSTING_STATUSES.has(source.status)) {
        throw ApiError.conflict(
          `Only APPROVED, REJECTED, or CANCELLED costing sheets can be revised (current status: ${source.status})`,
        );
      }

      const existingWorking = await this.costingRepo.findActiveWorkingForItemForUpdate(
        item.id,
        tx,
      );
      if (existingWorking) {
        throw ApiError.conflict(
          `An active costing sheet (${existingWorking.costingNumber}, status ${existingWorking.status}) already exists for this RFQ item`,
        );
      }

      const dfmReview = targetDfmReview;

      const assigneeId =
        input.assignedToUserId !== undefined ? input.assignedToUserId : source.assignedToUserId;
      if (assigneeId) {
        await this.validateActiveUser(assigneeId, tx);
      }

      const maxVersion = await this.costingRepo.findMaxVersionForItem(item.id, tx);
      const allocated = await this.sequenceService.allocateNextNumber(COSTING_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });
      const reason = input.reason.trim();

      const created = await this.costingRepo.createSheet(
        {
          costingNumber: allocated.documentNumber,
          rfqId: rfq.id,
          rfqItemId: item.id,
          dfmReviewId: dfmReview.id,
          drawingRevisionId: drawingRevision?.id ?? null,
          supersedesCostingId: source.id,
          versionNumber: maxVersion + 1,
          currencyCode: source.currencyCode,
          exchangeRateToInr: source.exchangeRateToInr,
          baseQuantity: source.baseQuantity,
          unitOfMeasure: source.unitOfMeasure,
          pricingMethod: source.pricingMethod,
          targetMarginOrMarkupPct: source.targetMarginOrMarkupPct,
          contingencyPct: source.contingencyPct,
          roundingStep: source.roundingStep,
          roundingMode: source.roundingMode,
          validityDays: source.validityDays,
          paymentTerms: source.paymentTerms,
          deliveryTerms: source.deliveryTerms,
          leadTimeDays: source.leadTimeDays,
          assumptions: source.assumptions,
          internalNotes: source.internalNotes,
          engineeringSnapshotJson: this.buildEngineeringSnapshot(dfmReview, drawingRevision),
          assignedToUserId: assigneeId ?? null,
          revisionReason: reason,
          createdBy: actor.userId,
        },
        tx,
      );

      if (input.copyChildren) {
        const [mats, ops, charges, tiers] = await Promise.all([
          this.costingRepo.listMaterials(source.id, tx),
          this.costingRepo.listProcessOperations(source.id, tx),
          this.costingRepo.listToolingAndCharges(source.id, tx),
          this.costingRepo.listQuantityBreaks(source.id, tx),
        ]);

        for (const m of mats) {
          await this.costingRepo.createMaterial(
            {
              costingSheetId: created.id,
              lineOrder: m.lineOrder,
              materialName: m.materialName,
              materialGrade: m.materialGrade,
              materialSpec: m.materialSpec,
              materialForm: m.materialForm,
              inputBasis: m.inputBasis,
              netWeightKg: m.netWeightKg,
              grossInputWeightKg: m.grossInputWeightKg,
              scrapAllowancePct: m.scrapAllowancePct,
              recoverableScrapWeightKg: m.recoverableScrapWeightKg,
              materialRatePerKg: m.materialRatePerKg,
              scrapRecoveryRatePerKg: m.scrapRecoveryRatePerKg,
              scrapRecoveryPct: m.scrapRecoveryPct,
              notes: m.notes,
            },
            tx,
          );
        }

        for (const op of ops) {
          await this.costingRepo.createProcessOperation(
            {
              costingSheetId: created.id,
              operationNumber: op.operationNumber,
              operationName: op.operationName,
              processCategory: op.processCategory,
              machineClass: op.machineClass,
              isSubcontracted: op.isSubcontracted,
              subcontractVendorHint: op.subcontractVendorHint,
              subcontractUnitRate: op.subcontractUnitRate,
              cycleTimeSec: op.cycleTimeSec,
              cavitiesPerCycle: op.cavitiesPerCycle,
              machineRatePerHr: op.machineRatePerHr,
              setupTimeMins: op.setupTimeMins,
              setupLabourRatePerHr: op.setupLabourRatePerHr,
              batchCapacity: op.batchCapacity,
              yieldLossPct: op.yieldLossPct,
              labourBasis: op.labourBasis,
              operatorCount: op.operatorCount,
              directLabourHoursPerUnit: op.directLabourHoursPerUnit,
              labourRatePerHr: op.labourRatePerHr,
              notes: op.notes,
            },
            tx,
          );
        }

        for (const ch of charges) {
          await this.costingRepo.createToolingAndCharge(
            {
              costingSheetId: created.id,
              lineOrder: ch.lineOrder,
              chargeDomain: ch.chargeDomain,
              description: ch.description,
              allocationType: ch.allocationType,
              amount: ch.amount,
              percentageValue: ch.percentageValue,
              amortizationQuantity: ch.amortizationQuantity,
              expectedToolLifeQty: ch.expectedToolLifeQty,
              batchSize: ch.batchSize,
              notes: ch.notes,
            },
            tx,
          );
        }

        for (const tb of tiers) {
          await this.costingRepo.createQuantityBreak(
            {
              costingSheetId: created.id,
              tierOrder: tb.tierOrder,
              minQty: tb.minQty,
              maxQty: tb.maxQty,
              referenceQty: tb.referenceQty,
              isPrimaryRfqTier: tb.isPrimaryRfqTier,
              pricingMethodOverride: tb.pricingMethodOverride,
              targetMarginOrMarkupPctOverride: tb.targetMarginOrMarkupPctOverride,
            },
            tx,
          );
        }
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_REVISED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: created.id,
          previousValues: {
            sourceCostingId: source.id,
            sourceCostingNumber: source.costingNumber,
            sourceVersionNumber: source.versionNumber,
            sourceStatus: source.status,
          },
          updatedValues: {
            costingNumber: created.costingNumber,
            versionNumber: created.versionNumber,
            dfmReviewId: created.dfmReviewId,
            copyChildren: input.copyChildren,
          },
          metadata: { reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return created.id;
    });

    return this.getCostingSheetById(newSheetId);
  }

  async updateCostingSheetHeader(
    costingSheetId: string,
    input: UpdateCostingSheetInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const nextPricingMethod = input.pricingMethod ?? sheet.pricingMethod;
      const nextTargetPct = input.targetMarginOrMarkupPct ?? sheet.targetMarginOrMarkupPct;
      if (nextPricingMethod === 'GROSS_MARGIN_ON_PRICE' && Number(nextTargetPct) >= 100) {
        throw ApiError.conflict('GROSS_MARGIN_ON_PRICE percentage must be strictly less than 100');
      }

      const updated = await this.costingRepo.updateSheet(
        sheet.id,
        {
          ...input,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_UPDATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: {
            pricingMethod: sheet.pricingMethod,
            targetMarginOrMarkupPct: sheet.targetMarginOrMarkupPct,
            baseQuantity: sheet.baseQuantity,
            currencyCode: sheet.currencyCode,
          },
          updatedValues: {
            pricingMethod: updated.pricingMethod,
            targetMarginOrMarkupPct: updated.targetMarginOrMarkupPct,
            baseQuantity: updated.baseQuantity,
            currencyCode: updated.currencyCode,
          },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async assignCostingSheet(
    costingSheetId: string,
    input: AssignCostingSheetInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(`Cannot assign costing sheet when parent RFQ is ${rfq.status}`);
      }
      if (sheet.status !== 'DRAFT' && sheet.status !== 'SUBMITTED_FOR_APPROVAL') {
        throw ApiError.conflict(
          `Cannot assign costing sheet in terminal status ${sheet.status}`,
        );
      }

      let assignee: { id: string; email: string } | null = null;
      if (input.assignedToUserId) {
        assignee = await this.validateActiveUser(input.assignedToUserId, tx);
      }

      await this.costingRepo.updateSheet(
        sheet.id,
        {
          assignedToUserId: input.assignedToUserId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_ASSIGNED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { assignedToUserId: sheet.assignedToUserId },
          updatedValues: { assignedToUserId: input.assignedToUserId },
          metadata: { costingNumber: sheet.costingNumber },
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
          title: 'Costing Sheet Assigned',
          message: `Costing sheet ${sheet.costingNumber} (${item.customerPartNumber}) was assigned to you.`,
          entityType: 'costing_sheet',
          entityId: sheet.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getCostingSheetById(costingSheetId);
  }

  // ---- Material Items CRUD ----

  async addMaterialItem(
    costingSheetId: string,
    input: CreateMaterialItemInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const existing = await this.costingRepo.listMaterials(sheet.id, tx);
      const nextOrder =
        input.lineOrder ?? existing.reduce((max, row) => Math.max(max, row.lineOrder), 0) + 1;

      const created = await this.costingRepo.createMaterial(
        {
          costingSheetId: sheet.id,
          lineOrder: nextOrder,
          materialName: input.materialName,
          materialGrade: input.materialGrade,
          materialSpec: input.materialSpec ?? null,
          materialForm: input.materialForm,
          inputBasis: input.inputBasis,
          netWeightKg: input.netWeightKg,
          grossInputWeightKg:
            input.inputBasis === 'GROSS_AND_NET_WEIGHT' ? (input.grossInputWeightKg ?? null) : null,
          scrapAllowancePct:
            input.inputBasis === 'NET_WEIGHT_AND_SCRAP_PCT'
              ? (input.scrapAllowancePct ?? null)
              : (input.scrapAllowancePct ?? null),
          recoverableScrapWeightKg: input.recoverableScrapWeightKg,
          materialRatePerKg: input.materialRatePerKg,
          scrapRecoveryRatePerKg: input.scrapRecoveryRatePerKg,
          scrapRecoveryPct: input.scrapRecoveryPct,
          notes: input.notes ?? null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_MATERIAL_ADDED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: null,
          updatedValues: { materialItemId: created.id, lineOrder: created.lineOrder },
          metadata: { costingNumber: sheet.costingNumber, materialGrade: created.materialGrade },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async updateMaterialItem(
    costingSheetId: string,
    materialItemId: string,
    input: UpdateMaterialItemInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findMaterialForUpdate(sheet.id, materialItemId, tx);
      if (!current) {
        throw ApiError.notFound('Material item not found');
      }

      const mergedBasis = input.inputBasis ?? current.inputBasis;
      const mergedNet = input.netWeightKg ?? current.netWeightKg;
      const mergedGross =
        input.grossInputWeightKg !== undefined
          ? input.grossInputWeightKg
          : current.grossInputWeightKg;
      const mergedScrapPct =
        input.scrapAllowancePct !== undefined
          ? input.scrapAllowancePct
          : current.scrapAllowancePct;

      if (mergedBasis === 'GROSS_AND_NET_WEIGHT') {
        if (mergedGross === null || Number(mergedGross) < Number(mergedNet)) {
          throw ApiError.conflict(
            'grossInputWeightKg must be >= netWeightKg when inputBasis is GROSS_AND_NET_WEIGHT',
          );
        }
        if (mergedScrapPct !== null && Number(mergedScrapPct) !== 0) {
          throw ApiError.conflict(
            'scrapAllowancePct must be null or 0 when inputBasis is GROSS_AND_NET_WEIGHT',
          );
        }
      } else {
        if (mergedGross !== null) {
          throw ApiError.conflict(
            'grossInputWeightKg must be null when inputBasis is NET_WEIGHT_AND_SCRAP_PCT',
          );
        }
        if (mergedScrapPct === null) {
          throw ApiError.conflict(
            'scrapAllowancePct is required when inputBasis is NET_WEIGHT_AND_SCRAP_PCT',
          );
        }
      }

      await this.costingRepo.updateMaterial(
        sheet.id,
        materialItemId,
        {
          ...input,
          effectiveGrossWeightKg: null,
          grossMaterialCost: null,
          scrapCredit: null,
          netMaterialCost: null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_MATERIAL_UPDATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { materialItemId, inputBasis: current.inputBasis },
          updatedValues: { materialItemId, inputBasis: mergedBasis },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async deleteMaterialItem(
    costingSheetId: string,
    materialItemId: string,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findMaterialForUpdate(sheet.id, materialItemId, tx);
      if (!current) {
        throw ApiError.notFound('Material item not found');
      }
      await this.costingRepo.deleteMaterial(sheet.id, materialItemId, tx);

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_MATERIAL_DELETED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { materialItemId, lineOrder: current.lineOrder },
          updatedValues: null,
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  // ---- Process Operations CRUD ----

  async addProcessOperation(
    costingSheetId: string,
    input: CreateProcessOpInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const existing = await this.costingRepo.listProcessOperations(sheet.id, tx);
      const nextOp =
        input.operationNumber ??
        existing.reduce((max, row) => Math.max(max, row.operationNumber), 0) + 10;

      const created = await this.costingRepo.createProcessOperation(
        {
          costingSheetId: sheet.id,
          operationNumber: nextOp,
          operationName: input.operationName,
          processCategory: input.processCategory,
          machineClass: input.machineClass ?? null,
          isSubcontracted: input.isSubcontracted,
          subcontractVendorHint: input.subcontractVendorHint ?? null,
          subcontractUnitRate: input.isSubcontracted ? (input.subcontractUnitRate ?? null) : null,
          cycleTimeSec: input.cycleTimeSec,
          cavitiesPerCycle: input.cavitiesPerCycle,
          machineRatePerHr: input.machineRatePerHr,
          setupTimeMins: input.setupTimeMins,
          setupLabourRatePerHr: input.setupLabourRatePerHr,
          batchCapacity: input.batchCapacity ?? null,
          yieldLossPct: input.yieldLossPct,
          labourBasis: input.labourBasis,
          operatorCount: input.operatorCount,
          directLabourHoursPerUnit: input.directLabourHoursPerUnit,
          labourRatePerHr: input.labourRatePerHr,
          notes: input.notes ?? null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_OPERATION_ADDED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: null,
          updatedValues: {
            operationId: created.id,
            operationNumber: created.operationNumber,
            processCategory: created.processCategory,
          },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async updateProcessOperation(
    costingSheetId: string,
    operationId: string,
    input: UpdateProcessOpInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findProcessOperationForUpdate(
        sheet.id,
        operationId,
        tx,
      );
      if (!current) {
        throw ApiError.notFound('Process operation not found');
      }

      const mergedSub = input.isSubcontracted ?? current.isSubcontracted;
      const mergedSubRate =
        input.subcontractUnitRate !== undefined
          ? input.subcontractUnitRate
          : current.subcontractUnitRate;
      const mergedCycle = input.cycleTimeSec ?? current.cycleTimeSec;
      const mergedMachineRate = input.machineRatePerHr ?? current.machineRatePerHr;
      const mergedSetup = input.setupTimeMins ?? current.setupTimeMins;
      const mergedSetupRate = input.setupLabourRatePerHr ?? current.setupLabourRatePerHr;
      const mergedLabBasis = input.labourBasis ?? current.labourBasis;
      const mergedOpsCount = input.operatorCount ?? current.operatorCount;
      const mergedDirectHrs = input.directLabourHoursPerUnit ?? current.directLabourHoursPerUnit;

      if (mergedSub) {
        if (mergedSubRate === null) {
          throw ApiError.conflict('subcontractUnitRate is required when isSubcontracted is true');
        }
        if (
          Number(mergedMachineRate) !== 0 ||
          Number(mergedCycle) !== 0 ||
          Number(mergedSetup) !== 0 ||
          Number(mergedSetupRate) !== 0 ||
          Number(mergedOpsCount) !== 0 ||
          Number(mergedDirectHrs) !== 0
        ) {
          throw ApiError.conflict(
            'Subcontracted operations must keep internal cycle, machine, setup, and labour values at zero',
          );
        }
      } else if (mergedSubRate !== null) {
        throw ApiError.conflict('subcontractUnitRate must be null when isSubcontracted is false');
      }

      if (mergedLabBasis === 'CYCLE_BASED' && Number(mergedDirectHrs) !== 0) {
        throw ApiError.conflict('directLabourHoursPerUnit must be 0 when labourBasis is CYCLE_BASED');
      }
      if (mergedLabBasis === 'DIRECT_HOURS' && Number(mergedOpsCount) !== 0) {
        throw ApiError.conflict('operatorCount must be 0 when labourBasis is DIRECT_HOURS');
      }

      await this.costingRepo.updateProcessOperation(
        sheet.id,
        operationId,
        {
          ...input,
          processCostPerUnit: null,
          setupCostPerUnit: null,
          subcontractCostPerUnit: null,
          directLabourCostPerUnit: null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_OPERATION_UPDATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { operationId, operationNumber: current.operationNumber },
          updatedValues: { operationId, isSubcontracted: mergedSub, labourBasis: mergedLabBasis },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async deleteProcessOperation(
    costingSheetId: string,
    operationId: string,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findProcessOperationForUpdate(
        sheet.id,
        operationId,
        tx,
      );
      if (!current) {
        throw ApiError.notFound('Process operation not found');
      }
      await this.costingRepo.deleteProcessOperation(sheet.id, operationId, tx);

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_OPERATION_DELETED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { operationId, operationNumber: current.operationNumber },
          updatedValues: null,
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  // ---- Tooling & Charges CRUD ----

  async addToolingOrCharge(
    costingSheetId: string,
    input: CreateToolingChargeInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const existing = await this.costingRepo.listToolingAndCharges(sheet.id, tx);
      const nextOrder =
        input.lineOrder ?? existing.reduce((max, row) => Math.max(max, row.lineOrder), 0) + 1;

      const created = await this.costingRepo.createToolingAndCharge(
        {
          costingSheetId: sheet.id,
          lineOrder: nextOrder,
          chargeDomain: input.chargeDomain,
          description: input.description,
          allocationType: input.allocationType,
          amount: input.amount,
          percentageValue: input.percentageValue ?? null,
          amortizationQuantity: input.amortizationQuantity ?? null,
          expectedToolLifeQty: input.expectedToolLifeQty ?? null,
          batchSize: input.batchSize ?? null,
          notes: input.notes ?? null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_CHARGE_ADDED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: null,
          updatedValues: {
            chargeId: created.id,
            lineOrder: created.lineOrder,
            chargeDomain: created.chargeDomain,
            allocationType: created.allocationType,
          },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async updateToolingOrCharge(
    costingSheetId: string,
    chargeId: string,
    input: UpdateToolingChargeInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findToolingAndChargeForUpdate(sheet.id, chargeId, tx);
      if (!current) {
        throw ApiError.notFound('Tooling or charge line not found');
      }

      const mergedDomain = input.chargeDomain ?? current.chargeDomain;
      const alloc = input.allocationType ?? current.allocationType;
      const amt = input.amount ?? current.amount;
      const pct =
        input.percentageValue !== undefined ? input.percentageValue : current.percentageValue;
      const amortQty =
        input.amortizationQuantity !== undefined
          ? input.amortizationQuantity
          : current.amortizationQuantity;
      const lifeQty =
        input.expectedToolLifeQty !== undefined
          ? input.expectedToolLifeQty
          : current.expectedToolLifeQty;
      const batchSz = input.batchSize !== undefined ? input.batchSize : current.batchSize;

      if (alloc === 'PERCENT_OF_MFG_COST' || alloc === 'PERCENT_OF_CONVERSION') {
        if (
          mergedDomain === 'TOOLING' ||
          mergedDomain === 'DIE_MOULD' ||
          mergedDomain === 'FIXTURE' ||
          mergedDomain === 'JIG' ||
          mergedDomain === 'DEVELOPMENT_NRE'
        ) {
          throw ApiError.conflict(
            `Percentage allocation (${alloc}) cannot be used on tooling domain ${mergedDomain}`,
          );
        }
        if (pct === null || Number(amt) !== 0 || amortQty !== null || batchSz !== null) {
          throw ApiError.conflict(
            `${alloc} requires percentageValue with amount=0 and null amortization/batch sizes`,
          );
        }
      } else if (alloc === 'AMORTIZED') {
        if (amortQty === null || pct !== null || batchSz !== null) {
          throw ApiError.conflict(
            'AMORTIZED charge requires amortizationQuantity with null percentageValue/batchSize',
          );
        }
        if (lifeQty !== null && Number(lifeQty) < Number(amortQty)) {
          throw ApiError.conflict('expectedToolLifeQty must be >= amortizationQuantity');
        }
      } else if (alloc === 'FIXED_PER_BATCH') {
        if (batchSz === null || pct !== null || amortQty !== null) {
          throw ApiError.conflict(
            'FIXED_PER_BATCH charge requires batchSize with null percentageValue/amortizationQuantity',
          );
        }
      } else if (pct !== null || amortQty !== null || batchSz !== null) {
        throw ApiError.conflict(
          `${alloc} charge must not specify percentageValue, amortizationQuantity, or batchSize`,
        );
      }

      await this.costingRepo.updateToolingAndCharge(
        sheet.id,
        chargeId,
        {
          ...input,
          amortizedOrUnitAmount: null,
          oneTimeAmount: null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_CHARGE_UPDATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { chargeId, allocationType: current.allocationType },
          updatedValues: { chargeId, allocationType: alloc },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async deleteToolingOrCharge(
    costingSheetId: string,
    chargeId: string,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findToolingAndChargeForUpdate(sheet.id, chargeId, tx);
      if (!current) {
        throw ApiError.notFound('Tooling or charge line not found');
      }
      await this.costingRepo.deleteToolingAndCharge(sheet.id, chargeId, tx);

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_CHARGE_DELETED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { chargeId, lineOrder: current.lineOrder },
          updatedValues: null,
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  // ---- Quantity Breaks CRUD ----

  async addQuantityBreak(
    costingSheetId: string,
    input: CreateQuantityBreakInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const existing = await this.costingRepo.listQuantityBreaks(sheet.id, tx);
      const nextOrder =
        input.tierOrder ?? existing.reduce((max, row) => Math.max(max, row.tierOrder), 0) + 1;

      const effectiveMethod = input.pricingMethodOverride ?? sheet.pricingMethod;
      if (
        effectiveMethod === 'GROSS_MARGIN_ON_PRICE' &&
        input.targetMarginOrMarkupPctOverride !== undefined &&
        input.targetMarginOrMarkupPctOverride !== null &&
        Number(input.targetMarginOrMarkupPctOverride) >= 100
      ) {
        throw ApiError.conflict(
          'Effective GROSS_MARGIN_ON_PRICE percentage on tier must be strictly less than 100',
        );
      }

      const proposedTiers = [
        ...existing.map((e) => ({
          id: e.id,
          tierOrder: e.tierOrder,
          minQty: e.minQty,
          maxQty: e.maxQty,
          referenceQty: e.referenceQty,
          isPrimaryRfqTier: e.isPrimaryRfqTier,
        })),
        {
          tierOrder: nextOrder,
          minQty: input.minQty,
          maxQty: input.maxQty ?? null,
          referenceQty: input.referenceQty,
          isPrimaryRfqTier: input.isPrimaryRfqTier,
        },
      ];
      validateQuantityBreakIntervals(proposedTiers);

      const created = await this.costingRepo.createQuantityBreak(
        {
          costingSheetId: sheet.id,
          tierOrder: nextOrder,
          minQty: input.minQty,
          maxQty: input.maxQty ?? null,
          referenceQty: input.referenceQty,
          isPrimaryRfqTier: input.isPrimaryRfqTier,
          pricingMethodOverride: input.pricingMethodOverride ?? null,
          targetMarginOrMarkupPctOverride: input.targetMarginOrMarkupPctOverride ?? null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_QTY_BREAK_ADDED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: null,
          updatedValues: {
            quantityBreakId: created.id,
            tierOrder: created.tierOrder,
            minQty: created.minQty,
            maxQty: created.maxQty,
          },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async updateQuantityBreak(
    costingSheetId: string,
    quantityBreakId: string,
    input: UpdateQuantityBreakInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const existing = await this.costingRepo.listQuantityBreaks(sheet.id, tx);
      const current = existing.find((e) => e.id === quantityBreakId);
      if (!current) {
        throw ApiError.notFound('Quantity break tier not found');
      }

      const mergedMethod =
        input.pricingMethodOverride !== undefined
          ? input.pricingMethodOverride
          : current.pricingMethodOverride;
      const mergedPct =
        input.targetMarginOrMarkupPctOverride !== undefined
          ? input.targetMarginOrMarkupPctOverride
          : current.targetMarginOrMarkupPctOverride;

      const effectiveMethod = mergedMethod ?? sheet.pricingMethod;
      if (
        effectiveMethod === 'GROSS_MARGIN_ON_PRICE' &&
        mergedPct !== null &&
        Number(mergedPct) >= 100
      ) {
        throw ApiError.conflict(
          'Effective GROSS_MARGIN_ON_PRICE percentage on tier must be strictly less than 100',
        );
      }

      const proposedTiers = existing.map((e) =>
        e.id === quantityBreakId
          ? {
              id: e.id,
              tierOrder: input.tierOrder ?? e.tierOrder,
              minQty: input.minQty ?? e.minQty,
              maxQty: input.maxQty !== undefined ? input.maxQty : e.maxQty,
              referenceQty: input.referenceQty ?? e.referenceQty,
              isPrimaryRfqTier: input.isPrimaryRfqTier ?? e.isPrimaryRfqTier,
            }
          : {
              id: e.id,
              tierOrder: e.tierOrder,
              minQty: e.minQty,
              maxQty: e.maxQty,
              referenceQty: e.referenceQty,
              isPrimaryRfqTier: e.isPrimaryRfqTier,
            },
      );
      validateQuantityBreakIntervals(proposedTiers);

      await this.costingRepo.updateQuantityBreak(
        sheet.id,
        quantityBreakId,
        {
          ...input,
          netMaterialCostPerUnit: null,
          conversionCostPerUnit: null,
          setupCostPerUnit: null,
          overheadCostPerUnit: null,
          totalMfgCostPerUnit: null,
          costWithContingencyPerUnit: null,
          sellingPricePerUnit: null,
          effectiveMarginPct: null,
          totalTierReferenceValue: null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_QTY_BREAK_UPDATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { quantityBreakId, tierOrder: current.tierOrder },
          updatedValues: { quantityBreakId, tierOrder: input.tierOrder ?? current.tierOrder },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async deleteQuantityBreak(
    costingSheetId: string,
    quantityBreakId: string,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const current = await this.costingRepo.findQuantityBreakForUpdate(
        sheet.id,
        quantityBreakId,
        tx,
      );
      if (!current) {
        throw ApiError.notFound('Quantity break tier not found');
      }
      await this.costingRepo.deleteQuantityBreak(sheet.id, quantityBreakId, tx);

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_QTY_BREAK_DELETED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { quantityBreakId, tierOrder: current.tierOrder },
          updatedValues: null,
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  // ---- Calculate, Submit, Approve, Reject, Cancel, Invalidation Ack ----

  async calculateCostingSheet(
    costingSheetId: string,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);
      this.assertDraftEditable(rfq, item, sheet);

      const [materials, processOps, toolingCharges, quantityBreaks] = await Promise.all([
        this.costingRepo.listMaterials(sheet.id, tx),
        this.costingRepo.listProcessOperations(sheet.id, tx),
        this.costingRepo.listToolingAndCharges(sheet.id, tx),
        this.costingRepo.listQuantityBreaks(sheet.id, tx),
      ]);

      const calc = runPureCalculation({
        dfmReviewId: sheet.dfmReviewId,
        drawingRevisionId: sheet.drawingRevisionId,
        currencyCode: sheet.currencyCode,
        exchangeRateToInr: sheet.exchangeRateToInr,
        baseQuantity: sheet.baseQuantity,
        unitOfMeasure: sheet.unitOfMeasure,
        pricingMethod: sheet.pricingMethod,
        targetMarginOrMarkupPct: sheet.targetMarginOrMarkupPct,
        contingencyPct: sheet.contingencyPct,
        roundingStep: sheet.roundingStep,
        roundingMode: sheet.roundingMode,
        materialItems: materials,
        processOperations: processOps,
        toolingAndCharges: toolingCharges,
        quantityBreaks,
      });

      const now = new Date();
      for (const m of calc.materialLines) {
        await this.costingRepo.updateMaterial(
          sheet.id,
          m.id,
          {
            effectiveGrossWeightKg: m.effectiveGrossWeightKg,
            grossMaterialCost: m.grossMaterialCost,
            scrapCredit: m.scrapCredit,
            netMaterialCost: m.netMaterialCost,
          },
          tx,
        );
      }

      for (const op of calc.processLines) {
        await this.costingRepo.updateProcessOperation(
          sheet.id,
          op.id,
          {
            processCostPerUnit: op.processCostPerUnit,
            setupCostPerUnit: op.setupCostPerUnit,
            subcontractCostPerUnit: op.subcontractCostPerUnit,
            directLabourCostPerUnit: op.directLabourCostPerUnit,
          },
          tx,
        );
      }

      for (const ch of calc.toolingChargeLines) {
        await this.costingRepo.updateToolingAndCharge(
          sheet.id,
          ch.id,
          {
            amortizedOrUnitAmount: ch.amortizedOrUnitAmount,
            oneTimeAmount: ch.oneTimeAmount,
          },
          tx,
        );
      }

      for (const tb of calc.quantityBreakLines) {
        await this.costingRepo.updateQuantityBreak(
          sheet.id,
          tb.id,
          {
            netMaterialCostPerUnit: tb.netMaterialCostPerUnit,
            conversionCostPerUnit: tb.conversionCostPerUnit,
            setupCostPerUnit: tb.setupCostPerUnit,
            overheadCostPerUnit: tb.overheadCostPerUnit,
            totalMfgCostPerUnit: tb.totalMfgCostPerUnit,
            costWithContingencyPerUnit: tb.costWithContingencyPerUnit,
            sellingPricePerUnit: tb.sellingPricePerUnit,
            effectiveMarginPct: tb.effectiveMarginPct,
            totalTierReferenceValue: tb.totalTierReferenceValue,
          },
          tx,
        );
      }

      await this.costingRepo.updateSheet(
        sheet.id,
        {
          formulaVersion: calc.formulaVersion,
          engineVersion: calc.engineVersion,
          calculationHash: calc.calculationHash,
          calculatedAt: now,
          calculatedBy: actor.userId,
          ...calc.header,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_CALCULATED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { calculationHash: sheet.calculationHash },
          updatedValues: {
            calculationHash: calc.calculationHash,
            totalMfgCostPerUnit: calc.header.totalMfgCostPerUnit,
            recommendedSellingPricePerUnit: calc.header.recommendedSellingPricePerUnit,
            effectiveMarginPct: calc.header.effectiveMarginPct,
          },
          metadata: { costingNumber: sheet.costingNumber, engineVersion: calc.engineVersion },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async submitCostingSheet(
    costingSheetId: string,
    input: OptionalNoteCostingInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, item, dfmReview, drawingRevision, sheet } = await this.lockSheetChain(
        costingSheetId,
        tx,
      );

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(`Cannot submit costing when parent RFQ is ${rfq.status}`);
      }
      if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
        throw ApiError.conflict(`Cannot submit costing when RFQ item is ${item.status}`);
      }
      if (sheet.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Only DRAFT costing sheets can be submitted (current status: ${sheet.status})`,
        );
      }

      await this.assertEngineeringValidForProgression(sheet, dfmReview, drawingRevision, tx);

      const { hash, materials, processOps } = await this.loadAndComputeCurrentHash(sheet, tx);
      if (materials.length === 0 && processOps.length === 0) {
        throw ApiError.conflict(
          'Cannot submit a costing sheet without material items or process operations',
        );
      }
      if (!sheet.calculationHash || !sheet.calculatedAt || sheet.calculationHash !== hash) {
        throw ApiError.conflict(
          'Costing sheet calculation is missing or stale after edits; calculate before submitting for approval',
        );
      }

      const now = new Date();
      await this.costingRepo.updateSheet(
        sheet.id,
        {
          status: 'SUBMITTED_FOR_APPROVAL',
          submittedBy: actor.userId,
          submittedAt: now,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_SUBMITTED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { status: sheet.status },
          updatedValues: {
            status: 'SUBMITTED_FOR_APPROVAL',
            calculationHash: sheet.calculationHash,
            recommendedSellingPricePerUnit: sheet.recommendedSellingPricePerUnit,
          },
          metadata: { costingNumber: sheet.costingNumber, notes: input.notes ?? null },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async approveCostingSheet(
    costingSheetId: string,
    input: OptionalNoteCostingInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { rfq, item, dfmReview, drawingRevision, sheet } = await this.lockSheetChain(
        costingSheetId,
        tx,
      );

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(`Cannot approve costing when parent RFQ is ${rfq.status}`);
      }
      if (item.status === 'CANCELLED' || item.status === 'QUOTED') {
        throw ApiError.conflict(`Cannot approve costing when RFQ item is ${item.status}`);
      }
      if (sheet.status !== 'SUBMITTED_FOR_APPROVAL') {
        throw ApiError.conflict(
          `Only SUBMITTED_FOR_APPROVAL costing sheets can be approved (current status: ${sheet.status})`,
        );
      }

      if (!this.allowSelfApproval && !actor.isSuperAdmin && sheet.submittedBy === actor.userId) {
        throw ApiError.forbidden('Submitter cannot approve their own costing sheet');
      }

      await this.assertEngineeringValidForProgression(sheet, dfmReview, drawingRevision, tx);

      const { hash } = await this.loadAndComputeCurrentHash(sheet, tx);
      if (!sheet.calculationHash || !sheet.calculatedAt || sheet.calculationHash !== hash) {
        throw ApiError.conflict(
          'Costing sheet calculation hash does not match current lines; return to DRAFT or revise',
        );
      }

      const now = new Date();
      const priorApproved = await this.costingRepo.findApprovedForItemForUpdate(item.id, tx);
      if (priorApproved && priorApproved.id !== sheet.id) {
        await this.costingRepo.updateSheet(
          priorApproved.id,
          {
            status: 'SUPERSEDED',
            supersededAt: now,
            updatedBy: actor.userId,
          },
          tx,
        );
      }

      const updated = await this.costingRepo.updateSheet(
        sheet.id,
        {
          status: 'APPROVED',
          approvedBy: actor.userId,
          approvedAt: now,
          approvalNotes: input.notes ?? null,
          updatedBy: actor.userId,
        },
        tx,
      );

      const prevItemStatus = item.status;
      if (item.status !== 'COSTED') {
        await this.costingRepo.updateRfqItemStatus(item.id, 'COSTED', tx);
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_APPROVED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: updated.id,
          previousValues: {
            status: sheet.status,
            rfqItemStatus: prevItemStatus,
            supersededApprovedCostingId: priorApproved?.id ?? null,
          },
          updatedValues: {
            status: 'APPROVED',
            rfqItemStatus: 'COSTED',
            calculationHash: updated.calculationHash,
            recommendedSellingPricePerUnit: updated.recommendedSellingPricePerUnit,
          },
          metadata: {
            costingNumber: updated.costingNumber,
            approvalNotes: input.notes ?? null,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const notifyUser = updated.submittedBy ?? updated.assignedToUserId ?? updated.createdBy;
      if (notifyUser && notifyUser !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: notifyUser,
          category: 'SYSTEM',
          title: 'Costing Sheet Approved',
          message: `Costing sheet ${updated.costingNumber} (${item.customerPartNumber}) was approved.`,
          entityType: 'costing_sheet',
          entityId: updated.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getCostingSheetById(costingSheetId);
  }

  async rejectCostingSheet(
    costingSheetId: string,
    input: ReasonRequiredCostingInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    const notifications: PendingNotification[] = [];

    await this.runTx(async (tx) => {
      const { rfq, item, sheet } = await this.lockSheetChain(costingSheetId, tx);

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(`Cannot reject costing when parent RFQ is ${rfq.status}`);
      }
      if (sheet.status !== 'SUBMITTED_FOR_APPROVAL') {
        throw ApiError.conflict(
          `Only SUBMITTED_FOR_APPROVAL costing sheets can be rejected (current status: ${sheet.status})`,
        );
      }

      const reason = input.reason.trim();
      const updated = await this.costingRepo.updateSheet(
        sheet.id,
        {
          status: 'REJECTED',
          rejectedBy: actor.userId,
          rejectedAt: new Date(),
          rejectionReason: reason,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_REJECTED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: updated.id,
          previousValues: { status: sheet.status },
          updatedValues: { status: 'REJECTED', rejectionReason: reason },
          metadata: { costingNumber: updated.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const notifyUser = updated.submittedBy ?? updated.assignedToUserId ?? updated.createdBy;
      if (notifyUser && notifyUser !== actor.userId) {
        notifications.push({
          kind: 'user',
          recipientUserId: notifyUser,
          category: 'SYSTEM',
          title: 'Costing Sheet Rejected',
          message: `Costing sheet ${updated.costingNumber} (${item.customerPartNumber}) was rejected: ${reason}`,
          entityType: 'costing_sheet',
          entityId: updated.id,
        });
      }
    });

    await this.dispatchPostCommitNotifications(notifications);
    return this.getCostingSheetById(costingSheetId);
  }

  async cancelCostingSheet(
    costingSheetId: string,
    input: ReasonRequiredCostingInput,
    actor: ActorContext,
  ): Promise<CostingSheetDetailRecord> {
    await this.runTx(async (tx) => {
      const { rfq, sheet } = await this.lockSheetChain(costingSheetId, tx);

      if (BLOCKED_RFQ_FOR_COSTING_MUTATIONS.has(rfq.status)) {
        throw ApiError.conflict(`Cannot cancel costing when parent RFQ is ${rfq.status}`);
      }
      if (sheet.status !== 'DRAFT' && sheet.status !== 'SUBMITTED_FOR_APPROVAL') {
        throw ApiError.conflict(
          `Only DRAFT or SUBMITTED_FOR_APPROVAL costing sheets can be cancelled (current status: ${sheet.status})`,
        );
      }

      const reason = input.reason.trim();
      const updated = await this.costingRepo.updateSheet(
        sheet.id,
        {
          status: 'CANCELLED',
          cancelledBy: actor.userId,
          cancelledAt: new Date(),
          cancellationReason: reason,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_SHEET_CANCELLED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: updated.id,
          previousValues: { status: sheet.status },
          updatedValues: { status: 'CANCELLED', cancellationReason: reason },
          metadata: { costingNumber: updated.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return this.getCostingSheetById(costingSheetId);
  }

  async acknowledgeEngineeringInvalidation(
    costingSheetId: string,
    invalidationId: string,
    actor: ActorContext,
  ): Promise<CostingEngineeringInvalidationRecord> {
    return this.runTx(async (tx) => {
      const { sheet } = await this.lockSheetChain(costingSheetId, tx);
      const invalidation = await this.costingRepo.findInvalidationForUpdate(
        sheet.id,
        invalidationId,
        tx,
      );
      if (!invalidation) {
        throw ApiError.notFound('Engineering invalidation record not found');
      }
      if (invalidation.acknowledgedAt) {
        throw ApiError.conflict('Engineering invalidation is already acknowledged');
      }

      const updated = await this.costingRepo.acknowledgeInvalidation(
        invalidation.id,
        actor.userId,
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'COSTING_INVALIDATION_ACKNOWLEDGED',
          module: 'costing',
          entityType: 'costing_sheet',
          entityId: sheet.id,
          previousValues: { acknowledgedAt: null },
          updatedValues: {
            invalidationId: updated.id,
            acknowledgedAt: updated.acknowledgedAt,
          },
          metadata: { costingNumber: sheet.costingNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }
}

export const costingService = new CostingService();
