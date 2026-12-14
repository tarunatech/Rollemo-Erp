import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import {
  enquiryRepository,
  type EnquiryRepositoryContract,
  type EnquiryStatus,
} from '../enquiries/enquiry.repository.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  rfqRepository,
  type CreateRfqItemRepoInput,
  type RfqActivityListFilters,
  type RfqActivityRecord,
  type RfqAssigneeSummary,
  type RfqCustomerSummary,
  type RfqDetailRecord,
  type RfqItemRecord,
  type RfqListFilters,
  type RfqListItemRecord,
  type RfqPaginationMeta,
  type RfqRecord,
  type RfqRepositoryContract,
  type RfqStatus,
} from './rfq.repository.js';
import type {
  AssignRfqInput,
  CancelRfqItemInput,
  ConvertEnquiryToRfqInput,
  CreateRfqInput,
  CreateRfqItemInput,
  UpdateRfqInput,
  UpdateRfqItemInput,
  UpdateRfqStatusInput,
} from './rfq.validation.js';

export const RFQ_DOCUMENT_TYPE = 'RFQ';

export const RFQ_TERMINAL_STATUSES = [
  'CLOSED',
  'CANCELLED',
] as const satisfies readonly RfqStatus[];

export const RFQ_DOWNSTREAM_RESERVED_STATUSES = [
  'COSTING_READY',
  'QUOTED',
] as const satisfies readonly RfqStatus[];

export const ENQUIRY_CONVERTIBLE_STATUSES = [
  'NEW',
  'IN_REVIEW',
  'RFQ_CREATED',
] as const satisfies readonly EnquiryStatus[];

const TERMINAL_STATUS_SET = new Set<RfqStatus>(RFQ_TERMINAL_STATUSES);
const DOWNSTREAM_RESERVED_STATUS_SET = new Set<RfqStatus>(RFQ_DOWNSTREAM_RESERVED_STATUSES);
const ENQUIRY_CONVERTIBLE_STATUS_SET = new Set<EnquiryStatus>(ENQUIRY_CONVERTIBLE_STATUSES);
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

/**
 * Allowed manual lifecycle transitions through PATCH /api/v1/rfqs/:rfqId/status.
 * COSTING_READY and QUOTED are reserved for future downstream DFM/Costing/Quotation phases.
 */
export const RFQ_STATUS_TRANSITIONS: Record<RfqStatus, readonly RfqStatus[]> = {
  DRAFT: ['RECEIVED', 'CANCELLED'],
  RECEIVED: ['UNDER_REVIEW', 'CANCELLED'],
  UNDER_REVIEW: ['FEASIBILITY_PENDING', 'CLOSED', 'CANCELLED'],
  FEASIBILITY_PENDING: ['CLOSED', 'CANCELLED'],
  COSTING_READY: [],
  QUOTED: [],
  CLOSED: [],
  CANCELLED: [],
};

export function isTerminalRfqStatus(status: RfqStatus): boolean {
  return TERMINAL_STATUS_SET.has(status);
}

export function isDownstreamReservedRfqStatus(status: RfqStatus): boolean {
  return DOWNSTREAM_RESERVED_STATUS_SET.has(status);
}

export function isProtectedRfqStatus(status: RfqStatus): boolean {
  return isTerminalRfqStatus(status) || isDownstreamReservedRfqStatus(status);
}

export function validateRfqStatusTransition(
  fromStatus: RfqStatus,
  toStatus: RfqStatus,
  activeItemCount: number,
): void {
  if (isTerminalRfqStatus(fromStatus)) {
    throw ApiError.conflict(
      `RFQ is already in terminal status ${fromStatus} and cannot transition`,
    );
  }
  if (isDownstreamReservedRfqStatus(fromStatus)) {
    throw ApiError.conflict(
      `RFQ in downstream-reserved status ${fromStatus} cannot transition via RFQ endpoints`,
    );
  }
  if (fromStatus === toStatus) {
    throw ApiError.conflict(`RFQ is already in status ${toStatus}`);
  }
  if (isDownstreamReservedRfqStatus(toStatus)) {
    throw ApiError.conflict(
      `Status ${toStatus} is reserved for future downstream engineering/costing workflows`,
    );
  }
  if (!RFQ_STATUS_TRANSITIONS[fromStatus].includes(toStatus)) {
    throw ApiError.conflict(
      `RFQ status transition from ${fromStatus} to ${toStatus} is not permitted`,
    );
  }
  if (toStatus === 'FEASIBILITY_PENDING' && activeItemCount < 1) {
    throw ApiError.conflict(
      'RFQ must contain at least one active item before moving to FEASIBILITY_PENDING',
    );
  }
}

