import {
  and,
  asc,
  desc,
  eq,
  inArray,
  ilike,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type {
  SalesOrderAddressSnapshot,
  SalesOrderAmendmentProposedChanges,
} from '../../database/schema/salesOrders.schema.js';
import type { AuthenticatedUser, PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { userRepository } from '../auth/repositories/user.repository.js';
import { deriveObjectAdvisoryLockKeys } from '../documents/document.repository.js';
import type { StorageProviderName } from '../documents/storage/storageProvider.js';
import {
  organizationRepository,
  type OrganizationRecord,
} from '../organization/organization.repository.js';
import type {
  QuotationContactRecord,
  QuotationCustomerRecord,
  QuotationHeaderRecord,
  QuotationItemChargeRecord,
  QuotationTermCategory,
} from '../quotations/quotation.repository.js';
import type { QuotationTaxTreatment } from '../quotations/quotation.types.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import type {
  SalesOrderAmendmentStatus,
  SalesOrderDocumentKind,
  SalesOrderPreHoldStatus,
  SalesOrderScheduleStatus,
  SalesOrderStatus,
} from './salesOrder.types.js';

const {
  customerContacts,
  customers,
  documents,
  organizations,
  quotationDocuments,
  quotationHeaders,
  quotationItemCharges,
  quotationItems,
  quotationTerms,
  salesOrderAmendments,
  salesOrderDeliverySchedules,
  salesOrderDocuments,
  salesOrderHeaders,
  salesOrderItemCharges,
  salesOrderItems,
  salesOrderRevisions,
  salesOrderStatusHistory,
  salesOrderTerms,
} = schema;

export type SalesOrderHeaderRecord = typeof salesOrderHeaders.$inferSelect;
export type SalesOrderItemRowRecord = typeof salesOrderItems.$inferSelect;
export type SalesOrderItemChargeRecord = typeof salesOrderItemCharges.$inferSelect;
export type SalesOrderDeliveryScheduleRecord = typeof salesOrderDeliverySchedules.$inferSelect;
export type SalesOrderTermRecord = typeof salesOrderTerms.$inferSelect;
export type SalesOrderAmendmentRecord = typeof salesOrderAmendments.$inferSelect;
export type SalesOrderRevisionRecord = typeof salesOrderRevisions.$inferSelect;
export type SalesOrderStatusHistoryRecord = typeof salesOrderStatusHistory.$inferSelect;

export interface SalesOrderItemRecord extends SalesOrderItemRowRecord {
  charges: SalesOrderItemChargeRecord[];
  deliverySchedules: SalesOrderDeliveryScheduleRecord[];
}

export interface SalesOrderDocumentRecord {
  id: string;
  salesOrderId: string;
  documentId: string;
  documentKind: SalesOrderDocumentKind;
  revisionNumber: number;
  uploadedAt: Date;
  uploadedBy: string | null;
  isOfficialConfirmation: boolean;
  remarks: string | null;
  createdAt: Date;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  sha256Checksum: string | null;
  isActive: boolean;
}

export interface SalesOrderDocumentStoredRecord extends SalesOrderDocumentRecord {
  storageProvider: StorageProviderName;
  storageKey: string;
  deletedAt: Date | null;
}

export interface SalesOrderDetailRecord {
  header: SalesOrderHeaderRecord;
  items: SalesOrderItemRecord[];
  deliverySchedules: SalesOrderDeliveryScheduleRecord[];
  terms: SalesOrderTermRecord[];
  amendments: SalesOrderAmendmentRecord[];
  revisions: SalesOrderRevisionRecord[];
  statusHistory: SalesOrderStatusHistoryRecord[];
  documents: SalesOrderDocumentRecord[];
}

export interface SalesOrderListItemRecord {
  id: string;
  organizationId: string;
  customerId: string;
  quotationId: string;
  salesOrderNumber: string;
  currentRevisionNumber: number;
  displayNumber: string;
  status: SalesOrderStatus;
  customerPoNumber: string | null;
  customerPoDate: string | null;
  customerNameSnapshot: string;
  quotationDisplayNumberSnapshot: string;
  currencyCode: string;
  grandTotal: string;
  orderDate: string;
  requestedDeliveryDate: string | null;
  committedDeliveryDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SalesOrderListFilters {
  page: number;
  limit: number;
  search?: string;
  customerId?: string;
  quotationId?: string;
  status?: SalesOrderStatus;
  orderDateFrom?: string;
  orderDateTo?: string;
  sortBy?: 'createdAt' | 'updatedAt' | 'orderDate' | 'salesOrderNumber' | 'status' | 'grandTotal';
  sortOrder?: 'asc' | 'desc';
}

export interface AcceptedQuotationConversionSource {
  header: QuotationHeaderRecord;
  items: Array<typeof quotationItems.$inferSelect>;
  charges: QuotationItemChargeRecord[];
  terms: Array<typeof quotationTerms.$inferSelect>;
  hasActiveOfficialIssuedPdf: boolean;
}

export interface SalesOrderScopeHint {
  id: string;
  organizationId: string;
  customerId: string;
  quotationId: string;
  status: SalesOrderStatus;
  currentRevisionNumber: number;
}

function getPgErrorInfo(err: unknown): { code?: string; constraint?: string } {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const rec = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      return {
        code: rec.code,
        constraint: typeof rec.constraint === 'string' ? rec.constraint : undefined,
      };
    }
    current = rec.cause;
  }
  return {};
}

