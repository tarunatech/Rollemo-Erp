import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { customerRepository } from '../customers/customer.repository.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  enquiryRepository,
  type CommercialActivityRecord,
  type EnquiryActivityListFilters,
  type EnquiryDetailRecord,
  type EnquiryListFilters,
  type EnquiryRecord,
  type EnquiryRepositoryContract,
  type EnquiryStatus,
  type EnquiryTerminalStatus,
  type PaginationMeta,
} from './enquiry.repository.js';
import type {
  AssignEnquiryInput,
  CloseEnquiryInput,
  CreateEnquiryInput,
  UpdateEnquiryInput,
  UpdateEnquiryStatusInput,
} from './enquiry.validation.js';

export const ENQUIRY_DOCUMENT_TYPE = 'ENQUIRY';

export const ENQUIRY_CUSTOMER_EDITABLE_STATUSES = [
  'NEW',
  'IN_REVIEW',
] as const satisfies readonly EnquiryStatus[];

const CUSTOMER_EDITABLE_STATUS_SET = new Set<EnquiryStatus>(ENQUIRY_CUSTOMER_EDITABLE_STATUSES);

export const ENQUIRY_TERMINAL_STATUSES = [
  'WON',
  'LOST',
  'CLOSED',
  'CANCELLED',
] as const satisfies readonly EnquiryTerminalStatus[];

const TERMINAL_STATUS_SET = new Set<EnquiryStatus>(ENQUIRY_TERMINAL_STATUSES);

/**
 * Manual transitions allowed through PATCH /api/v1/enquiries/:enquiryId/status.
 * Downstream commercial/engineering statuses (RFQ_CREATED, DFM_PENDING, COSTING_PENDING, QUOTED)
 * are reserved for future phases, and terminal statuses require POST /close.
 */
export const ENQUIRY_MANUAL_TRANSITIONS: Record<EnquiryStatus, readonly EnquiryStatus[]> = {
  NEW: ['IN_REVIEW'],
  IN_REVIEW: [],
  RFQ_CREATED: [],
  DFM_PENDING: [],
  COSTING_PENDING: [],
  QUOTED: [],
  WON: [],
  LOST: [],
  CLOSED: [],
  CANCELLED: [],
};

/**
 * Terminal transitions allowed through POST /api/v1/enquiries/:enquiryId/close.
 * Enforces that an enquiry cannot jump directly from NEW to WON without review/quoting.
 */
export const ENQUIRY_CLOSE_TRANSITIONS: Record<EnquiryStatus, readonly EnquiryTerminalStatus[]> = {
  NEW: ['LOST', 'CLOSED', 'CANCELLED'],
  IN_REVIEW: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  RFQ_CREATED: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  DFM_PENDING: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  COSTING_PENDING: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  QUOTED: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  WON: [],
  LOST: [],
  CLOSED: [],
  CANCELLED: [],
};

export function isTerminalEnquiryStatus(status: EnquiryStatus): status is EnquiryTerminalStatus {
  return TERMINAL_STATUS_SET.has(status);
}

export function validateManualStatusTransition(
  fromStatus: EnquiryStatus,
  toStatus: EnquiryStatus,
): void {
  if (isTerminalEnquiryStatus(fromStatus)) {
    throw ApiError.conflict(
      `Enquiry is already in terminal status ${fromStatus} and cannot transition`,
    );
  }
  if (isTerminalEnquiryStatus(toStatus)) {
    throw ApiError.badRequest(
      `Terminal status ${toStatus} must be performed via the enquiry close endpoint`,
    );
  }
  if (fromStatus === toStatus) {
    throw ApiError.conflict(`Enquiry is already in status ${toStatus}`);
  }
  if (toStatus === 'RFQ_CREATED') {
    throw ApiError.conflict('Status RFQ_CREATED is reserved for Phase 2D.3 RFQ conversion');
  }
  if (!ENQUIRY_MANUAL_TRANSITIONS[fromStatus].includes(toStatus)) {
    throw ApiError.conflict(
      `Enquiry status transition from ${fromStatus} to ${toStatus} is not permitted`,
    );
  }
}

