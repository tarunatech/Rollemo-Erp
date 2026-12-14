import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';

const { commercialActivities, customerContacts, customers, enquiries, rfqs, users } = schema;

export type EnquirySource = (typeof schema.enquirySourceEnum.enumValues)[number];
export type EnquiryPriority = (typeof schema.enquiryPriorityEnum.enumValues)[number];
export type EnquiryStatus = (typeof schema.enquiryStatusEnum.enumValues)[number];
export type CommercialActivityType =
  (typeof schema.commercialActivityTypeEnum.enumValues)[number];

export type EnquiryTerminalStatus = 'WON' | 'LOST' | 'CLOSED' | 'CANCELLED';

export interface EnquiryCustomerSummary {
  id: string;
  customerCode: string;
  name: string;
  isActive: boolean;
}

export interface EnquiryContactSummary {
  id: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface EnquiryAssigneeSummary {
  id: string;
  email: string;
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED';
}

export interface EnquiryRecord {
  id: string;
  enquiryNumber: string;
  customerId: string;
  contactId: string | null;
  subject: string;
  description: string | null;
  source: EnquirySource;
  priority: EnquiryPriority;
  status: EnquiryStatus;
  assignedToUserId: string | null;
  receivedAt: Date;
  targetQuoteDate: Date | null;
  closureReason: string | null;
  closedAt: Date | null;
  closedByUserId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnquiryDetailRecord extends EnquiryRecord {
  customer: EnquiryCustomerSummary | null;
  contact: EnquiryContactSummary | null;
  assignedTo: { id: string; email: string } | null;
}

export interface CommercialActivityRecord {
  id: string;
  enquiryId: string | null;
  rfqId: string | null;
  activityType: CommercialActivityType;
  summary: string;
  details: string | null;
  occurredAt: Date;
  createdByUserId: string | null;
  createdByEmail: string | null;
  createdAt: Date;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type EnquirySortField =
  | 'receivedAt'
  | 'createdAt'
  | 'updatedAt'
  | 'enquiryNumber'
  | 'priority'
  | 'status'
  | 'targetQuoteDate';

export type SortOrder = 'asc' | 'desc';

export interface EnquiryListFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: EnquiryStatus;
  priority?: EnquiryPriority;
  source?: EnquirySource;
  customerId?: string;
  assignedToUserId?: string;
  unassignedOnly?: boolean;
  receivedFrom?: Date;
  receivedTo?: Date;
  sortBy?: EnquirySortField;
  sortOrder?: SortOrder;
}

export interface EnquiryActivityListFilters {
  page?: number;
  limit?: number;
  activityType?: CommercialActivityType;
  sortOrder?: SortOrder;
}

export interface CreateEnquiryRepoInput {
  enquiryNumber: string;
  customerId: string;
  contactId: string | null;
  subject: string;
  description: string | null;
  source: EnquirySource;
  priority: EnquiryPriority;
  status: EnquiryStatus;
  assignedToUserId: string | null;
  receivedAt: Date;
  targetQuoteDate: Date | null;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateEnquiryRepoInput {
  customerId?: string;
  contactId?: string | null;
  subject?: string;
  description?: string | null;
  source?: EnquirySource;
  priority?: EnquiryPriority;
  status?: EnquiryStatus;
  assignedToUserId?: string | null;
  receivedAt?: Date;
  targetQuoteDate?: Date | null;
  closureReason?: string | null;
  closedAt?: Date | null;
  closedByUserId?: string | null;
  updatedBy: string;
}

export interface CreateEnquiryActivityRepoInput {
  enquiryId: string;
  activityType: CommercialActivityType;
  summary: string;
  details?: string | null;
  occurredAt?: Date;
  createdByUserId: string;
}

export interface EnquiryRepositoryContract {
  list(
    filters: EnquiryListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: EnquiryDetailRecord[]; meta: PaginationMeta }>;
  findById(enquiryId: string, tx?: DbExecutor): Promise<EnquiryDetailRecord | null>;
  findByIdForUpdate(enquiryId: string, tx: DbExecutor): Promise<EnquiryRecord | null>;
  findLinkedRfqStatus(
    enquiryId: string,
    tx: DbExecutor,
  ): Promise<{ hasAny: boolean; hasActive: boolean }>;
  findCustomerForShare(
    customerId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; isActive: boolean } | null>;
  findCustomerContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; customerId: string; isActive: boolean } | null>;
  findUserByIdForShare(userId: string, tx: DbExecutor): Promise<EnquiryAssigneeSummary | null>;
  findUserById(userId: string, tx?: DbExecutor): Promise<EnquiryAssigneeSummary | null>;
  create(input: CreateEnquiryRepoInput, tx: DbExecutor): Promise<EnquiryRecord>;
  update(
    enquiryId: string,
    input: UpdateEnquiryRepoInput,
    tx: DbExecutor,
  ): Promise<EnquiryRecord>;
  listActivities(
    enquiryId: string,
    filters: EnquiryActivityListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: CommercialActivityRecord[]; meta: PaginationMeta }>;
  createActivity(
    input: CreateEnquiryActivityRepoInput,
    tx: DbExecutor,
  ): Promise<CommercialActivityRecord>;
}

interface PgErrorShape {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

function extractPgError(error: unknown): { code?: string; constraint?: string } {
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

function translateEnquiryDbError(error: unknown): never {
  const { code, constraint } = extractPgError(error);
  if (code === '23505') {
    if (constraint === 'enquiries_enquiry_number_uq') {
      throw ApiError.conflict('Generated enquiry number already exists');
    }
    throw ApiError.conflict('Enquiry record conflicts with an existing record');
  }
  if (code === '23503') {
    if (constraint === 'enquiries_contact_customer_fk') {
      throw ApiError.badRequest('Selected contact does not belong to the selected customer');
    }
    throw ApiError.badRequest('Referenced customer, contact, or user does not exist');
  }
  if (code === '23514') {
    if (constraint === 'enquiries_closure_consistency_chk') {
      throw ApiError.conflict('Enquiry closure state violates consistency constraints');
    }
    if (constraint === 'commercial_activities_target_chk') {
      throw ApiError.badRequest('Commercial activity target constraint failed');
    }
    throw ApiError.badRequest('Enquiry data violates a database check constraint');
  }
  throw error;
}

function escapeIlikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function resolveSortColumn(sortBy: EnquirySortField | undefined) {
  switch (sortBy) {
    case 'createdAt':
      return enquiries.createdAt;
    case 'updatedAt':
      return enquiries.updatedAt;
    case 'enquiryNumber':
      return enquiries.enquiryNumber;
    case 'priority':
      return enquiries.priority;
    case 'status':
      return enquiries.status;
    case 'targetQuoteDate':
      return enquiries.targetQuoteDate;
    case 'receivedAt':
    default:
      return enquiries.receivedAt;
  }
}

interface JoinedEnquiryRow {
  enquiry: EnquiryRecord;
  customer: EnquiryCustomerSummary | null;
  contact: EnquiryContactSummary | null;
  assignedTo: { id: string; email: string } | null;
}

function mapJoinedEnquiryRow(row: JoinedEnquiryRow): EnquiryDetailRecord {
  return {
    ...row.enquiry,
    customer: row.customer?.id ? row.customer : null,
    contact: row.contact?.id ? row.contact : null,
    assignedTo: row.assignedTo?.id ? row.assignedTo : null,
  };
}

export class EnquiryRepository implements EnquiryRepositoryContract {
  private executor(tx?: DbExecutor): DbExecutor {
    return tx ?? getDb();
  }

  async list(
    filters: EnquiryListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: EnquiryDetailRecord[]; meta: PaginationMeta }> {
    const db = this.executor(tx);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (filters.status) {
      conditions.push(eq(enquiries.status, filters.status));
    }
    if (filters.priority) {
      conditions.push(eq(enquiries.priority, filters.priority));
    }
    if (filters.source) {
      conditions.push(eq(enquiries.source, filters.source));
    }
    if (filters.customerId) {
      conditions.push(eq(enquiries.customerId, filters.customerId));
    }
    if (filters.unassignedOnly) {
      conditions.push(isNull(enquiries.assignedToUserId));
    } else if (filters.assignedToUserId) {
      conditions.push(eq(enquiries.assignedToUserId, filters.assignedToUserId));
    }
    if (filters.receivedFrom) {
      conditions.push(gte(enquiries.receivedAt, filters.receivedFrom));
    }
    if (filters.receivedTo) {
      conditions.push(lte(enquiries.receivedAt, filters.receivedTo));
    }

    const search = filters.search?.trim();
    if (search) {
      const pattern = `%${escapeIlikePattern(search)}%`;
      conditions.push(
        or(
          ilike(enquiries.enquiryNumber, pattern),
          ilike(enquiries.subject, pattern),
          ilike(customers.name, pattern),
          ilike(customers.customerCode, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(enquiries)
      .leftJoin(customers, eq(enquiries.customerId, customers.id))
      .where(whereClause);

    const total = Number(countRows[0]?.total ?? 0);
    const sortCol = resolveSortColumn(filters.sortBy);
    const sortDir = filters.sortOrder === 'asc' ? asc(sortCol) : desc(sortCol);

    const rows = await db
      .select({
        enquiry: {
          id: enquiries.id,
          enquiryNumber: enquiries.enquiryNumber,
          customerId: enquiries.customerId,
          contactId: enquiries.contactId,
          subject: enquiries.subject,
          description: enquiries.description,
          source: enquiries.source,
          priority: enquiries.priority,
          status: enquiries.status,
          assignedToUserId: enquiries.assignedToUserId,
          receivedAt: enquiries.receivedAt,
          targetQuoteDate: enquiries.targetQuoteDate,
          closureReason: enquiries.closureReason,
          closedAt: enquiries.closedAt,
          closedByUserId: enquiries.closedByUserId,
          createdBy: enquiries.createdBy,
          updatedBy: enquiries.updatedBy,
          createdAt: enquiries.createdAt,
          updatedAt: enquiries.updatedAt,
        },
        customer: {
          id: customers.id,
          customerCode: customers.customerCode,
          name: customers.name,
          isActive: customers.isActive,
        },
        contact: {
          id: customerContacts.id,
          name: customerContacts.name,
          designation: customerContacts.designation,
          email: customerContacts.email,
          phone: customerContacts.phone,
          isActive: customerContacts.isActive,
        },
        assignedTo: {
          id: users.id,
          email: users.email,
        },
      })
      .from(enquiries)
      .leftJoin(customers, eq(enquiries.customerId, customers.id))
      .leftJoin(customerContacts, eq(enquiries.contactId, customerContacts.id))
      .leftJoin(users, eq(enquiries.assignedToUserId, users.id))
      .where(whereClause)
      .orderBy(sortDir, desc(enquiries.createdAt), asc(enquiries.id))
      .limit(limit)
      .offset(offset);

    return {
      items: rows.map(mapJoinedEnquiryRow),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async findById(enquiryId: string, tx?: DbExecutor): Promise<EnquiryDetailRecord | null> {
    const db = this.executor(tx);
    const rows = await db
      .select({
        enquiry: {
          id: enquiries.id,
          enquiryNumber: enquiries.enquiryNumber,
          customerId: enquiries.customerId,
          contactId: enquiries.contactId,
          subject: enquiries.subject,
          description: enquiries.description,
          source: enquiries.source,
          priority: enquiries.priority,
          status: enquiries.status,
          assignedToUserId: enquiries.assignedToUserId,
          receivedAt: enquiries.receivedAt,
          targetQuoteDate: enquiries.targetQuoteDate,
          closureReason: enquiries.closureReason,
          closedAt: enquiries.closedAt,
          closedByUserId: enquiries.closedByUserId,
          createdBy: enquiries.createdBy,
          updatedBy: enquiries.updatedBy,
          createdAt: enquiries.createdAt,
          updatedAt: enquiries.updatedAt,
        },
        customer: {
          id: customers.id,
          customerCode: customers.customerCode,
          name: customers.name,
          isActive: customers.isActive,
        },
        contact: {
          id: customerContacts.id,
          name: customerContacts.name,
          designation: customerContacts.designation,
          email: customerContacts.email,
          phone: customerContacts.phone,
          isActive: customerContacts.isActive,
        },
        assignedTo: {
          id: users.id,
          email: users.email,
        },
      })
      .from(enquiries)
      .leftJoin(customers, eq(enquiries.customerId, customers.id))
      .leftJoin(customerContacts, eq(enquiries.contactId, customerContacts.id))
      .leftJoin(users, eq(enquiries.assignedToUserId, users.id))
      .where(eq(enquiries.id, enquiryId))
      .limit(1);

    const row = rows[0];
    return row ? mapJoinedEnquiryRow(row) : null;
  }

  async findByIdForUpdate(enquiryId: string, tx: DbExecutor): Promise<EnquiryRecord | null> {
    const rows = await tx
      .select()
      .from(enquiries)
      .where(eq(enquiries.id, enquiryId))
      .limit(1)
      .for('update');

    return rows[0] ?? null;
  }

  async findLinkedRfqStatus(
    enquiryId: string,
    tx: DbExecutor,
  ): Promise<{ hasAny: boolean; hasActive: boolean }> {
    const rows = await tx
      .select({
        id: rfqs.id,
        status: rfqs.status,
      })
      .from(rfqs)
      .where(eq(rfqs.enquiryId, enquiryId))
      .for('share');

    return {
      hasAny: rows.length > 0,
      hasActive: rows.some((row) => row.status !== 'CANCELLED'),
    };
  }

  async findCustomerForShare(
    customerId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; isActive: boolean } | null> {
    const rows = await tx
      .select({
        id: customers.id,
        isActive: customers.isActive,
      })
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1)
      .for('share');

    return rows[0] ?? null;
  }

  async findCustomerContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; customerId: string; isActive: boolean } | null> {
    const rows = await tx
      .select({
        id: customerContacts.id,
        customerId: customerContacts.customerId,
        isActive: customerContacts.isActive,
      })
      .from(customerContacts)
      .where(
        and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)),
      )
      .limit(1)
      .for('share');

    return rows[0] ?? null;
  }

  async findUserByIdForShare(
    userId: string,
    tx: DbExecutor,
  ): Promise<EnquiryAssigneeSummary | null> {
    const rows = await tx
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('share');

    return rows[0] ?? null;
  }

  async findUserById(userId: string, tx?: DbExecutor): Promise<EnquiryAssigneeSummary | null> {
    const db = this.executor(tx);
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return rows[0] ?? null;
  }

  async create(input: CreateEnquiryRepoInput, tx: DbExecutor): Promise<EnquiryRecord> {
    try {
      const [created] = await tx
        .insert(enquiries)
        .values({
          enquiryNumber: input.enquiryNumber,
          customerId: input.customerId,
          contactId: input.contactId,
          subject: input.subject,
          description: input.description,
          source: input.source,
          priority: input.priority,
          status: input.status,
          assignedToUserId: input.assignedToUserId,
          receivedAt: input.receivedAt,
          targetQuoteDate: input.targetQuoteDate,
          closureReason: null,
          closedAt: null,
          closedByUserId: null,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
        })
        .returning();

      return created;
    } catch (error) {
      translateEnquiryDbError(error);
    }
  }

  async update(
    enquiryId: string,
    input: UpdateEnquiryRepoInput,
    tx: DbExecutor,
  ): Promise<EnquiryRecord> {
    const patch: Record<string, unknown> = {
      updatedBy: input.updatedBy,
      updatedAt: new Date(),
    };

    if (input.customerId !== undefined) patch.customerId = input.customerId;
    if (input.contactId !== undefined) patch.contactId = input.contactId;
    if (input.subject !== undefined) patch.subject = input.subject;
    if (input.description !== undefined) patch.description = input.description;
    if (input.source !== undefined) patch.source = input.source;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.status !== undefined) patch.status = input.status;
    if (input.assignedToUserId !== undefined) patch.assignedToUserId = input.assignedToUserId;
    if (input.receivedAt !== undefined) patch.receivedAt = input.receivedAt;
    if (input.targetQuoteDate !== undefined) patch.targetQuoteDate = input.targetQuoteDate;
    if (input.closureReason !== undefined) patch.closureReason = input.closureReason;
    if (input.closedAt !== undefined) patch.closedAt = input.closedAt;
    if (input.closedByUserId !== undefined) patch.closedByUserId = input.closedByUserId;

    try {
      const [updated] = await tx
        .update(enquiries)
        .set(patch)
        .where(eq(enquiries.id, enquiryId))
        .returning();

      if (!updated) {
        throw ApiError.notFound('Enquiry not found');
      }

      return updated;
    } catch (error) {
      translateEnquiryDbError(error);
    }
  }

  async listActivities(
    enquiryId: string,
    filters: EnquiryActivityListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: CommercialActivityRecord[]; meta: PaginationMeta }> {
    const db = this.executor(tx);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions = [eq(commercialActivities.enquiryId, enquiryId)];
    if (filters.activityType) {
      conditions.push(eq(commercialActivities.activityType, filters.activityType));
    }
    const whereClause = and(...conditions);

    const countRows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(commercialActivities)
      .where(whereClause);

    const total = Number(countRows[0]?.total ?? 0);
    const occurredSort =
      filters.sortOrder === 'asc'
        ? asc(commercialActivities.occurredAt)
        : desc(commercialActivities.occurredAt);
    const createdSort =
      filters.sortOrder === 'asc'
        ? asc(commercialActivities.createdAt)
        : desc(commercialActivities.createdAt);

    const rows = await db
      .select({
        id: commercialActivities.id,
        enquiryId: commercialActivities.enquiryId,
        rfqId: commercialActivities.rfqId,
        activityType: commercialActivities.activityType,
        summary: commercialActivities.summary,
        details: commercialActivities.details,
        occurredAt: commercialActivities.occurredAt,
        createdByUserId: commercialActivities.createdByUserId,
        createdByEmail: users.email,
        createdAt: commercialActivities.createdAt,
      })
      .from(commercialActivities)
      .leftJoin(users, eq(commercialActivities.createdByUserId, users.id))
      .where(whereClause)
      .orderBy(occurredSort, createdSort, asc(commercialActivities.id))
      .limit(limit)
      .offset(offset);

    return {
      items: rows,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async createActivity(
    input: CreateEnquiryActivityRepoInput,
    tx: DbExecutor,
  ): Promise<CommercialActivityRecord> {
    try {
      const [created] = await tx
        .insert(commercialActivities)
        .values({
          enquiryId: input.enquiryId,
          rfqId: null,
          activityType: input.activityType,
          summary: input.summary,
          details: input.details ?? null,
          occurredAt: input.occurredAt ?? new Date(),
          createdByUserId: input.createdByUserId,
        })
        .returning();

      return {
        ...created,
        createdByEmail: null,
      };
    } catch (error) {
      translateEnquiryDbError(error);
    }
  }
}

export const enquiryRepository = new EnquiryRepository();