export function translateSalesOrderDbError(err: unknown): never {
  if (err instanceof ApiError) {
    throw err;
  }
  const { code, constraint } = getPgErrorInfo(err);
  if (code === '23505') {
    if (constraint === 'sales_order_headers_number_uq') {
      throw ApiError.conflict('Sales order number already exists');
    }
    if (constraint === 'sales_order_headers_display_num_uq') {
      throw ApiError.conflict('Sales order display number already exists');
    }
    if (constraint === 'sales_order_headers_org_cust_po_uq') {
      throw ApiError.conflict(
        'An active sales order already exists with this Customer PO number for the customer',
      );
    }
    if (constraint === 'sales_order_amendments_one_pending_uq') {
      throw ApiError.conflict('An amendment request is already pending approval for this sales order');
    }
    if (constraint === 'sales_order_docs_official_pdf_uq') {
      throw ApiError.conflict('An official confirmation PDF already exists for this revision');
    }
    if (constraint === 'sales_order_schedules_item_num_uq') {
      throw ApiError.conflict('Duplicate delivery schedule number for sales order item');
    }
    if (constraint === 'sales_order_item_charges_so_qcharge_uq') {
      throw ApiError.conflict('Quotation charge has already been assigned on this sales order');
    }
    throw ApiError.conflict(
      constraint
        ? `Sales order conflicts with unique constraint (${constraint})`
        : 'Sales order conflicts with an existing unique record',
    );
  }
  if (code === '23503' || code === '23001') {
    throw ApiError.conflict(
      constraint
        ? `Sales order foreign key integrity violation (${constraint})`
        : 'Referenced customer, quotation, RFQ, item, or document record is invalid',
    );
  }
  if (code === '23514' || code === 'P0001') {
    const msg = err instanceof Error ? err.message : undefined;
    throw ApiError.conflict(
      msg && msg.length > 0 && !msg.includes('postgresql://')
        ? msg
        : constraint
          ? `Sales order check or immutability violation (${constraint})`
          : 'Sales order operation violates a database integrity rule',
    );
  }
  if (code === '22P02') {
    throw ApiError.badRequest('Invalid identifier or numeric format in sales order operation');
  }
  throw err;
}