export function validateCloseTransition(
  fromStatus: EnquiryStatus,
  toStatus: EnquiryTerminalStatus,
  closureReason?: string | null,
): string | null {
  if (isTerminalEnquiryStatus(fromStatus)) {
    throw ApiError.conflict(`Enquiry is already closed with status ${fromStatus}`);
  }
  if (!ENQUIRY_CLOSE_TRANSITIONS[fromStatus].includes(toStatus)) {
    throw ApiError.conflict(
      `Enquiry cannot be closed directly from ${fromStatus} to ${toStatus}`,
    );
  }

  const trimmedReason = closureReason?.trim() ? closureReason.trim() : null;
  if ((toStatus === 'LOST' || toStatus === 'CANCELLED') && !trimmedReason) {
    throw ApiError.badRequest(
      `Closure reason is required when closing an enquiry as ${toStatus}`,
    );
  }

  return trimmedReason;
}

function summarizeChangedFields(
  previous: EnquiryRecord,
  input: UpdateEnquiryInput,
): string | null {
  const changed: string[] = [];
  if (input.customerId !== undefined && input.customerId !== previous.customerId) {
    changed.push('customerId');
  }
  if (input.contactId !== undefined && input.contactId !== previous.contactId) {
    changed.push('contactId');
  }
  if (input.subject !== undefined && input.subject !== previous.subject) {
    changed.push('subject');
  }
  if (input.description !== undefined && input.description !== previous.description) {
    changed.push('description');
  }
  if (input.source !== undefined && input.source !== previous.source) {
    changed.push('source');
  }
  if (input.priority !== undefined && input.priority !== previous.priority) {
    changed.push('priority');
  }
  if (
    input.receivedAt !== undefined &&
    input.receivedAt.getTime() !== previous.receivedAt.getTime()
  ) {
    changed.push('receivedAt');
  }
  if (input.targetQuoteDate !== undefined) {
    const prevTime = previous.targetQuoteDate ? previous.targetQuoteDate.getTime() : null;
    const nextTime = input.targetQuoteDate ? input.targetQuoteDate.getTime() : null;
    if (prevTime !== nextTime) {
      changed.push('targetQuoteDate');
    }
  }
  return changed.length > 0 ? `Updated fields: ${changed.join(', ')}` : 'No effective field changes';
}