function validateRfqDates(rfqDate: Date, submissionDeadline: Date | null): void {
  if (submissionDeadline && submissionDeadline < rfqDate) {
    throw ApiError.badRequest('Submission deadline must be on or after the RFQ date');
  }
}

function normalizeIsoCurrency(rawCurrency: string): string {
  const normalized = rawCurrency.trim().toUpperCase();
  if (!CURRENCY_CODE_PATTERN.test(normalized)) {
    throw ApiError.badRequest('Currency must be a 3-letter ISO currency code');
  }
  return normalized;
}

function buildInitialRfqItems(
  items: readonly CreateRfqItemInput[] | undefined,
): CreateRfqItemRepoInput[] {
  if (!items || items.length === 0) {
    return [];
  }
  return items.map((item, index) => ({
    lineNumber: index + 1,
    customerPartNumber: item.customerPartNumber.trim(),
    partName: item.partName.trim(),
    description: item.description ?? null,
    materialSpec: item.materialSpec ?? null,
    quantity: item.quantity,
    uom: item.uom.trim(),
    targetPrice: item.targetPrice ?? null,
    toolingType: item.toolingType ?? null,
    technicalNotes: item.technicalNotes ?? null,
    status: 'PENDING_REVIEW',
  }));
}

function summarizeChangedFields(
  entries: ReadonlyArray<[string, unknown, unknown]>,
  noChangeMessage: string,
): string {
  const changed: string[] = [];
  for (const [field, prevVal, nextVal] of entries) {
    if (nextVal === undefined) {
      continue;
    }
    const prevCmp = prevVal instanceof Date ? prevVal.getTime() : prevVal;
    const nextCmp = nextVal instanceof Date ? nextVal.getTime() : nextVal;
    if (prevCmp !== nextCmp) {
      changed.push(field);
    }
  }
  return changed.length > 0 ? `Updated fields: ${changed.join(', ')}` : noChangeMessage;
}

