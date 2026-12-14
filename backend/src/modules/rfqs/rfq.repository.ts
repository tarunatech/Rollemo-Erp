import { and, asc, desc, eq, gte, ilike, isNull, lte, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { enquiryRepository, type EnquiryRecord } from '../enquiries/enquiry.repository.js';

const {
  commercialActivities,
  customerContacts,
  customers,
  dfmReviews,
  enquiries,
  rfqItems,
  rfqs,
  users,
} = schema;

export type RfqStatus = (typeof schema.rfqStatusEnum.enumValues)[number];
export type RfqItemStatus = (typeof schema.rfqItemStatusEnum.enumValues)[number];
export type RfqCommercialActivityType =
  (typeof schema.commercialActivityTypeEnum.enumValues)[number];

export interface RfqCustomerSummary {
  id: string;
  customerCode: string;
  name: string;
  currency: string;
  isActive: boolean;
}

export interface RfqContactSummary {
  id: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface RfqEnquirySummary {
  id: string;
  enquiryNumber: string;
  subject: string;
  status: (typeof schema.enquiryStatusEnum.enumValues)[number];
}

export interface RfqAssigneeSummary {
  id: string;
  email: string;
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED';
}

export interface RfqRecord {
  id: string;
  rfqNumber: string;
  customerRfqRef: string | null;
  customerId: string;
  enquiryId: string | null;
  contactId: string | null;
  rfqDate: Date;
  submissionDeadline: Date | null;
  status: RfqStatus;
  assignedToUserId: string | null;
  commercialTerms: string | null;
  deliveryExpectations: string | null;
  currency: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RfqItemRecord {
  id: string;
  rfqId: string;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  description: string | null;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  targetPrice: string | null;
  toolingType: string | null;
  technicalNotes: string | null;
  status: RfqItemStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface RfqListItemRecord extends RfqRecord {
  customer: RfqCustomerSummary | null;
  contact: RfqContactSummary | null;
  enquiry: RfqEnquirySummary | null;
  assignedTo: { id: string; email: string } | null;
}

export interface RfqDetailRecord extends RfqListItemRecord {
  items: RfqItemRecord[];
}

export interface RfqActivityRecord {
  id: string;
  enquiryId: string | null;
  rfqId: string | null;
  activityType: RfqCommercialActivityType;
  summary: string;
  details: string | null;
  occurredAt: Date;
  createdByUserId: string | null;
  createdByEmail: string | null;
  createdAt: Date;
}

export interface RfqPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type RfqSortField =
  | 'rfqDate'
  | 'submissionDeadline'
  | 'createdAt'
  | 'updatedAt'
  | 'rfqNumber'
  | 'status';

export type SortOrder = 'asc' | 'desc';

export interface RfqListFilters {
  page?: number;
  limit?: number;
  search?: string;
  customerId?: string;
  enquiryId?: string;
  status?: RfqStatus;
  assignedToUserId?: string;
  unassignedOnly?: boolean;
  rfqDateFrom?: Date;
  rfqDateTo?: Date;
  deadlineFrom?: Date;
  deadlineTo?: Date;
  sortBy?: RfqSortField;
  sortOrder?: SortOrder;
}

export interface RfqActivityListFilters {
  page?: number;
  limit?: number;
  activityType?: RfqCommercialActivityType;
  sortOrder?: SortOrder;
}

export interface CreateRfqRepoInput {
  rfqNumber: string;
  customerRfqRef: string | null;
  customerId: string;
  enquiryId: string | null;
  contactId: string | null;
  rfqDate: Date;
  submissionDeadline: Date | null;
  status: RfqStatus;
  assignedToUserId: string | null;
  commercialTerms: string | null;
  deliveryExpectations: string | null;
  currency: string;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateRfqRepoInput {
  contactId?: string | null;
  customerRfqRef?: string | null;
  rfqDate?: Date;
  submissionDeadline?: Date | null;
  commercialTerms?: string | null;
  deliveryExpectations?: string | null;
  currency?: string;
  updatedBy: string;
}

export interface CreateRfqItemRepoInput {
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  description: string | null;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  targetPrice: string | null;
  toolingType: string | null;
  technicalNotes: string | null;
  status?: RfqItemStatus;
}

export interface UpdateRfqItemRepoInput {
  customerPartNumber?: string;
  partName?: string;
  description?: string | null;
  materialSpec?: string | null;
  quantity?: string;
  uom?: string;
  targetPrice?: string | null;
  toolingType?: string | null;
  technicalNotes?: string | null;
}

export interface CreateRfqActivityRepoInput {
  rfqId: string;
  activityType: RfqCommercialActivityType;
  summary: string;
  details?: string | null;
  occurredAt?: Date;
  createdByUserId: string;
}

export interface RfqRepositoryContract {
  list(
    filters: RfqListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: RfqListItemRecord[]; meta: RfqPaginationMeta }>;
  count(filters: RfqListFilters, tx?: DbExecutor): Promise<number>;
  findById(rfqId: string, tx?: DbExecutor): Promise<RfqDetailRecord | null>;
  findByIdForUpdate(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null>;
  findByNumber(rfqNumber: string, tx?: DbExecutor): Promise<RfqDetailRecord | null>;
  findLinkedByEnquiry(enquiryId: string, tx?: DbExecutor): Promise<RfqRecord[]>;
  findLinkedByEnquiryForShare(enquiryId: string, tx: DbExecutor): Promise<RfqRecord[]>;

  create(input: CreateRfqRepoInput, tx: DbExecutor): Promise<RfqRecord>;
  update(rfqId: string, input: UpdateRfqRepoInput, tx: DbExecutor): Promise<RfqRecord>;
  updateStatus(
    rfqId: string,
    status: RfqStatus,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<RfqRecord>;
  updateAssignee(
    rfqId: string,
    assignedToUserId: string | null,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<RfqRecord>;

  listItems(rfqId: string, tx?: DbExecutor): Promise<RfqItemRecord[]>;
  findItemById(rfqId: string, itemId: string, tx?: DbExecutor): Promise<RfqItemRecord | null>;
  findItemByIdForUpdate(
    rfqId: string,
    itemId: string,
    tx: DbExecutor,
  ): Promise<RfqItemRecord | null>;
  findNextLineNumber(rfqId: string, tx: DbExecutor): Promise<number>;
  createItems(
    rfqId: string,
    items: readonly CreateRfqItemRepoInput[],
    tx: DbExecutor,
  ): Promise<RfqItemRecord[]>;
  updateItem(
    rfqId: string,
    itemId: string,
    input: UpdateRfqItemRepoInput,
    tx: DbExecutor,
  ): Promise<RfqItemRecord>;
  updateItemStatus(
    rfqId: string,
    itemId: string,
    status: RfqItemStatus,
    tx: DbExecutor,
  ): Promise<RfqItemRecord>;

  findEnquiryForUpdate(enquiryId: string, tx: DbExecutor): Promise<EnquiryRecord | null>;
  findBlockingDfmReviewForItem?(
    itemId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; dfmNumber: string; status: string } | null>;
  findCustomerForShare(customerId: string, tx: DbExecutor): Promise<RfqCustomerSummary | null>;
  findCustomerContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; customerId: string; isActive: boolean } | null>;
  findUserByIdForShare(userId: string, tx: DbExecutor): Promise<RfqAssigneeSummary | null>;

  createActivity(input: CreateRfqActivityRepoInput, tx: DbExecutor): Promise<RfqActivityRecord>;
  listActivities(
    rfqId: string,
    filters: RfqActivityListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: RfqActivityRecord[]; meta: RfqPaginationMeta }>;
}

interface PgErrorShape {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

export function extractRfqPgError(error: unknown): { code?: string; constraint?: string } {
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

export function translateRfqDbError(error: unknown): never {
  const { code, constraint } = extractRfqPgError(error);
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
    if (constraint === 'rfqs_rfq_number_uq') {
      attachCause(ApiError.conflict('Generated RFQ number already exists'));
    }
    if (constraint === 'rfqs_enquiry_id_active_uq') {
      attachCause(ApiError.conflict('An active RFQ already exists for this enquiry'));
    }
    if (constraint === 'rfq_items_rfq_line_uq') {
      attachCause(ApiError.conflict('RFQ line number already exists for this RFQ'));
    }
    attachCause(ApiError.conflict('RFQ record conflicts with an existing unique constraint'));
  }

  if (code === '23503') {
    if (constraint === 'rfqs_contact_customer_fk') {
      attachCause(ApiError.badRequest('Selected contact does not belong to the selected customer'));
    }
    if (constraint === 'rfqs_enquiry_customer_fk') {
      attachCause(ApiError.badRequest('Selected enquiry does not belong to the selected customer'));
    }
    attachCause(
      ApiError.badRequest('Referenced customer, enquiry, contact, user, or RFQ does not exist'),
    );
  }

  if (code === '23514') {
    if (constraint === 'rfqs_deadline_after_date_chk') {
      attachCause(ApiError.badRequest('Submission deadline must be on or after the RFQ date'));
    }
    if (constraint === 'rfq_items_line_number_chk') {
      attachCause(ApiError.badRequest('RFQ line number must be at least 1'));
    }
    if (constraint === 'rfq_items_quantity_pos_chk') {
      attachCause(ApiError.badRequest('RFQ item quantity must be greater than zero'));
    }
    if (constraint === 'rfq_items_target_price_chk') {
      attachCause(ApiError.badRequest('RFQ item target price cannot be negative'));
    }
    if (constraint === 'commercial_activities_target_chk') {
      attachCause(ApiError.badRequest('Commercial activity target constraint failed'));
    }
    attachCause(ApiError.badRequest('RFQ data violates a database check constraint'));
  }

  throw error;
}

export function escapeIlikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function resolveSortColumn(sortBy: RfqSortField | undefined) {
  switch (sortBy) {
    case 'submissionDeadline':
      return rfqs.submissionDeadline;
    case 'createdAt':
      return rfqs.createdAt;
    case 'updatedAt':
      return rfqs.updatedAt;
    case 'rfqNumber':
      return rfqs.rfqNumber;
    case 'status':
      return rfqs.status;
    case 'rfqDate':
    default:
      return rfqs.rfqDate;
  }
}

interface JoinedRfqRow {
  rfq: RfqRecord;
  customer: RfqCustomerSummary | null;
  contact: RfqContactSummary | null;
  enquiry: RfqEnquirySummary | null;
  assignedTo: { id: string; email: string } | null;
}

function mapJoinedRfqRow(row: JoinedRfqRow): RfqListItemRecord {
  return {
    ...row.rfq,
    customer: row.customer?.id ? row.customer : null,
    contact: row.contact?.id ? row.contact : null,
    enquiry: row.enquiry?.id ? row.enquiry : null,
    assignedTo: row.assignedTo?.id ? row.assignedTo : null,
  };
}

const joinedRfqSelection = {
  rfq: {
    id: rfqs.id,
    rfqNumber: rfqs.rfqNumber,
    customerRfqRef: rfqs.customerRfqRef,
    customerId: rfqs.customerId,
    enquiryId: rfqs.enquiryId,
    contactId: rfqs.contactId,
    rfqDate: rfqs.rfqDate,
    submissionDeadline: rfqs.submissionDeadline,
    status: rfqs.status,
    assignedToUserId: rfqs.assignedToUserId,
    commercialTerms: rfqs.commercialTerms,
    deliveryExpectations: rfqs.deliveryExpectations,
    currency: rfqs.currency,
    createdBy: rfqs.createdBy,
    updatedBy: rfqs.updatedBy,
    createdAt: rfqs.createdAt,
    updatedAt: rfqs.updatedAt,
  },
  customer: {
    id: customers.id,
    customerCode: customers.customerCode,
    name: customers.name,
    currency: customers.currency,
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
  enquiry: {
    id: enquiries.id,
    enquiryNumber: enquiries.enquiryNumber,
    subject: enquiries.subject,
    status: enquiries.status,
  },
  assignedTo: {
    id: users.id,
    email: users.email,
  },
};

function buildListWhereClause(filters: RfqListFilters): SQL | undefined {
  const conditions: SQL[] = [];

  if (filters.customerId) {
    conditions.push(eq(rfqs.customerId, filters.customerId));
  }
  if (filters.enquiryId) {
    conditions.push(eq(rfqs.enquiryId, filters.enquiryId));
  }
  if (filters.status) {
    conditions.push(eq(rfqs.status, filters.status));
  }
  if (filters.unassignedOnly) {
    conditions.push(isNull(rfqs.assignedToUserId));
  } else if (filters.assignedToUserId) {
    conditions.push(eq(rfqs.assignedToUserId, filters.assignedToUserId));
  }
  if (filters.rfqDateFrom) {
    conditions.push(gte(rfqs.rfqDate, filters.rfqDateFrom));
  }
  if (filters.rfqDateTo) {
    conditions.push(lte(rfqs.rfqDate, filters.rfqDateTo));
  }
  if (filters.deadlineFrom) {
    conditions.push(gte(rfqs.submissionDeadline, filters.deadlineFrom));
  }
  if (filters.deadlineTo) {
    conditions.push(lte(rfqs.submissionDeadline, filters.deadlineTo));
  }

  const search = filters.search?.trim();
  if (search) {
    const pattern = `%${escapeIlikePattern(search)}%`;
    conditions.push(
      or(
        ilike(rfqs.rfqNumber, pattern),
        ilike(rfqs.customerRfqRef, pattern),
        ilike(customers.name, pattern),
        ilike(customers.customerCode, pattern),
        ilike(enquiries.enquiryNumber, pattern),
        sql`exists (select 1 from ${rfqItems} where ${rfqItems.rfqId} = ${rfqs.id} and (${ilike(rfqItems.customerPartNumber, pattern)} or ${ilike(rfqItems.partName, pattern)}))`,
      )!,
    );
  }

  return conditions.length > 0 ? and(...conditions) : undefined;
}

export class RfqRepository implements RfqRepositoryContract {
  private executor(tx?: DbExecutor): DbExecutor {
    return tx ?? getDb();
  }

  async count(filters: RfqListFilters, tx?: DbExecutor): Promise<number> {
    const db = this.executor(tx);
    const whereClause = buildListWhereClause(filters);

    const rows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(rfqs)
      .leftJoin(customers, eq(rfqs.customerId, customers.id))
      .leftJoin(enquiries, eq(rfqs.enquiryId, enquiries.id))
      .where(whereClause);

    return Number(rows[0]?.total ?? 0);
  }

  async list(
    filters: RfqListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: RfqListItemRecord[]; meta: RfqPaginationMeta }> {
    const db = this.executor(tx);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;
    const whereClause = buildListWhereClause(filters);

    const total = await this.count(filters, db);
    const sortCol = resolveSortColumn(filters.sortBy);
    const sortDir = filters.sortOrder === 'asc' ? asc(sortCol) : desc(sortCol);

    const rows = await db
      .select(joinedRfqSelection)
      .from(rfqs)
      .leftJoin(customers, eq(rfqs.customerId, customers.id))
      .leftJoin(customerContacts, eq(rfqs.contactId, customerContacts.id))
      .leftJoin(enquiries, eq(rfqs.enquiryId, enquiries.id))
      .leftJoin(users, eq(rfqs.assignedToUserId, users.id))
      .where(whereClause)
      .orderBy(sortDir, desc(rfqs.createdAt), asc(rfqs.id))
      .limit(limit)
      .offset(offset);

    return {
      items: rows.map(mapJoinedRfqRow),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async findById(rfqId: string, tx?: DbExecutor): Promise<RfqDetailRecord | null> {
    const db = this.executor(tx);
    const rows = await db
      .select(joinedRfqSelection)
      .from(rfqs)
      .leftJoin(customers, eq(rfqs.customerId, customers.id))
      .leftJoin(customerContacts, eq(rfqs.contactId, customerContacts.id))
      .leftJoin(enquiries, eq(rfqs.enquiryId, enquiries.id))
      .leftJoin(users, eq(rfqs.assignedToUserId, users.id))
      .where(eq(rfqs.id, rfqId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }

    const items = await this.listItems(rfqId, db);
    return {
      ...mapJoinedRfqRow(row),
      items,
    };
  }

  async findByIdForUpdate(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null> {
    const rows = await tx
      .select()
      .from(rfqs)
      .where(eq(rfqs.id, rfqId))
      .limit(1)
      .for('update');

    return rows[0] ?? null;
  }

  async findByNumber(rfqNumber: string, tx?: DbExecutor): Promise<RfqDetailRecord | null> {
    const db = this.executor(tx);
    const rows = await db
      .select(joinedRfqSelection)
      .from(rfqs)
      .leftJoin(customers, eq(rfqs.customerId, customers.id))
      .leftJoin(customerContacts, eq(rfqs.contactId, customerContacts.id))
      .leftJoin(enquiries, eq(rfqs.enquiryId, enquiries.id))
      .leftJoin(users, eq(rfqs.assignedToUserId, users.id))
      .where(eq(rfqs.rfqNumber, rfqNumber.trim()))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }

    const items = await this.listItems(row.rfq.id, db);
    return {
      ...mapJoinedRfqRow(row),
      items,
    };
  }

  async findLinkedByEnquiry(enquiryId: string, tx?: DbExecutor): Promise<RfqRecord[]> {
    const db = this.executor(tx);
    return db
      .select()
      .from(rfqs)
      .where(eq(rfqs.enquiryId, enquiryId))
      .orderBy(desc(rfqs.createdAt), asc(rfqs.id));
  }

  async findLinkedByEnquiryForShare(enquiryId: string, tx: DbExecutor): Promise<RfqRecord[]> {
    return tx
      .select()
      .from(rfqs)
      .where(eq(rfqs.enquiryId, enquiryId))
      .orderBy(desc(rfqs.createdAt), asc(rfqs.id))
      .for('share');
  }

  async create(input: CreateRfqRepoInput, tx: DbExecutor): Promise<RfqRecord> {
    try {
      const [created] = await tx
        .insert(rfqs)
        .values({
          rfqNumber: input.rfqNumber,
          customerRfqRef: input.customerRfqRef,
          customerId: input.customerId,
          enquiryId: input.enquiryId,
          contactId: input.contactId,
          rfqDate: input.rfqDate,
          submissionDeadline: input.submissionDeadline,
          status: input.status,
          assignedToUserId: input.assignedToUserId,
          commercialTerms: input.commercialTerms,
          deliveryExpectations: input.deliveryExpectations,
          currency: input.currency,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
        })
        .returning();

      return created;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async update(rfqId: string, input: UpdateRfqRepoInput, tx: DbExecutor): Promise<RfqRecord> {
    const patch: Record<string, unknown> = {
      updatedBy: input.updatedBy,
      updatedAt: new Date(),
    };

    if (input.contactId !== undefined) patch.contactId = input.contactId;
    if (input.customerRfqRef !== undefined) patch.customerRfqRef = input.customerRfqRef;
    if (input.rfqDate !== undefined) patch.rfqDate = input.rfqDate;
    if (input.submissionDeadline !== undefined) patch.submissionDeadline = input.submissionDeadline;
    if (input.commercialTerms !== undefined) patch.commercialTerms = input.commercialTerms;
    if (input.deliveryExpectations !== undefined) {
      patch.deliveryExpectations = input.deliveryExpectations;
    }
    if (input.currency !== undefined) patch.currency = input.currency;

    try {
      const [updated] = await tx
        .update(rfqs)
        .set(patch)
        .where(eq(rfqs.id, rfqId))
        .returning();

      if (!updated) {
        throw ApiError.notFound('RFQ not found');
      }

      return updated;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async updateStatus(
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

      if (!updated) {
        throw ApiError.notFound('RFQ not found');
      }

      return updated;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async updateAssignee(
    rfqId: string,
    assignedToUserId: string | null,
    updatedBy: string,
    tx: DbExecutor,
  ): Promise<RfqRecord> {
    try {
      const [updated] = await tx
        .update(rfqs)
        .set({
          assignedToUserId,
          updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(rfqs.id, rfqId))
        .returning();

      if (!updated) {
        throw ApiError.notFound('RFQ not found');
      }

      return updated;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async listItems(rfqId: string, tx?: DbExecutor): Promise<RfqItemRecord[]> {
    const db = this.executor(tx);
    return db
      .select()
      .from(rfqItems)
      .where(eq(rfqItems.rfqId, rfqId))
      .orderBy(asc(rfqItems.lineNumber), asc(rfqItems.id));
  }

  async findItemById(
    rfqId: string,
    itemId: string,
    tx?: DbExecutor,
  ): Promise<RfqItemRecord | null> {
    const db = this.executor(tx);
    const rows = await db
      .select()
      .from(rfqItems)
      .where(and(eq(rfqItems.id, itemId), eq(rfqItems.rfqId, rfqId)))
      .limit(1);

    return rows[0] ?? null;
  }

  async findItemByIdForUpdate(
    rfqId: string,
    itemId: string,
    tx: DbExecutor,
  ): Promise<RfqItemRecord | null> {
    const rows = await tx
      .select()
      .from(rfqItems)
      .where(and(eq(rfqItems.id, itemId), eq(rfqItems.rfqId, rfqId)))
      .limit(1)
      .for('update');

    return rows[0] ?? null;
  }

  async findBlockingDfmReviewForItem(
    itemId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; dfmNumber: string; status: string } | null> {
    const rows = await tx
      .select({
        id: dfmReviews.id,
        dfmNumber: dfmReviews.dfmNumber,
        status: dfmReviews.status,
      })
      .from(dfmReviews)
      .where(
        and(
          eq(dfmReviews.rfqItemId, itemId),
          notInArray(dfmReviews.status, ['REJECTED', 'CANCELLED', 'SUPERSEDED']),
        ),
      )
      .limit(1)
      .for('share');

    return rows[0] ?? null;
  }

  async findNextLineNumber(rfqId: string, tx: DbExecutor): Promise<number> {
    const rows = await tx
      .select({
        maxLine: sql<number>`coalesce(max(${rfqItems.lineNumber}), 0)::int`,
      })
      .from(rfqItems)
      .where(eq(rfqItems.rfqId, rfqId));

    return Number(rows[0]?.maxLine ?? 0) + 1;
  }

  async createItems(
    rfqId: string,
    items: readonly CreateRfqItemRepoInput[],
    tx: DbExecutor,
  ): Promise<RfqItemRecord[]> {
    if (items.length === 0) {
      return [];
    }

    try {
      return await tx
        .insert(rfqItems)
        .values(
          items.map((item) => ({
            rfqId,
            lineNumber: item.lineNumber,
            customerPartNumber: item.customerPartNumber,
            partName: item.partName,
            description: item.description,
            materialSpec: item.materialSpec,
            quantity: item.quantity,
            uom: item.uom,
            targetPrice: item.targetPrice,
            toolingType: item.toolingType,
            technicalNotes: item.technicalNotes,
            status: item.status ?? 'PENDING_REVIEW',
          })),
        )
        .returning();
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async updateItem(
    rfqId: string,
    itemId: string,
    input: UpdateRfqItemRepoInput,
    tx: DbExecutor,
  ): Promise<RfqItemRecord> {
    const patch: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (input.customerPartNumber !== undefined) patch.customerPartNumber = input.customerPartNumber;
    if (input.partName !== undefined) patch.partName = input.partName;
    if (input.description !== undefined) patch.description = input.description;
    if (input.materialSpec !== undefined) patch.materialSpec = input.materialSpec;
    if (input.quantity !== undefined) patch.quantity = input.quantity;
    if (input.uom !== undefined) patch.uom = input.uom;
    if (input.targetPrice !== undefined) patch.targetPrice = input.targetPrice;
    if (input.toolingType !== undefined) patch.toolingType = input.toolingType;
    if (input.technicalNotes !== undefined) patch.technicalNotes = input.technicalNotes;

    try {
      const [updated] = await tx
        .update(rfqItems)
        .set(patch)
        .where(and(eq(rfqItems.id, itemId), eq(rfqItems.rfqId, rfqId)))
        .returning();

      if (!updated) {
        throw ApiError.notFound('RFQ item not found');
      }

      return updated;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async updateItemStatus(
    rfqId: string,
    itemId: string,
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
        .where(and(eq(rfqItems.id, itemId), eq(rfqItems.rfqId, rfqId)))
        .returning();

      if (!updated) {
        throw ApiError.notFound('RFQ item not found');
      }

      return updated;
    } catch (error) {
      translateRfqDbError(error);
    }
  }

  async findEnquiryForUpdate(enquiryId: string, tx: DbExecutor): Promise<EnquiryRecord | null> {
    return enquiryRepository.findByIdForUpdate(enquiryId, tx);
  }

  async findCustomerForShare(
    customerId: string,
    tx: DbExecutor,
  ): Promise<RfqCustomerSummary | null> {
    const rows = await tx
      .select({
        id: customers.id,
        customerCode: customers.customerCode,
        name: customers.name,
        currency: customers.currency,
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
    return enquiryRepository.findCustomerContactForShare(customerId, contactId, tx);
  }

  async findUserByIdForShare(
    userId: string,
    tx: DbExecutor,
  ): Promise<RfqAssigneeSummary | null> {
    return enquiryRepository.findUserByIdForShare(userId, tx);
  }

  async createActivity(
    input: CreateRfqActivityRepoInput,
    tx: DbExecutor,
  ): Promise<RfqActivityRecord> {
    try {
      const [created] = await tx
        .insert(commercialActivities)
        .values({
          enquiryId: null,
          rfqId: input.rfqId,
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
      translateRfqDbError(error);
    }
  }

  async listActivities(
    rfqId: string,
    filters: RfqActivityListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: RfqActivityRecord[]; meta: RfqPaginationMeta }> {
    const db = this.executor(tx);
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [eq(commercialActivities.rfqId, rfqId)];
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
}

export const rfqRepository = new RfqRepository();