export interface EnquiryServiceDeps {
  enquiryRepo?: EnquiryRepositoryContract;
  customerRepo?: Pick<typeof customerRepository, 'findById' | 'findContactByIdAndCustomer'>;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export class EnquiryService {
  private readonly enquiryRepo: EnquiryRepositoryContract;
  private readonly customCustomerRepo?: Pick<
    typeof customerRepository,
    'findById' | 'findContactByIdAndCustomer'
  >;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;

  constructor(deps: EnquiryServiceDeps = {}) {
    this.enquiryRepo = deps.enquiryRepo ?? enquiryRepository;
    this.customCustomerRepo = deps.customerRepo;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.runTx = deps.runTx ?? withTransaction;
  }

  /**
   * Canonical transaction lock order across Enquiry operations (deadlock prevention):
   * 1. enquiries (FOR UPDATE, when mutating an existing enquiry)
   * 2. rfqs (FOR SHARE, when checking linked RFQs before changing customerId)
   * 3. customers (FOR SHARE)
   * 4. customer_contacts (FOR SHARE — always after customers, matching customer.service.ts)
   * 5. users (FOR SHARE)
   * 6. document_sequences (FOR UPDATE — always last via allocateNextNumber)
   */
  private async validateCustomerAndContact(
    customerId: string,
    contactId: string | null | undefined,
    tx: DbExecutor,
  ): Promise<void> {
    const customer = this.customCustomerRepo
      ? await this.customCustomerRepo.findById(customerId, tx)
      : await this.enquiryRepo.findCustomerForShare(customerId, tx);
    if (!customer) {
      throw ApiError.notFound('Customer not found');
    }
    if (!customer.isActive) {
      throw ApiError.badRequest('Inactive customers cannot be linked to enquiries');
    }

    if (contactId) {
      const contact = this.customCustomerRepo
        ? await this.customCustomerRepo.findContactByIdAndCustomer(customerId, contactId, tx)
        : await this.enquiryRepo.findCustomerContactForShare(customerId, contactId, tx);
      if (!contact) {
        throw ApiError.badRequest(
          'Selected contact does not exist or does not belong to the customer',
        );
      }
      if (!contact.isActive) {
        throw ApiError.badRequest('Inactive customer contacts cannot be linked to enquiries');
      }
    }
  }

  private async validateActiveAssignee(
    userId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; email: string }> {
    const user = await this.enquiryRepo.findUserByIdForShare(userId, tx);
    if (!user) {
      throw ApiError.notFound('Assignee user not found');
    }
    if (user.status !== 'ACTIVE') {
      throw ApiError.conflict(`Cannot assign enquiry to user with status ${user.status}`);
    }
    return { id: user.id, email: user.email };
  }

  async listEnquiries(
    filters: EnquiryListFilters,
  ): Promise<{ items: EnquiryDetailRecord[]; meta: PaginationMeta }> {
    return this.enquiryRepo.list(filters);
  }

  async getEnquiryById(enquiryId: string): Promise<EnquiryDetailRecord> {
    const enquiry = await this.enquiryRepo.findById(enquiryId);
    if (!enquiry) {
      throw ApiError.notFound('Enquiry not found');
    }
    return enquiry;
  }

  async createEnquiry(
    input: CreateEnquiryInput,
    actor: ActorContext,
  ): Promise<EnquiryDetailRecord> {
    return this.runTx(async (tx) => {
      await this.validateCustomerAndContact(input.customerId, input.contactId ?? null, tx);

      let assignee: { id: string; email: string } | null = null;
      if (input.assignedToUserId) {
        assignee = await this.validateActiveAssignee(input.assignedToUserId, tx);
      }

      const allocated = await this.sequenceService.allocateNextNumber(ENQUIRY_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });

      const receivedAt = input.receivedAt ?? new Date();
      const created = await this.enquiryRepo.create(
        {
          enquiryNumber: allocated.documentNumber,
          customerId: input.customerId,
          contactId: input.contactId ?? null,
          subject: input.subject.trim(),
          description: input.description ?? null,
          source: input.source,
          priority: input.priority,
          status: 'NEW',
          assignedToUserId: input.assignedToUserId ?? null,
          receivedAt,
          targetQuoteDate: input.targetQuoteDate ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.enquiryRepo.createActivity(
        {
          enquiryId: created.id,
          activityType: 'STATUS_CHANGE',
          summary: `Enquiry ${created.enquiryNumber} created with status NEW`,
          details: assignee ? `Assigned to ${assignee.email}` : null,
          occurredAt: created.createdAt,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_CREATED',
          module: 'enquiries',
          entityType: 'enquiry',
          entityId: created.id,
          updatedValues: {
            enquiryNumber: created.enquiryNumber,
            customerId: created.customerId,
            contactId: created.contactId,
            subject: created.subject,
            source: created.source,
            priority: created.priority,
            status: created.status,
            assignedToUserId: created.assignedToUserId,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const detail = await this.enquiryRepo.findById(created.id, tx);
      if (!detail) {
        throw ApiError.notFound('Enquiry not found');
      }
      return detail;
    });
  }

  async updateEnquiry(
    enquiryId: string,
    input: UpdateEnquiryInput,
    actor: ActorContext,
  ): Promise<EnquiryDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.enquiryRepo.findByIdForUpdate(enquiryId, tx);
      if (!previous) {
        throw ApiError.notFound('Enquiry not found');
      }
      if (isTerminalEnquiryStatus(previous.status)) {
        throw ApiError.conflict(
          `Closed enquiry in status ${previous.status} cannot be updated`,
        );
      }

      const isCustomerChange =
        input.customerId !== undefined && input.customerId !== previous.customerId;
      const isContactChange =
        input.contactId !== undefined && input.contactId !== previous.contactId;

      if (isCustomerChange) {
        if (!CUSTOMER_EDITABLE_STATUS_SET.has(previous.status)) {
          throw ApiError.conflict(
            `Customer cannot be changed once enquiry has progressed to status ${previous.status}`,
          );
        }

        const linkedRfqs = await this.enquiryRepo.findLinkedRfqStatus(enquiryId, tx);
        if (linkedRfqs.hasActive) {
          throw ApiError.conflict(
            'Customer cannot be changed while an active RFQ is linked to this enquiry',
          );
        }
        if (linkedRfqs.hasAny) {
          throw ApiError.conflict(
            'Customer cannot be changed once RFQs have been linked to this enquiry',
          );
        }
      }

      const nextCustomerId = input.customerId ?? previous.customerId;
      const nextContactId =
        input.contactId !== undefined ? input.contactId : previous.contactId;

      if (isCustomerChange || (isContactChange && nextContactId !== null)) {
        await this.validateCustomerAndContact(nextCustomerId, nextContactId, tx);
      }

      const updated = await this.enquiryRepo.update(
        enquiryId,
        {
          customerId: input.customerId,
          contactId: input.contactId,
          subject: input.subject !== undefined ? input.subject.trim() : undefined,
          description: input.description,
          source: input.source,
          priority: input.priority,
          receivedAt: input.receivedAt,
          targetQuoteDate: input.targetQuoteDate,
          updatedBy: actor.userId,
        },
        tx,
      );

      const changeSummary = summarizeChangedFields(previous, input);

      await this.enquiryRepo.createActivity(
        {
          enquiryId: updated.id,
          activityType: 'NOTE',
          summary: 'Enquiry details updated',
          details: changeSummary,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_UPDATED',
          module: 'enquiries',
          entityType: 'enquiry',
          entityId: updated.id,
          previousValues: {
            customerId: previous.customerId,
            contactId: previous.contactId,
            subject: previous.subject,
            description: previous.description,
            source: previous.source,
            priority: previous.priority,
            receivedAt: previous.receivedAt,
            targetQuoteDate: previous.targetQuoteDate,
          },
          updatedValues: {
            customerId: updated.customerId,
            contactId: updated.contactId,
            subject: updated.subject,
            description: updated.description,
            source: updated.source,
            priority: updated.priority,
            receivedAt: updated.receivedAt,
            targetQuoteDate: updated.targetQuoteDate,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const detail = await this.enquiryRepo.findById(enquiryId, tx);
      if (!detail) {
        throw ApiError.notFound('Enquiry not found');
      }
      return detail;
    });
  }

  async assignEnquiry(
    enquiryId: string,
    input: AssignEnquiryInput,
    actor: ActorContext,
  ): Promise<EnquiryDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.enquiryRepo.findByIdForUpdate(enquiryId, tx);
      if (!previous) {
        throw ApiError.notFound('Enquiry not found');
      }
      if (isTerminalEnquiryStatus(previous.status)) {
        throw ApiError.conflict(
          `Closed enquiry in status ${previous.status} cannot be reassigned`,
        );
      }

      if (previous.assignedToUserId === input.assignedToUserId) {
        const detail = await this.enquiryRepo.findById(enquiryId, tx);
        if (!detail) {
          throw ApiError.notFound('Enquiry not found');
        }
        return detail;
      }

      let assignee: { id: string; email: string } | null = null;
      if (input.assignedToUserId !== null) {
        assignee = await this.validateActiveAssignee(input.assignedToUserId, tx);
      }

      const updated = await this.enquiryRepo.update(
        enquiryId,
        {
          assignedToUserId: input.assignedToUserId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.enquiryRepo.createActivity(
        {
          enquiryId: updated.id,
          activityType: 'NOTE',
          summary: assignee
            ? `Enquiry assigned to ${assignee.email}`
            : 'Enquiry unassigned',
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_ASSIGNED',
          module: 'enquiries',
          entityType: 'enquiry',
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

      const detail = await this.enquiryRepo.findById(enquiryId, tx);
      if (!detail) {
        throw ApiError.notFound('Enquiry not found');
      }
      return detail;
    });
  }

  async transitionEnquiryStatus(
    enquiryId: string,
    input: UpdateEnquiryStatusInput,
    actor: ActorContext,
  ): Promise<EnquiryDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.enquiryRepo.findByIdForUpdate(enquiryId, tx);
      if (!previous) {
        throw ApiError.notFound('Enquiry not found');
      }

      validateManualStatusTransition(previous.status, input.status);

      const updated = await this.enquiryRepo.update(
        enquiryId,
        {
          status: input.status,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.enquiryRepo.createActivity(
        {
          enquiryId: updated.id,
          activityType: 'STATUS_CHANGE',
          summary: `Enquiry status changed from ${previous.status} to ${updated.status}`,
          details: input.reason ?? null,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_STATUS_CHANGED',
          module: 'enquiries',
          entityType: 'enquiry',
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

      const detail = await this.enquiryRepo.findById(enquiryId, tx);
      if (!detail) {
        throw ApiError.notFound('Enquiry not found');
      }
      return detail;
    });
  }

  async closeEnquiry(
    enquiryId: string,
    input: CloseEnquiryInput,
    actor: ActorContext,
  ): Promise<EnquiryDetailRecord> {
    return this.runTx(async (tx) => {
      const previous = await this.enquiryRepo.findByIdForUpdate(enquiryId, tx);
      if (!previous) {
        throw ApiError.notFound('Enquiry not found');
      }

      const normalizedReason = validateCloseTransition(
        previous.status,
        input.status,
        input.closureReason,
      );

      const closedAt = new Date();
      const updated = await this.enquiryRepo.update(
        enquiryId,
        {
          status: input.status,
          closureReason: normalizedReason,
          closedAt,
          closedByUserId: actor.userId,
          updatedBy: actor.userId,
        },
        tx,
      );

      await this.enquiryRepo.createActivity(
        {
          enquiryId: updated.id,
          activityType: 'STATUS_CHANGE',
          summary: `Enquiry closed with status ${updated.status}`,
          details: normalizedReason,
          occurredAt: closedAt,
          createdByUserId: actor.userId,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          action: 'ENQUIRY_CLOSED',
          module: 'enquiries',
          entityType: 'enquiry',
          entityId: updated.id,
          previousValues: {
            status: previous.status,
            closureReason: previous.closureReason,
            closedAt: previous.closedAt,
            closedByUserId: previous.closedByUserId,
          },
          updatedValues: {
            status: updated.status,
            closureReason: updated.closureReason,
            closedAt: updated.closedAt,
            closedByUserId: updated.closedByUserId,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      const detail = await this.enquiryRepo.findById(enquiryId, tx);
      if (!detail) {
        throw ApiError.notFound('Enquiry not found');
      }
      return detail;
    });
  }

  async listEnquiryActivities(
    enquiryId: string,
    filters: EnquiryActivityListFilters,
  ): Promise<{ items: CommercialActivityRecord[]; meta: PaginationMeta }> {
    const enquiry = await this.enquiryRepo.findById(enquiryId);
    if (!enquiry) {
      throw ApiError.notFound('Enquiry not found');
    }
    return this.enquiryRepo.listActivities(enquiryId, filters);
  }
}

export const enquiryService = new EnquiryService();