export interface RfqServiceDeps {
  rfqRepo?: RfqRepositoryContract;
  enquiryRepo?: Pick<EnquiryRepositoryContract, 'update' | 'createActivity'>;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export class RfqService {
  private readonly rfqRepo: RfqRepositoryContract;
  private readonly enquiryRepo: Pick<EnquiryRepositoryContract, 'update' | 'createActivity'>;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;

  constructor(deps: RfqServiceDeps = {}) {
    this.rfqRepo = deps.rfqRepo ?? rfqRepository;
    this.enquiryRepo = deps.enquiryRepo ?? enquiryRepository;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.runTx = deps.runTx ?? withTransaction;
  }

  /**
   * Canonical transaction lock order across RFQ & Enquiry conversion operations:
   * 1. enquiries (FOR UPDATE, during Enquiry-to-RFQ conversion)
   * 2. rfqs (FOR UPDATE on single-RFQ mutations; FOR SHARE when inspecting linked RFQs on conversion)
   * 3. customers (FOR SHARE)
   * 4. customer_contacts (FOR SHARE — always after customers, matching customer.service.ts)
   * 5. users (FOR SHARE)
   * 6. rfq_items (FOR UPDATE, after parent rfqs FOR UPDATE)
   * 7. document_sequences (FOR UPDATE — always last via allocateNextNumber)
   */
  private assertEditableRfq(rfq: RfqRecord, actionVerb: string): void {
    if (isTerminalRfqStatus(rfq.status)) {
      throw ApiError.conflict(`RFQ in terminal status ${rfq.status} cannot ${actionVerb}`);
    }
    if (isDownstreamReservedRfqStatus(rfq.status)) {
      throw ApiError.conflict(
        `RFQ in downstream-reserved status ${rfq.status} cannot ${actionVerb}`,
      );
    }
  }

  private async validateCustomerAndContact(
    customerId: string,
    contactId: string | null | undefined,
    tx: DbExecutor,
  ): Promise<RfqCustomerSummary> {
    const customer = await this.rfqRepo.findCustomerForShare(customerId, tx);
    if (!customer) {
      throw ApiError.notFound('Customer not found');
    }
    if (!customer.isActive) {
      throw ApiError.badRequest('Inactive customers cannot be linked to RFQs');
    }

    if (contactId) {
      const contact = await this.rfqRepo.findCustomerContactForShare(customerId, contactId, tx);
      if (!contact) {
        throw ApiError.badRequest(
          'Selected contact does not exist or does not belong to the customer',
        );
      }
      if (!contact.isActive) {
        throw ApiError.badRequest('Inactive customer contacts cannot be linked to RFQs');
      }
    }

    return customer;
  }

  private async validateActiveAssignee(
    userId: string,
    tx: DbExecutor,
  ): Promise<RfqAssigneeSummary> {
    const user = await this.rfqRepo.findUserByIdForShare(userId, tx);
    if (!user) {
      throw ApiError.notFound('Assignee user not found');
    }
    if (user.status !== 'ACTIVE') {
      throw ApiError.conflict(`Cannot assign RFQ to user with status ${user.status}`);
    }
    return user;
  }

  private async requireDetail(rfqId: string, tx?: DbExecutor): Promise<RfqDetailRecord> {
    const detail = await this.rfqRepo.findById(rfqId, tx);
    if (!detail) {
      throw ApiError.notFound('RFQ not found');
    }
    return detail;
  }

  async listRfqs(
    filters: RfqListFilters,
  ): Promise<{ items: RfqListItemRecord[]; meta: RfqPaginationMeta }> {
    return this.rfqRepo.list(filters);
  }

  async getRfqById(rfqId: string): Promise<RfqDetailRecord> {
    return this.requireDetail(rfqId);
  }

  async createRfq(input: CreateRfqInput, actor: ActorContext): Promise<RfqDetailRecord> {
    if (input.enquiryId) {
      const { customerId, enquiryId, ...conversionPayload } = input;
      return this.convertEnquiryToRfq(enquiryId, conversionPayload, actor, {
        expectedCustomerId: customerId,
      });
    }

    return this.createStandaloneRfq(input, actor);
  }

  private async createStandaloneRfq(
    input: CreateRfqInput,
    actor: ActorContext,
  ): Promise<RfqDetailRecord> {
    return this.runTx(async (tx) => {
      const customer = await this.validateCustomerAndContact(
        input.customerId,
        input.contactId ?? null,
        tx,
      );

      let assignee: RfqAssigneeSummary | null = null;
      if (input.assignedToUserId) {
        assignee = await this.validateActiveAssignee(input.assignedToUserId, tx);
      }

      const rfqDate = input.rfqDate ?? new Date();
      const submissionDeadline = input.submissionDeadline ?? null;
      validateRfqDates(rfqDate, submissionDeadline);

      const currency = normalizeIsoCurrency(input.currency ?? customer.currency);
      const initialItems = buildInitialRfqItems(input.items);

      const allocated = await this.sequenceService.allocateNextNumber(RFQ_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const created = await this.rfqRepo.create(
        {
          rfqNumber: allocated.documentNumber,
          customerRfqRef: input.customerRfqRef ?? null,
          customerId: customer.id,
          enquiryId: null,
          contactId: input.contactId ?? null,
          rfqDate,
          submissionDeadline,
          status: 'DRAFT',
          assignedToUserId: input.assignedToUserId ?? null,
          commercialTerms: input.commercialTerms ?? null,
          deliveryExpectations: input.deliveryExpectations ?? null,
          currency,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      if (initialItems.length > 0) {
        await this.rfqRepo.createItems(created.id, initialItems, tx);
      }

      const detailNotes: string[] = [];
      if (assignee) {
        detailNotes.push(`Assigned to ${assignee.email}`);
      }
      if (initialItems.length > 0) {
        detailNotes.push(`Initial items: ${initialItems.length}`);
      }

      await this.rfqRepo.createActivity(
        {
          rfqId: created.id,
          activityType: 'STATUS_CHANGE',
          summary: `RFQ ${created.rfqNumber} created with status DRAFT`,
          details: detailNotes.length > 0 ? detailNotes.join('; ') : null,
          occurredAt: created.createdAt,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_CREATED',
          module: 'rfqs',
          entityType: 'rfq',
          entityId: created.id,
          updatedValues: {
            rfqNumber: created.rfqNumber,
            customerId: created.customerId,
            enquiryId: null,
            contactId: created.contactId,
            customerRfqRef: created.customerRfqRef,
            rfqDate: created.rfqDate,
            submissionDeadline: created.submissionDeadline,
            status: created.status,
            assignedToUserId: created.assignedToUserId,
            currency: created.currency,
            itemCount: initialItems.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return this.requireDetail(created.id, tx);
    });
  }

  async convertEnquiryToRfq(
    enquiryId: string,
    input: ConvertEnquiryToRfqInput,
    actor: ActorContext,
    options: { expectedCustomerId?: string } = {},
  ): Promise<RfqDetailRecord> {
    return this.runTx(async (tx) => {
      const enquiry = await this.rfqRepo.findEnquiryForUpdate(enquiryId, tx);
      if (!enquiry) {
        throw ApiError.notFound('Enquiry not found');
      }

      if (options.expectedCustomerId && enquiry.customerId !== options.expectedCustomerId) {
        throw ApiError.badRequest('Selected enquiry does not belong to the selected customer');
      }

      if (!ENQUIRY_CONVERTIBLE_STATUS_SET.has(enquiry.status)) {
        throw ApiError.conflict(
          `Enquiry in status ${enquiry.status} cannot be converted to an RFQ`,
        );
      }

      const linkedRfqs = await this.rfqRepo.findLinkedByEnquiryForShare(enquiry.id, tx);
      const activeLinked = linkedRfqs.filter((rfq) => rfq.status !== 'CANCELLED');
      if (activeLinked.length > 0) {
        throw ApiError.conflict('An active RFQ already exists for this enquiry');
      }

      const resolvedContactId =
        input.contactId !== undefined ? input.contactId : enquiry.contactId;

      const customer = await this.validateCustomerAndContact(
        enquiry.customerId,
        resolvedContactId,
        tx,
      );

      const resolvedAssigneeId =
        input.assignedToUserId !== undefined
          ? input.assignedToUserId
          : enquiry.assignedToUserId;
      let assignee: RfqAssigneeSummary | null = null;
      if (resolvedAssigneeId) {
        assignee = await this.validateActiveAssignee(resolvedAssigneeId, tx);
      }

      const rfqDate = input.rfqDate ?? new Date();
      const submissionDeadline = input.submissionDeadline ?? null;
      validateRfqDates(rfqDate, submissionDeadline);

      const currency = normalizeIsoCurrency(input.currency ?? customer.currency);
      const initialItems = buildInitialRfqItems(input.items);

      const allocated = await this.sequenceService.allocateNextNumber(RFQ_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const created = await this.rfqRepo.create(
        {
          rfqNumber: allocated.documentNumber,
          customerRfqRef: input.customerRfqRef ?? null,
          customerId: enquiry.customerId,
          enquiryId: enquiry.id,
          contactId: resolvedContactId ?? null,
          rfqDate,
          submissionDeadline,
          status: 'RECEIVED',
          assignedToUserId: resolvedAssigneeId ?? null,
          commercialTerms: input.commercialTerms ?? null,
          deliveryExpectations: input.deliveryExpectations ?? null,
          currency,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      if (initialItems.length > 0) {
        await this.rfqRepo.createItems(created.id, initialItems, tx);
      }

      const updatedEnquiry = await this.enquiryRepo.update(
        enquiry.id,
        {
          status: 'RFQ_CREATED',
          updatedBy: actor.userId,
        },
        tx,
      );

      const isReconversion = linkedRfqs.length > 0 || enquiry.status === 'RFQ_CREATED';
      const detailNotes: string[] = [`Originating enquiry ${enquiry.enquiryNumber}`];
      if (assignee) {
        detailNotes.push(`Assigned to ${assignee.email}`);
      }
      if (initialItems.length > 0) {
        detailNotes.push(`Initial items: ${initialItems.length}`);
      }

      await this.enquiryRepo.createActivity(
        {
          enquiryId: enquiry.id,
          activityType: 'STATUS_CHANGE',
          summary: isReconversion
            ? `Enquiry ${enquiry.enquiryNumber} re-converted to RFQ ${created.rfqNumber}`
            : `Enquiry ${enquiry.enquiryNumber} converted to RFQ ${created.rfqNumber}`,
          details: `Created RFQ ${created.rfqNumber} in status RECEIVED`,
          occurredAt: created.createdAt,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.rfqRepo.createActivity(
        {
          rfqId: created.id,
          activityType: 'STATUS_CHANGE',
          summary: `RFQ ${created.rfqNumber} created from Enquiry ${enquiry.enquiryNumber} with status RECEIVED`,
          details: detailNotes.join('; '),
          occurredAt: created.createdAt,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_CREATED',
          module: 'rfqs',
          entityType: 'rfq',
          entityId: created.id,
          updatedValues: {
            rfqNumber: created.rfqNumber,
            customerId: created.customerId,
            enquiryId: created.enquiryId,
            contactId: created.contactId,
            customerRfqRef: created.customerRfqRef,
            rfqDate: created.rfqDate,
            submissionDeadline: created.submissionDeadline,
            status: created.status,
            assignedToUserId: created.assignedToUserId,
            currency: created.currency,
            itemCount: initialItems.length,
          },
          metadata: {
            conversionFromEnquiryId: enquiry.id,
            enquiryNumber: enquiry.enquiryNumber,
            previousEnquiryStatus: enquiry.status,
            reconversion: isReconversion,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_CONVERTED_TO_RFQ',
          module: 'enquiries',
          entityType: 'enquiry',
          entityId: enquiry.id,
          previousValues: {
            status: enquiry.status,
          },
          updatedValues: {
            status: updatedEnquiry.status,
            rfqId: created.id,
            rfqNumber: created.rfqNumber,
          },
          metadata: {
            reconversion: isReconversion,
            replacedCancelledRfqCount: linkedRfqs.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return this.requireDetail(created.id, tx);
    });
  }

  async updateRfq(
    rfqId: string,
    input: UpdateRfqInput,
    actor: ActorContext,
  ): Promise<RfqDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!previous) {
        throw ApiError.notFound('RFQ not found');
      }

      this.assertEditableRfq(previous, 'be updated');

      const nextRfqDate = input.rfqDate ?? previous.rfqDate;
      const nextDeadline =
        input.submissionDeadline !== undefined
          ? input.submissionDeadline
          : previous.submissionDeadline;
      validateRfqDates(nextRfqDate, nextDeadline);

      if (input.contactId !== undefined && input.contactId !== null) {
        await this.validateCustomerAndContact(previous.customerId, input.contactId, tx);
      }

      const normalizedCurrency =
        input.currency !== undefined ? normalizeIsoCurrency(input.currency) : undefined;

      const updated = await this.rfqRepo.update(
        rfqId,
        {
          contactId: input.contactId,
          customerRfqRef: input.customerRfqRef,
          rfqDate: input.rfqDate,
          submissionDeadline: input.submissionDeadline,
          commercialTerms: input.commercialTerms,
          deliveryExpectations: input.deliveryExpectations,
          currency: normalizedCurrency,
          updatedBy: actor.userId,
        },
        tx,
      );

      const changeSummary = summarizeChangedFields(
        [
          ['contactId', previous.contactId, input.contactId],
          ['customerRfqRef', previous.customerRfqRef, input.customerRfqRef],
          ['rfqDate', previous.rfqDate, input.rfqDate],
          ['submissionDeadline', previous.submissionDeadline, input.submissionDeadline],
          ['commercialTerms', previous.commercialTerms, input.commercialTerms],
          ['deliveryExpectations', previous.deliveryExpectations, input.deliveryExpectations],
          ['currency', previous.currency, normalizedCurrency],
        ],
        'No effective field changes',
      );

      await this.rfqRepo.createActivity(
        {
          rfqId: updated.id,
          activityType: 'NOTE',
          summary: 'RFQ details updated',
          details: changeSummary,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_UPDATED',
          module: 'rfqs',
          entityType: 'rfq',
          entityId: updated.id,
          previousValues: {
            contactId: previous.contactId,
            customerRfqRef: previous.customerRfqRef,
            rfqDate: previous.rfqDate,
            submissionDeadline: previous.submissionDeadline,
            commercialTerms: previous.commercialTerms,
            deliveryExpectations: previous.deliveryExpectations,
            currency: previous.currency,
          },
          updatedValues: {
            contactId: updated.contactId,
            customerRfqRef: updated.customerRfqRef,
            rfqDate: updated.rfqDate,
            submissionDeadline: updated.submissionDeadline,
            commercialTerms: updated.commercialTerms,
            deliveryExpectations: updated.deliveryExpectations,
            currency: updated.currency,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return this.requireDetail(rfqId, tx);
    });
  }

  async assignRfq(
    rfqId: string,
    input: AssignRfqInput,
    actor: ActorContext,
  ): Promise<RfqDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!previous) {
        throw ApiError.notFound('RFQ not found');
      }

      this.assertEditableRfq(previous, 'be reassigned');

      if (previous.assignedToUserId === input.assignedToUserId) {
        return this.requireDetail(rfqId, tx);
      }

      let assignee: RfqAssigneeSummary | null = null;
      if (input.assignedToUserId !== null) {
        assignee = await this.validateActiveAssignee(input.assignedToUserId, tx);
      }

      const updated = await this.rfqRepo.updateAssignee(
        rfqId,
        input.assignedToUserId,
        actor.userId,
        tx,
      );

      await this.rfqRepo.createActivity(
        {
          rfqId: updated.id,
          activityType: 'NOTE',
          summary: assignee ? `RFQ assigned to ${assignee.email}` : 'RFQ unassigned',
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_ASSIGNED',
          module: 'rfqs',
          entityType: 'rfq',
          entityId: updated.id,
          previousValues: {
            assignedToUserId: previous.assignedToUserId,
          },
          updatedValues: {
            assignedToUserId: updated.assignedToUserId,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return this.requireDetail(rfqId, tx);
    });
  }

  async transitionRfqStatus(
    rfqId: string,
    input: UpdateRfqStatusInput,
    actor: ActorContext,
  ): Promise<RfqDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!previous) {
        throw ApiError.notFound('RFQ not found');
      }

      let activeItemCount = 0;
      if (input.status === 'FEASIBILITY_PENDING') {
        const items = await this.rfqRepo.listItems(rfqId, tx);
        activeItemCount = items.filter((item) => item.status !== 'CANCELLED').length;
      }

      validateRfqStatusTransition(previous.status, input.status, activeItemCount);

      const updated = await this.rfqRepo.updateStatus(rfqId, input.status, actor.userId, tx);

      await this.rfqRepo.createActivity(
        {
          rfqId: updated.id,
          activityType: 'STATUS_CHANGE',
          summary: `RFQ status changed from ${previous.status} to ${updated.status}`,
          details: input.reason ?? null,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_STATUS_CHANGED',
          module: 'rfqs',
          entityType: 'rfq',
          entityId: updated.id,
          previousValues: {
            status: previous.status,
          },
          updatedValues: {
            status: updated.status,
          },
          metadata: input.reason ? { reason: input.reason } : undefined,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return this.requireDetail(rfqId, tx);
    });
  }

  async listRfqItems(rfqId: string): Promise<RfqItemRecord[]> {
    await this.requireDetail(rfqId);
    return this.rfqRepo.listItems(rfqId);
  }

  async createRfqItem(
    rfqId: string,
    input: CreateRfqItemInput,
    actor: ActorContext,
  ): Promise<RfqItemRecord> {
    return this.runTx(async (tx) => {
      const parent = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!parent) {
        throw ApiError.notFound('RFQ not found');
      }

      this.assertEditableRfq(parent, 'accept new items');

      const nextLineNumber = await this.rfqRepo.findNextLineNumber(rfqId, tx);
      const [created] = await this.rfqRepo.createItems(
        rfqId,
        [
          {
            lineNumber: nextLineNumber,
            customerPartNumber: input.customerPartNumber.trim(),
            partName: input.partName.trim(),
            description: input.description ?? null,
            materialSpec: input.materialSpec ?? null,
            quantity: input.quantity,
            uom: input.uom.trim(),
            targetPrice: input.targetPrice ?? null,
            toolingType: input.toolingType ?? null,
            technicalNotes: input.technicalNotes ?? null,
            status: 'PENDING_REVIEW',
          },
        ],
        tx,
      );

      await this.rfqRepo.createActivity(
        {
          rfqId,
          activityType: 'NOTE',
          summary: `Added RFQ item line ${created.lineNumber}: ${created.customerPartNumber}`,
          details: `${created.partName} (${created.quantity} ${created.uom})`,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_ITEM_CREATED',
          module: 'rfqs',
          entityType: 'rfq_item',
          entityId: created.id,
          updatedValues: {
            rfqId: created.rfqId,
            lineNumber: created.lineNumber,
            customerPartNumber: created.customerPartNumber,
            partName: created.partName,
            quantity: created.quantity,
            uom: created.uom,
            targetPrice: created.targetPrice,
            status: created.status,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return created;
    });
  }

  async updateRfqItem(
    rfqId: string,
    itemId: string,
    input: UpdateRfqItemInput,
    actor: ActorContext,
  ): Promise<RfqItemRecord> {
    return this.runTx(async (tx) => {
      const parent = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!parent) {
        throw ApiError.notFound('RFQ not found');
      }

      this.assertEditableRfq(parent, 'have items updated');

      const previousItem = await this.rfqRepo.findItemByIdForUpdate(rfqId, itemId, tx);
      if (!previousItem) {
        throw ApiError.notFound('RFQ item not found');
      }

      if (previousItem.status === 'CANCELLED') {
        throw ApiError.conflict('Cancelled RFQ items cannot be updated');
      }
      if (previousItem.status !== 'PENDING_REVIEW') {
        throw ApiError.conflict(
          `RFQ item in status ${previousItem.status} cannot be updated via RFQ item endpoints`,
        );
      }

      const normalizedCustomerPartNumber =
        input.customerPartNumber !== undefined ? input.customerPartNumber.trim() : undefined;
      const normalizedPartName = input.partName !== undefined ? input.partName.trim() : undefined;
      const normalizedUom = input.uom !== undefined ? input.uom.trim() : undefined;

      const updated = await this.rfqRepo.updateItem(
        rfqId,
        itemId,
        {
          customerPartNumber: normalizedCustomerPartNumber,
          partName: normalizedPartName,
          description: input.description,
          materialSpec: input.materialSpec,
          quantity: input.quantity,
          uom: normalizedUom,
          targetPrice: input.targetPrice,
          toolingType: input.toolingType,
          technicalNotes: input.technicalNotes,
        },
        tx,
      );

      const changeSummary = summarizeChangedFields(
        [
          ['customerPartNumber', previousItem.customerPartNumber, normalizedCustomerPartNumber],
          ['partName', previousItem.partName, normalizedPartName],
          ['description', previousItem.description, input.description],
          ['materialSpec', previousItem.materialSpec, input.materialSpec],
          ['quantity', previousItem.quantity, input.quantity],
          ['uom', previousItem.uom, normalizedUom],
          ['targetPrice', previousItem.targetPrice, input.targetPrice],
          ['toolingType', previousItem.toolingType, input.toolingType],
          ['technicalNotes', previousItem.technicalNotes, input.technicalNotes],
        ],
        'No effective field changes',
      );

      await this.rfqRepo.createActivity(
        {
          rfqId,
          activityType: 'NOTE',
          summary: `Updated RFQ item line ${updated.lineNumber}: ${updated.customerPartNumber}`,
          details: changeSummary,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_ITEM_UPDATED',
          module: 'rfqs',
          entityType: 'rfq_item',
          entityId: updated.id,
          previousValues: {
            customerPartNumber: previousItem.customerPartNumber,
            partName: previousItem.partName,
            description: previousItem.description,
            materialSpec: previousItem.materialSpec,
            quantity: previousItem.quantity,
            uom: previousItem.uom,
            targetPrice: previousItem.targetPrice,
            toolingType: previousItem.toolingType,
            technicalNotes: previousItem.technicalNotes,
          },
          updatedValues: {
            customerPartNumber: updated.customerPartNumber,
            partName: updated.partName,
            description: updated.description,
            materialSpec: updated.materialSpec,
            quantity: updated.quantity,
            uom: updated.uom,
            targetPrice: updated.targetPrice,
            toolingType: updated.toolingType,
            technicalNotes: updated.technicalNotes,
          },
          metadata: {
            rfqId,
            lineNumber: updated.lineNumber,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async cancelRfqItem(
    rfqId: string,
    itemId: string,
    input: CancelRfqItemInput,
    actor: ActorContext,
  ): Promise<RfqItemRecord> {
    return this.runTx(async (tx) => {
      const parent = await this.rfqRepo.findByIdForUpdate(rfqId, tx);
      if (!parent) {
        throw ApiError.notFound('RFQ not found');
      }

      this.assertEditableRfq(parent, 'have items cancelled');

      const previousItem = await this.rfqRepo.findItemByIdForUpdate(rfqId, itemId, tx);
      if (!previousItem) {
        throw ApiError.notFound('RFQ item not found');
      }

      if (previousItem.status === 'CANCELLED') {
        throw ApiError.conflict('RFQ item is already cancelled');
      }
      if (previousItem.status !== 'PENDING_REVIEW') {
        throw ApiError.conflict(
          `RFQ item in status ${previousItem.status} cannot be cancelled via RFQ item endpoints`,
        );
      }

      const blockingReview = await this.rfqRepo.findBlockingDfmReviewForItem?.(itemId, tx);
      if (blockingReview) {
        throw ApiError.conflict(
          `Cannot cancel RFQ item while DFM review ${blockingReview.dfmNumber} is in status ${blockingReview.status}; cancel the DFM review first`,
        );
      }

      if (parent.status === 'FEASIBILITY_PENDING') {
        const siblingItems = await this.rfqRepo.listItems(rfqId, tx);
        const remainingActiveCount = siblingItems.filter(
          (item) => item.id !== itemId && item.status !== 'CANCELLED',
        ).length;
        if (remainingActiveCount === 0) {
          throw ApiError.conflict(
            'Cannot cancel the last active item on an RFQ in FEASIBILITY_PENDING status',
          );
        }
      }

      const reason = input.reason.trim();
      const updated = await this.rfqRepo.updateItemStatus(rfqId, itemId, 'CANCELLED', tx);

      await this.rfqRepo.createActivity(
        {
          rfqId,
          activityType: 'STATUS_CHANGE',
          summary: `Cancelled RFQ item line ${updated.lineNumber}: ${updated.customerPartNumber}`,
          details: reason,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'RFQ_ITEM_CANCELLED',
          module: 'rfqs',
          entityType: 'rfq_item',
          entityId: updated.id,
          previousValues: {
            status: previousItem.status,
          },
          updatedValues: {
            status: updated.status,
          },
          metadata: {
            rfqId,
            lineNumber: updated.lineNumber,
            reason,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async listRfqActivities(
    rfqId: string,
    filters: RfqActivityListFilters,
  ): Promise<{ items: RfqActivityRecord[]; meta: RfqPaginationMeta }> {
    await this.requireDetail(rfqId);
    return this.rfqRepo.listActivities(rfqId, filters);
  }
}

export const rfqService = new RfqService();