export interface SalesOrderRepositoryContract {
  findAuthorizedUserById(userId: string, tx?: DbExecutor): Promise<AuthenticatedUser | null>;
  findOrganizationForShare(tx: DbExecutor): Promise<OrganizationRecord | null>;
  findOrganizationForRead(tx?: DbExecutor): Promise<OrganizationRecord | null>;
  findCustomerForShare(customerId: string, tx: DbExecutor): Promise<QuotationCustomerRecord | null>;
  findContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<QuotationContactRecord | null>;
  findDocumentByIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; fileName: string; mimeType: string; deletedAt: Date | null } | null>;
  lockQuotationHeaderByIdForUpdate(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord | null>;
  loadAcceptedQuotationSourceForShare(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<AcceptedQuotationConversionSource | null>;
  findActiveConversionUsageByQuotation(
    quotationId: string,
    excludeSalesOrderId: string | null,
    tx: DbExecutor,
  ): Promise<{
    convertedQtyByQuotationItemId: Map<string, string>;
    billedChargeIds: Set<string>;
    consumedFixedHeaderDiscount: string;
  }>;
  findScopeHint(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderScopeHint | null>;
  lockHeaderByIdForUpdate(salesOrderId: string, tx: DbExecutor): Promise<SalesOrderHeaderRecord | null>;
  lockItemsByOrderIdForUpdate(
    salesOrderId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord[]>;
  lockSchedulesByItemIdForUpdate(
    salesOrderId: string,
    salesOrderItemId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord[]>;
  createHeader(input: typeof salesOrderHeaders.$inferInsert, tx: DbExecutor): Promise<SalesOrderHeaderRecord>;
  createItems(
    rows: ReadonlyArray<typeof salesOrderItems.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord[]>;
  createItemCharges(
    rows: ReadonlyArray<typeof salesOrderItemCharges.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemChargeRecord[]>;
  createTerms(
    rows: ReadonlyArray<typeof salesOrderTerms.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderTermRecord[]>;
  createSchedules(
    rows: ReadonlyArray<typeof salesOrderDeliverySchedules.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord[]>;
  updateDraftHeader(
    salesOrderId: string,
    patch: Partial<typeof salesOrderHeaders.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord>;
  updateItemRow(
    salesOrderItemId: string,
    patch: Partial<typeof salesOrderItems.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord>;
  updateItemChargeRow(
    chargeId: string,
    patch: Partial<typeof salesOrderItemCharges.$inferInsert>,
    tx: DbExecutor,
  ): Promise<void>;
  updateScheduleRow(
    scheduleId: string,
    patch: Partial<typeof salesOrderDeliverySchedules.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord>;
  deleteSchedulesNotIn(
    salesOrderItemId: string,
    keepIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<void>;
  transitionHeaderStatus(
    salesOrderId: string,
    allowedFromStatuses: ReadonlyArray<SalesOrderStatus>,
    patch: Partial<typeof salesOrderHeaders.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord>;
  setAmendmentContextOnTx(tx: DbExecutor): Promise<void>;
  createAmendment(
    input: typeof salesOrderAmendments.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord>;
  findAmendmentByIdForUpdate(
    salesOrderId: string,
    amendmentId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord | null>;
  updateAmendmentDecision(
    amendmentId: string,
    patch: {
      status: SalesOrderAmendmentStatus;
      reviewedBy: string;
      reviewedAt: Date;
      reviewNotes: string | null;
      updatedAt: Date;
    },
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord>;
  insertRevisionSnapshot(
    input: typeof salesOrderRevisions.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderRevisionRecord>;
  appendStatusHistory(
    input: typeof salesOrderStatusHistory.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderStatusHistoryRecord>;
  listRevisions(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderRevisionRecord[]>;
  listStatusHistory(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderStatusHistoryRecord[]>;
  listAmendments(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderAmendmentRecord[]>;
  listDocuments(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderDocumentRecord[]>;
  hasActiveCustomerPoDocument(salesOrderId: string, tx: DbExecutor): Promise<boolean>;
  findSalesOrderDocumentWithStorage(
    salesOrderId: string,
    documentId: string,
    tx?: DbExecutor,
  ): Promise<SalesOrderDocumentStoredRecord | null>;
  createAndAttachDocument(
    input: {
      salesOrderId: string;
      documentKind: SalesOrderDocumentKind;
      revisionNumber: number;
      uploadedAt: Date;
      uploadedBy: string;
      isOfficialConfirmation: boolean;
      remarks?: string | null;
      originalFilename: string;
      storageProvider: StorageProviderName;
      storageKey: string;
      mimeType: string;
      fileSizeBytes: number;
      sha256Checksum: string;
    },
    tx: DbExecutor,
  ): Promise<SalesOrderDocumentRecord>;
  softDeleteDocument(
    salesOrderId: string,
    documentId: string,
    deletedBy: string,
    deletedAt: Date,
    tx: DbExecutor,
  ): Promise<void>;
  tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  existsDocumentByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean>;
  findById(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderDetailRecord | null>;
  list(
    filters: SalesOrderListFilters,
    organizationId: string | null,
  ): Promise<{ items: SalesOrderListItemRecord[]; meta: PaginationMeta }>;
}

function resolveSortColumns(
  sortBy?: SalesOrderListFilters['sortBy'],
  sortOrder?: SalesOrderListFilters['sortOrder'],
) {
  const dir = sortOrder === 'asc' ? asc : desc;
  switch (sortBy) {
    case 'salesOrderNumber':
      return [dir(salesOrderHeaders.salesOrderNumber), asc(salesOrderHeaders.id)];
    case 'status':
      return [dir(salesOrderHeaders.status), desc(salesOrderHeaders.createdAt), asc(salesOrderHeaders.id)];
    case 'grandTotal':
      return [dir(salesOrderHeaders.grandTotal), asc(salesOrderHeaders.id)];
    case 'orderDate':
      return [dir(salesOrderHeaders.orderDate), asc(salesOrderHeaders.id)];
    case 'updatedAt':
      return [dir(salesOrderHeaders.updatedAt), asc(salesOrderHeaders.id)];
    case 'createdAt':
    default:
      return [dir(salesOrderHeaders.createdAt), asc(salesOrderHeaders.id)];
  }
}

export class SalesOrderRepository implements SalesOrderRepositoryContract {
  constructor(private readonly getExecutor: () => DbExecutor = () => getDb()) {}

  async findAuthorizedUserById(
    userId: string,
    tx?: DbExecutor,
  ): Promise<AuthenticatedUser | null> {
    return userRepository.findAuthoritativeContextById(userId, tx ?? this.getExecutor());
  }

  async findOrganizationForShare(tx: DbExecutor): Promise<OrganizationRecord | null> {
    const [row] = await tx
      .select()
      .from(organizations)
      .orderBy(asc(organizations.createdAt))
      .for('share')
      .limit(1);
    return row ?? (await organizationRepository.getPrimary(tx));
  }

  async findOrganizationForRead(tx?: DbExecutor): Promise<OrganizationRecord | null> {
    return organizationRepository.getPrimary(tx ?? this.getExecutor());
  }

  async findCustomerForShare(
    customerId: string,
    tx: DbExecutor,
  ): Promise<QuotationCustomerRecord | null> {
    const [row] = await tx
      .select({
        id: customers.id,
        customerCode: customers.customerCode,
        name: customers.name,
        legalName: customers.legalName,
        gstin: customers.gstin,
        billingAddress: customers.billingAddress,
        billingCity: customers.billingCity,
        billingState: customers.billingState,
        billingCountry: customers.billingCountry,
        billingPostalCode: customers.billingPostalCode,
        shippingAddress: customers.shippingAddress,
        shippingCity: customers.shippingCity,
        shippingState: customers.shippingState,
        shippingCountry: customers.shippingCountry,
        shippingPostalCode: customers.shippingPostalCode,
        currency: customers.currency,
        paymentTerms: customers.paymentTerms,
        isActive: customers.isActive,
      })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  async findContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<QuotationContactRecord | null> {
    const [row] = await tx
      .select({
        id: customerContacts.id,
        customerId: customerContacts.customerId,
        name: customerContacts.name,
        email: customerContacts.email,
        phone: customerContacts.phone,
        isActive: customerContacts.isActive,
      })
      .from(customerContacts)
      .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  async findDocumentByIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; fileName: string; mimeType: string; deletedAt: Date | null } | null> {
    const [row] = await tx
      .select({
        id: documents.id,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        deletedAt: documents.deletedAt,
      })
      .from(documents)
      .where(eq(documents.id, documentId))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  async lockQuotationHeaderByIdForUpdate(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord | null> {
    const [row] = await tx
      .select()
      .from(quotationHeaders)
      .where(eq(quotationHeaders.id, quotationId))
      .for('update')
      .limit(1);
    return row ?? null;
  }

  async loadAcceptedQuotationSourceForShare(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<AcceptedQuotationConversionSource | null> {
    const [header] = await tx
      .select()
      .from(quotationHeaders)
      .where(eq(quotationHeaders.id, quotationId))
      .for('share')
      .limit(1);
    if (!header) {
      return null;
    }

    const items = await tx
      .select()
      .from(quotationItems)
      .where(eq(quotationItems.quotationId, quotationId))
      .orderBy(asc(quotationItems.lineNumber), asc(quotationItems.id))
      .for('share');

    const charges = await tx
      .select()
      .from(quotationItemCharges)
      .where(eq(quotationItemCharges.quotationId, quotationId))
      .orderBy(asc(quotationItemCharges.quotationItemId), asc(quotationItemCharges.chargeOrder))
      .for('share');

    const terms = await tx
      .select()
      .from(quotationTerms)
      .where(eq(quotationTerms.quotationId, quotationId))
      .orderBy(asc(quotationTerms.clauseOrder), asc(quotationTerms.id))
      .for('share');

    const officialDocs = await tx
      .select({ id: quotationDocuments.id })
      .from(quotationDocuments)
      .innerJoin(documents, eq(quotationDocuments.documentId, documents.id))
      .where(
        and(
          eq(quotationDocuments.quotationId, quotationId),
          eq(quotationDocuments.documentKind, 'QUOTATION_PDF'),
          eq(quotationDocuments.isOfficialIssuedCopy, true),
          eq(documents.isActive, true),
          sql`${documents.deletedAt} IS NULL`,
        ),
      )
      .limit(1);

    return {
      header,
      items,
      charges,
      terms,
      hasActiveOfficialIssuedPdf: officialDocs.length > 0,
    };
  }

  async findActiveConversionUsageByQuotation(
    quotationId: string,
    excludeSalesOrderId: string | null,
    tx: DbExecutor,
  ): Promise<{
    convertedQtyByQuotationItemId: Map<string, string>;
    billedChargeIds: Set<string>;
    consumedFixedHeaderDiscount: string;
  }> {
    const activeOrderCond = excludeSalesOrderId
      ? and(
          eq(salesOrderHeaders.quotationId, quotationId),
          ne(salesOrderHeaders.status, 'CANCELLED'),
          ne(salesOrderHeaders.id, excludeSalesOrderId),
        )
      : and(
          eq(salesOrderHeaders.quotationId, quotationId),
          ne(salesOrderHeaders.status, 'CANCELLED'),
        );

    const qtyRows = await tx
      .select({
        quotationItemId: salesOrderItems.quotationItemId,
        totalOrderedQty: sql<string>`COALESCE(SUM(${salesOrderItems.orderedQuantity}), 0)::text`,
      })
      .from(salesOrderItems)
      .innerJoin(salesOrderHeaders, eq(salesOrderItems.salesOrderId, salesOrderHeaders.id))
      .where(activeOrderCond)
      .groupBy(salesOrderItems.quotationItemId);

    const convertedQtyByQuotationItemId = new Map<string, string>();
    for (const row of qtyRows) {
      convertedQtyByQuotationItemId.set(row.quotationItemId, row.totalOrderedQty);
    }

    const chargeRows = await tx
      .select({
        quotationItemChargeId: salesOrderItemCharges.quotationItemChargeId,
      })
      .from(salesOrderItemCharges)
      .innerJoin(salesOrderHeaders, eq(salesOrderItemCharges.salesOrderId, salesOrderHeaders.id))
      .where(activeOrderCond);

    const billedChargeIds = new Set(chargeRows.map((r) => r.quotationItemChargeId));

    const [discountRow] = await tx
      .select({
        totalDiscount: sql<string>`COALESCE(SUM(${salesOrderHeaders.discountTotal}), 0)::text`,
      })
      .from(salesOrderHeaders)
      .where(activeOrderCond);

    return {
      convertedQtyByQuotationItemId,
      billedChargeIds,
      consumedFixedHeaderDiscount: discountRow?.totalDiscount ?? '0.0000',
    };
  }

  async findScopeHint(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderScopeHint | null> {
    const executor = tx ?? this.getExecutor();
    const [row] = await executor
      .select({
        id: salesOrderHeaders.id,
        organizationId: salesOrderHeaders.organizationId,
        customerId: salesOrderHeaders.customerId,
        quotationId: salesOrderHeaders.quotationId,
        status: salesOrderHeaders.status,
        currentRevisionNumber: salesOrderHeaders.currentRevisionNumber,
      })
      .from(salesOrderHeaders)
      .where(eq(salesOrderHeaders.id, salesOrderId))
      .limit(1);
    return row ?? null;
  }

  async lockHeaderByIdForUpdate(
    salesOrderId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord | null> {
    const [row] = await tx
      .select()
      .from(salesOrderHeaders)
      .where(eq(salesOrderHeaders.id, salesOrderId))
      .for('update')
      .limit(1);
    return row ?? null;
  }

  async lockItemsByOrderIdForUpdate(
    salesOrderId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord[]> {
    return tx
      .select()
      .from(salesOrderItems)
      .where(eq(salesOrderItems.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderItems.lineNumber), asc(salesOrderItems.id))
      .for('update');
  }

  async lockSchedulesByItemIdForUpdate(
    salesOrderId: string,
    salesOrderItemId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    return tx
      .select()
      .from(salesOrderDeliverySchedules)
      .where(
        and(
          eq(salesOrderDeliverySchedules.salesOrderId, salesOrderId),
          eq(salesOrderDeliverySchedules.salesOrderItemId, salesOrderItemId),
        ),
      )
      .orderBy(asc(salesOrderDeliverySchedules.scheduleNumber), asc(salesOrderDeliverySchedules.id))
      .for('update');
  }

  async createHeader(
    input: typeof salesOrderHeaders.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord> {
    try {
      const [row] = await tx.insert(salesOrderHeaders).values(input).returning();
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async createItems(
    rows: ReadonlyArray<typeof salesOrderItems.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord[]> {
    if (rows.length === 0) return [];
    try {
      return await tx.insert(salesOrderItems).values([...rows]).returning();
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async createItemCharges(
    rows: ReadonlyArray<typeof salesOrderItemCharges.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemChargeRecord[]> {
    if (rows.length === 0) return [];
    try {
      return await tx.insert(salesOrderItemCharges).values([...rows]).returning();
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async createTerms(
    rows: ReadonlyArray<typeof salesOrderTerms.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderTermRecord[]> {
    if (rows.length === 0) return [];
    try {
      return await tx.insert(salesOrderTerms).values([...rows]).returning();
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async createSchedules(
    rows: ReadonlyArray<typeof salesOrderDeliverySchedules.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    if (rows.length === 0) return [];
    try {
      return await tx.insert(salesOrderDeliverySchedules).values([...rows]).returning();
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async updateDraftHeader(
    salesOrderId: string,
    patch: Partial<typeof salesOrderHeaders.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord> {
    try {
      const [row] = await tx
        .update(salesOrderHeaders)
        .set(patch)
        .where(and(eq(salesOrderHeaders.id, salesOrderId), eq(salesOrderHeaders.status, 'DRAFT')))
        .returning();
      if (!row) {
        throw ApiError.conflict('Sales order could not be updated in DRAFT state');
      }
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async updateItemRow(
    salesOrderItemId: string,
    patch: Partial<typeof salesOrderItems.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderItemRowRecord> {
    try {
      const [row] = await tx
        .update(salesOrderItems)
        .set(patch)
        .where(eq(salesOrderItems.id, salesOrderItemId))
        .returning();
      if (!row) {
        throw ApiError.notFound('Sales order item not found');
      }
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async updateItemChargeRow(
    chargeId: string,
    patch: Partial<typeof salesOrderItemCharges.$inferInsert>,
    tx: DbExecutor,
  ): Promise<void> {
    try {
      await tx
        .update(salesOrderItemCharges)
        .set(patch)
        .where(eq(salesOrderItemCharges.id, chargeId));
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async updateScheduleRow(
    scheduleId: string,
    patch: Partial<typeof salesOrderDeliverySchedules.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderDeliveryScheduleRecord> {
    try {
      const [row] = await tx
        .update(salesOrderDeliverySchedules)
        .set(patch)
        .where(eq(salesOrderDeliverySchedules.id, scheduleId))
        .returning();
      if (!row) {
        throw ApiError.notFound('Delivery schedule not found');
      }
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async deleteSchedulesNotIn(
    salesOrderItemId: string,
    keepIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<void> {
    try {
      if (keepIds.length === 0) {
        await tx
          .delete(salesOrderDeliverySchedules)
          .where(eq(salesOrderDeliverySchedules.salesOrderItemId, salesOrderItemId));
        return;
      }
      await tx
        .delete(salesOrderDeliverySchedules)
        .where(
          and(
            eq(salesOrderDeliverySchedules.salesOrderItemId, salesOrderItemId),
            sql`${salesOrderDeliverySchedules.id} NOT IN (${sql.join(
              keepIds.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          ),
        );
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async transitionHeaderStatus(
    salesOrderId: string,
    allowedFromStatuses: ReadonlyArray<SalesOrderStatus>,
    patch: Partial<typeof salesOrderHeaders.$inferInsert>,
    tx: DbExecutor,
  ): Promise<SalesOrderHeaderRecord> {
    try {
      const [row] = await tx
        .update(salesOrderHeaders)
        .set(patch)
        .where(
          and(
            eq(salesOrderHeaders.id, salesOrderId),
            inArray(salesOrderHeaders.status, [...allowedFromStatuses]),
          ),
        )
        .returning();
      if (!row) {
        throw ApiError.conflict('Sales order status changed concurrently; transition rejected');
      }
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async setAmendmentContextOnTx(tx: DbExecutor): Promise<void> {
    await tx.execute(sql`SELECT set_config('rollamo.so_amendment_ctx', 'APPROVED_APPLY', true)`);
  }

  async createAmendment(
    input: typeof salesOrderAmendments.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord> {
    try {
      const [row] = await tx.insert(salesOrderAmendments).values(input).returning();
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async findAmendmentByIdForUpdate(
    salesOrderId: string,
    amendmentId: string,
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord | null> {
    const [row] = await tx
      .select()
      .from(salesOrderAmendments)
      .where(
        and(
          eq(salesOrderAmendments.id, amendmentId),
          eq(salesOrderAmendments.salesOrderId, salesOrderId),
        ),
      )
      .for('update')
      .limit(1);
    return row ?? null;
  }

  async updateAmendmentDecision(
    amendmentId: string,
    patch: {
      status: SalesOrderAmendmentStatus;
      reviewedBy: string;
      reviewedAt: Date;
      reviewNotes: string | null;
      updatedAt: Date;
    },
    tx: DbExecutor,
  ): Promise<SalesOrderAmendmentRecord> {
    try {
      const [row] = await tx
        .update(salesOrderAmendments)
        .set(patch)
        .where(
          and(
            eq(salesOrderAmendments.id, amendmentId),
            eq(salesOrderAmendments.status, 'PENDING_APPROVAL'),
          ),
        )
        .returning();
      if (!row) {
        throw ApiError.conflict('Amendment request is no longer pending approval');
      }
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async insertRevisionSnapshot(
    input: typeof salesOrderRevisions.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderRevisionRecord> {
    try {
      const [row] = await tx.insert(salesOrderRevisions).values(input).returning();
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async appendStatusHistory(
    input: typeof salesOrderStatusHistory.$inferInsert,
    tx: DbExecutor,
  ): Promise<SalesOrderStatusHistoryRecord> {
    try {
      const [row] = await tx.insert(salesOrderStatusHistory).values(input).returning();
      return row;
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async listRevisions(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderRevisionRecord[]> {
    const executor = tx ?? this.getExecutor();
    return executor
      .select()
      .from(salesOrderRevisions)
      .where(eq(salesOrderRevisions.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderRevisions.revisionNumber), asc(salesOrderRevisions.id));
  }

  async listStatusHistory(
    salesOrderId: string,
    tx?: DbExecutor,
  ): Promise<SalesOrderStatusHistoryRecord[]> {
    const executor = tx ?? this.getExecutor();
    return executor
      .select()
      .from(salesOrderStatusHistory)
      .where(eq(salesOrderStatusHistory.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderStatusHistory.createdAt), asc(salesOrderStatusHistory.id));
  }

  async listAmendments(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderAmendmentRecord[]> {
    const executor = tx ?? this.getExecutor();
    return executor
      .select()
      .from(salesOrderAmendments)
      .where(eq(salesOrderAmendments.salesOrderId, salesOrderId))
      .orderBy(desc(salesOrderAmendments.createdAt), asc(salesOrderAmendments.id));
  }

  async listDocuments(salesOrderId: string, tx?: DbExecutor): Promise<SalesOrderDocumentRecord[]> {
    const executor = tx ?? this.getExecutor();
    const rows = await executor
      .select({
        id: salesOrderDocuments.id,
        salesOrderId: salesOrderDocuments.salesOrderId,
        documentId: salesOrderDocuments.documentId,
        documentKind: salesOrderDocuments.documentKind,
        revisionNumber: salesOrderDocuments.revisionNumber,
        uploadedAt: salesOrderDocuments.uploadedAt,
        uploadedBy: salesOrderDocuments.uploadedBy,
        isOfficialConfirmation: salesOrderDocuments.isOfficialConfirmation,
        remarks: salesOrderDocuments.remarks,
        createdAt: salesOrderDocuments.createdAt,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        sha256Checksum: documents.sha256Checksum,
        isActive: documents.isActive,
      })
      .from(salesOrderDocuments)
      .innerJoin(documents, eq(salesOrderDocuments.documentId, documents.id))
      .where(eq(salesOrderDocuments.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderDocuments.createdAt), asc(salesOrderDocuments.id));
    return rows;
  }

  async hasActiveCustomerPoDocument(salesOrderId: string, tx: DbExecutor): Promise<boolean> {
    const rows = await tx
      .select({ id: salesOrderDocuments.id })
      .from(salesOrderDocuments)
      .innerJoin(documents, eq(salesOrderDocuments.documentId, documents.id))
      .where(
        and(
          eq(salesOrderDocuments.salesOrderId, salesOrderId),
          eq(salesOrderDocuments.documentKind, 'CUSTOMER_PO'),
          eq(documents.isActive, true),
          sql`${documents.deletedAt} IS NULL`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async findSalesOrderDocumentWithStorage(
    salesOrderId: string,
    documentId: string,
    tx?: DbExecutor,
  ): Promise<SalesOrderDocumentStoredRecord | null> {
    const executor = tx ?? this.getExecutor();
    const [row] = await executor
      .select({
        id: salesOrderDocuments.id,
        salesOrderId: salesOrderDocuments.salesOrderId,
        documentId: salesOrderDocuments.documentId,
        documentKind: salesOrderDocuments.documentKind,
        revisionNumber: salesOrderDocuments.revisionNumber,
        uploadedAt: salesOrderDocuments.uploadedAt,
        uploadedBy: salesOrderDocuments.uploadedBy,
        isOfficialConfirmation: salesOrderDocuments.isOfficialConfirmation,
        remarks: salesOrderDocuments.remarks,
        createdAt: salesOrderDocuments.createdAt,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        sha256Checksum: documents.sha256Checksum,
        storageProvider: documents.storageProvider,
        storageKey: documents.storageKey,
        isActive: documents.isActive,
        deletedAt: documents.deletedAt,
      })
      .from(salesOrderDocuments)
      .innerJoin(documents, eq(salesOrderDocuments.documentId, documents.id))
      .where(
        and(
          eq(salesOrderDocuments.salesOrderId, salesOrderId),
          eq(salesOrderDocuments.documentId, documentId),
        ),
      )
      .limit(1);

    if (!row) return null;
    return {
      ...row,
      storageProvider: (row.storageProvider as StorageProviderName) ?? 'local',
    };
  }

  async createAndAttachDocument(
    input: {
      salesOrderId: string;
      documentKind: SalesOrderDocumentKind;
      revisionNumber: number;
      uploadedAt: Date;
      uploadedBy: string;
      isOfficialConfirmation: boolean;
      remarks?: string | null;
      originalFilename: string;
      storageProvider: StorageProviderName;
      storageKey: string;
      mimeType: string;
      fileSizeBytes: number;
      sha256Checksum: string;
    },
    tx: DbExecutor,
  ): Promise<SalesOrderDocumentRecord> {
    try {
      const [docRow] = await tx
        .insert(documents)
        .values({
          originalFilename: input.originalFilename,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          uploadedBy: input.uploadedBy,
          uploadedAt: input.uploadedAt,
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        })
        .returning();

      const [sodRow] = await tx
        .insert(salesOrderDocuments)
        .values({
          salesOrderId: input.salesOrderId,
          documentId: docRow.id,
          documentKind: input.documentKind,
          revisionNumber: input.revisionNumber,
          uploadedAt: input.uploadedAt,
          uploadedBy: input.uploadedBy,
          isOfficialConfirmation: input.isOfficialConfirmation,
          remarks: input.remarks ?? null,
        })
        .returning();

      return {
        id: sodRow.id,
        salesOrderId: sodRow.salesOrderId,
        documentId: sodRow.documentId,
        documentKind: sodRow.documentKind,
        revisionNumber: sodRow.revisionNumber,
        uploadedAt: sodRow.uploadedAt,
        uploadedBy: sodRow.uploadedBy,
        isOfficialConfirmation: sodRow.isOfficialConfirmation,
        remarks: sodRow.remarks,
        createdAt: sodRow.createdAt,
        fileName: docRow.originalFilename,
        mimeType: docRow.mimeType,
        fileSizeBytes: docRow.fileSizeBytes,
        sha256Checksum: docRow.sha256Checksum,
        isActive: docRow.isActive,
      };
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async softDeleteDocument(
    salesOrderId: string,
    documentId: string,
    deletedBy: string,
    deletedAt: Date,
    tx: DbExecutor,
  ): Promise<void> {
    try {
      await tx
        .delete(salesOrderDocuments)
        .where(
          and(
            eq(salesOrderDocuments.salesOrderId, salesOrderId),
            eq(salesOrderDocuments.documentId, documentId),
          ),
        );
      await tx
        .update(documents)
        .set({
          isActive: false,
          deletedAt,
          deletedBy,
        })
        .where(and(eq(documents.id, documentId), eq(documents.isActive, true)));
    } catch (error) {
      translateSalesOrderDbError(error);
    }
  }

  async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
    const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
    const res = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(${key1}, ${key2}) AS locked`);
    const row = res.rows[0] as { locked?: boolean } | undefined;
    return row?.locked === true;
  }

  async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
    const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
    const res = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock_shared(${key1}, ${key2}) AS locked`,
    );
    const row = res.rows[0] as { locked?: boolean } | undefined;
    return row?.locked === true;
  }

  async existsDocumentByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean> {
    const executor = tx ?? this.getExecutor();
    const [row] = await executor
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.storageKey, storageKey))
      .limit(1);
    return Boolean(row);
  }

  async findById(
    salesOrderId: string,
    tx?: DbExecutor,
  ): Promise<SalesOrderDetailRecord | null> {
    const executor = tx ?? this.getExecutor();
    const [header] = await executor
      .select()
      .from(salesOrderHeaders)
      .where(eq(salesOrderHeaders.id, salesOrderId))
      .limit(1);

    if (!header) {
      return null;
    }

    const itemRows = await executor
      .select()
      .from(salesOrderItems)
      .where(eq(salesOrderItems.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderItems.lineNumber), asc(salesOrderItems.id));
    const chargeRows = await executor
      .select()
      .from(salesOrderItemCharges)
      .where(eq(salesOrderItemCharges.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderItemCharges.salesOrderItemId), asc(salesOrderItemCharges.chargeOrder));
    const scheduleRows = await executor
      .select()
      .from(salesOrderDeliverySchedules)
      .where(eq(salesOrderDeliverySchedules.salesOrderId, salesOrderId))
      .orderBy(
        asc(salesOrderDeliverySchedules.salesOrderItemId),
        asc(salesOrderDeliverySchedules.scheduleNumber),
      );
    const terms = await executor
      .select()
      .from(salesOrderTerms)
      .where(eq(salesOrderTerms.salesOrderId, salesOrderId))
      .orderBy(asc(salesOrderTerms.clauseOrder));
    const amendments = await this.listAmendments(salesOrderId, executor);
    const revisions = await this.listRevisions(salesOrderId, executor);
    const statusHistory = await this.listStatusHistory(salesOrderId, executor);
    const docs = await this.listDocuments(salesOrderId, executor);

    const chargesByItemId = new Map<string, SalesOrderItemChargeRecord[]>();
    for (const c of chargeRows) {
      const list = chargesByItemId.get(c.salesOrderItemId) ?? [];
      list.push(c);
      chargesByItemId.set(c.salesOrderItemId, list);
    }

    const schedulesByItemId = new Map<string, SalesOrderDeliveryScheduleRecord[]>();
    for (const s of scheduleRows) {
      const list = schedulesByItemId.get(s.salesOrderItemId) ?? [];
      list.push(s);
      schedulesByItemId.set(s.salesOrderItemId, list);
    }

    const items: SalesOrderItemRecord[] = itemRows.map((item) => ({
      ...item,
      charges: chargesByItemId.get(item.id) ?? [],
      deliverySchedules: schedulesByItemId.get(item.id) ?? [],
    }));

    return {
      header,
      items,
      deliverySchedules: scheduleRows,
      terms,
      amendments,
      revisions,
      statusHistory,
      documents: docs,
    };
  }

  async list(
    filters: SalesOrderListFilters,
    organizationId: string | null,
  ): Promise<{ items: SalesOrderListItemRecord[]; meta: PaginationMeta }> {
    const executor = this.getExecutor();
    const conditions: SQL[] = [];

    if (organizationId) {
      conditions.push(eq(salesOrderHeaders.organizationId, organizationId));
    }
    if (filters.customerId) {
      conditions.push(eq(salesOrderHeaders.customerId, filters.customerId));
    }
    if (filters.quotationId) {
      conditions.push(eq(salesOrderHeaders.quotationId, filters.quotationId));
    }
    if (filters.status) {
      conditions.push(eq(salesOrderHeaders.status, filters.status));
    }
    if (filters.orderDateFrom) {
      conditions.push(sql`${salesOrderHeaders.orderDate} >= ${filters.orderDateFrom}`);
    }
    if (filters.orderDateTo) {
      conditions.push(sql`${salesOrderHeaders.orderDate} <= ${filters.orderDateTo}`);
    }
    if (filters.search && filters.search.trim().length > 0) {
      const pattern = `%${escapeIlikePattern(filters.search.trim())}%`;
      conditions.push(
        or(
          ilike(salesOrderHeaders.salesOrderNumber, pattern),
          ilike(salesOrderHeaders.displayNumber, pattern),
          ilike(salesOrderHeaders.customerPoNumber, pattern),
          ilike(salesOrderHeaders.customerNameSnapshot, pattern),
          ilike(salesOrderHeaders.quotationDisplayNumberSnapshot, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRow] = await executor
      .select({ count: sql<number>`count(*)::int` })
      .from(salesOrderHeaders)
      .where(whereClause);

    const total = countRow?.count ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / filters.limit));
    const offset = (filters.page - 1) * filters.limit;

    const rows = await executor
      .select({
        id: salesOrderHeaders.id,
        organizationId: salesOrderHeaders.organizationId,
        customerId: salesOrderHeaders.customerId,
        quotationId: salesOrderHeaders.quotationId,
        salesOrderNumber: salesOrderHeaders.salesOrderNumber,
        currentRevisionNumber: salesOrderHeaders.currentRevisionNumber,
        displayNumber: salesOrderHeaders.displayNumber,
        status: salesOrderHeaders.status,
        customerPoNumber: salesOrderHeaders.customerPoNumber,
        customerPoDate: salesOrderHeaders.customerPoDate,
        customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
        quotationDisplayNumberSnapshot: salesOrderHeaders.quotationDisplayNumberSnapshot,
        currencyCode: salesOrderHeaders.currencyCode,
        grandTotal: salesOrderHeaders.grandTotal,
        orderDate: salesOrderHeaders.orderDate,
        requestedDeliveryDate: salesOrderHeaders.requestedDeliveryDate,
        committedDeliveryDate: salesOrderHeaders.committedDeliveryDate,
        createdAt: salesOrderHeaders.createdAt,
        updatedAt: salesOrderHeaders.updatedAt,
      })
      .from(salesOrderHeaders)
      .where(whereClause)
      .orderBy(...resolveSortColumns(filters.sortBy, filters.sortOrder))
      .limit(filters.limit)
      .offset(offset);

    return {
      items: rows,
      meta: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages,
      },
    };
  }
}

export const salesOrderRepository = new SalesOrderRepository();
