import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { rfqItems, rfqs } from './commercial.schema.js';
import { costingQuantityBreaks, costingSheets } from './costing.schema.js';
import { customerContacts, customers } from './customers.schema.js';
import { documents } from './documents.schema.js';
import { dfmReviews, engineeringDrawingRevisions } from './engineering.schema.js';
import {
  quotationChargeCategoryEnum,
  quotationDiscountTypeEnum,
  quotationDocumentKindEnum,
  quotationGstSupplyTypeEnum,
  quotationStatusEnum,
  quotationTaxRegimeEnum,
  quotationTaxTreatmentEnum,
  quotationTermCategoryEnum,
} from './enums.js';
import { organizations } from './organization.schema.js';
import { users } from './users.schema.js';

export interface QuotationAddressSnapshot {
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
}

/**
 * Customer-facing quotation headers with immutable customer, issuer, tax, and financial totals snapshots.
 * Supports multi-item and multi-RFQ quoting for a single customer without any Product Master or Inventory FK.
 */
export const quotationHeaders = pgTable(
  'quotation_headers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    contactId: uuid('contact_id'),
    primaryRfqId: uuid('primary_rfq_id').references(() => rfqs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    quotationNumber: varchar('quotation_number', { length: 40 }).notNull(),
    revisionNumber: integer('revision_number').default(1).notNull(),
    displayNumber: varchar('display_number', { length: 50 }).notNull(),
    supersedesQuotationId: uuid('supersedes_quotation_id').references(
      (): AnyPgColumn => quotationHeaders.id,
      { onDelete: 'restrict' },
    ),
    status: quotationStatusEnum('status').default('DRAFT').notNull(),

    // Frozen customer snapshot
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    customerGstinSnapshot: varchar('customer_gstin_snapshot', { length: 30 }),
    customerStateSnapshot: varchar('customer_state_snapshot', { length: 100 }),
    customerCountrySnapshot: varchar('customer_country_snapshot', { length: 100 }),
    billingAddressSnapshot: jsonb('billing_address_snapshot').$type<QuotationAddressSnapshot | null>(),
    shippingAddressSnapshot: jsonb('shipping_address_snapshot').$type<QuotationAddressSnapshot | null>(),
    contactNameSnapshot: varchar('contact_name_snapshot', { length: 150 }),
    contactEmailSnapshot: varchar('contact_email_snapshot', { length: 255 }),
    contactPhoneSnapshot: varchar('contact_phone_snapshot', { length: 40 }),

    // Frozen issuer snapshot
    issuerLegalNameSnapshot: varchar('issuer_legal_name_snapshot', { length: 255 }).notNull(),
    issuerGstinSnapshot: varchar('issuer_gstin_snapshot', { length: 30 }),
    issuerStateSnapshot: varchar('issuer_state_snapshot', { length: 100 }),
    issuerCountrySnapshot: varchar('issuer_country_snapshot', { length: 100 }),
    issuerAddressSnapshot: jsonb('issuer_address_snapshot').$type<QuotationAddressSnapshot | null>(),

    // Commercial & tax configuration
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    issueDate: date('issue_date'),
    validityDays: integer('validity_days').default(30).notNull(),
    validUntil: date('valid_until'),
    taxRegime: quotationTaxRegimeEnum('tax_regime').default('GST').notNull(),
    gstSupplyType: quotationGstSupplyTypeEnum('gst_supply_type'),
    placeOfSupplyState: varchar('place_of_supply_state', { length: 100 }),
    headerDiscountType: quotationDiscountTypeEnum('header_discount_type')
      .default('NONE')
      .notNull(),
    headerDiscountValue: numeric('header_discount_value', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    roundingStep: numeric('rounding_step', { precision: 10, scale: 4 })
      .default('0.0100')
      .notNull(),

    // Frozen calculated totals (numeric(18,4) prevents multiplication overflow on high-value orders)
    linesSubtotal: numeric('lines_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeToolingSubtotal: numeric('one_time_tooling_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeChargesSubtotal: numeric('one_time_charges_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    discountTotal: numeric('discount_total', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxableSubtotal: numeric('taxable_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    cgstTotal: numeric('cgst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstTotal: numeric('sgst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstTotal: numeric('igst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxTotal: numeric('tax_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    roundingAdjustment: numeric('rounding_adjustment', { precision: 10, scale: 4 })
      .default('0.0000')
      .notNull(),
    grandTotal: numeric('grand_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    calculationHash: varchar('calculation_hash', { length: 64 }),
    calculatedAt: timestamp('calculated_at', { withTimezone: true }),
    calculatedBy: uuid('calculated_by').references(() => users.id, { onDelete: 'set null' }),

    // Lifecycle & actor metadata
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalNotes: text('approval_notes'),
    rejectedBy: uuid('rejected_by').references(() => users.id, { onDelete: 'set null' }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    issuedBy: uuid('issued_by').references(() => users.id, { onDelete: 'set null' }),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    sentRecipientEmail: varchar('sent_recipient_email', { length: 255 }),
    sentRemarks: text('sent_remarks'),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    customerPoReference: varchar('customer_po_reference', { length: 120 }),
    customerAcceptanceDate: date('customer_acceptance_date'),
    acceptanceRemarks: text('acceptance_remarks'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
    supersededBy: uuid('superseded_by').references(() => users.id, { onDelete: 'set null' }),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    revisionReason: text('revision_reason'),
    internalNotes: text('internal_notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quotation_headers_num_rev_uq').on(
      table.quotationNumber,
      table.revisionNumber,
    ),
    uniqueIndex('quotation_headers_display_num_uq').on(table.displayNumber),
    unique('quotation_headers_id_customer_uq').on(table.id, table.customerId),
    unique('quotation_headers_id_cust_qnum_uq').on(
      table.id,
      table.customerId,
      table.quotationNumber,
    ),
    foreignKey({
      columns: [table.contactId, table.customerId],
      foreignColumns: [customerContacts.id, customerContacts.customerId],
      name: 'quotation_headers_contact_customer_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.supersedesQuotationId, table.customerId, table.quotationNumber],
      foreignColumns: [table.id, table.customerId, table.quotationNumber],
      name: 'quotation_headers_supersedes_identity_fk',
    }).onDelete('restrict'),
    index('quotation_headers_customer_idx').on(table.customerId),
    index('quotation_headers_status_idx').on(table.status),
    index('quotation_headers_number_idx').on(table.quotationNumber),
    index('quotation_headers_primary_rfq_idx').on(table.primaryRfqId),
    index('quotation_headers_created_at_idx').on(table.createdAt),
    check('quotation_headers_rev_chk', sql`${table.revisionNumber} >= 1`),
    check('quotation_headers_fx_chk', sql`${table.exchangeRateToInr} > 0`),
    check('quotation_headers_validity_chk', sql`${table.validityDays} > 0`),
    check('quotation_headers_rounding_step_chk', sql`${table.roundingStep} > 0`),
    check(
      'quotation_headers_valid_dates_chk',
      sql`${table.validUntil} IS NULL OR ${table.issueDate} IS NULL OR ${table.validUntil} >= ${table.issueDate}`,
    ),
    check(
      'quotation_headers_discount_chk',
      sql`${table.headerDiscountValue} >= 0 AND (${table.headerDiscountType} <> 'PERCENTAGE' OR ${table.headerDiscountValue} <= 100)`,
    ),
    check(
      'quotation_headers_totals_nonneg_chk',
      sql`${table.linesSubtotal} >= 0 AND ${table.oneTimeToolingSubtotal} >= 0 AND ${table.oneTimeChargesSubtotal} >= 0 AND ${table.discountTotal} >= 0 AND ${table.taxableSubtotal} >= 0 AND ${table.cgstTotal} >= 0 AND ${table.sgstTotal} >= 0 AND ${table.igstTotal} >= 0 AND ${table.taxTotal} >= 0 AND ${table.grandTotal} >= 0`,
    ),
    check(
      'quotation_headers_submitted_meta_chk',
      sql`${table.status} <> 'SUBMITTED_FOR_APPROVAL' OR ${table.submittedAt} IS NOT NULL`,
    ),
    check(
      'quotation_headers_approved_meta_chk',
      sql`${table.status} <> 'APPROVED' OR (${table.approvedAt} IS NOT NULL AND ${table.submittedAt} IS NOT NULL AND ${table.calculationHash} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_rejected_meta_chk',
      sql`${table.status} <> 'REJECTED' OR (${table.rejectedAt} IS NOT NULL AND ${table.rejectionReason} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_issued_meta_chk',
      sql`${table.status} <> 'ISSUED' OR (${table.issuedAt} IS NOT NULL AND ${table.issueDate} IS NOT NULL AND ${table.validUntil} IS NOT NULL AND ${table.calculationHash} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_sent_meta_chk',
      sql`${table.status} <> 'SENT' OR (${table.sentAt} IS NOT NULL AND ${table.issuedAt} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_accepted_meta_chk',
      sql`${table.status} <> 'ACCEPTED' OR (${table.acceptedAt} IS NOT NULL AND ${table.issuedAt} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_expired_meta_chk',
      sql`${table.status} <> 'EXPIRED' OR (${table.expiredAt} IS NOT NULL AND ${table.issuedAt} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_cancelled_meta_chk',
      sql`${table.status} <> 'CANCELLED' OR (${table.cancelledAt} IS NOT NULL AND ${table.cancellationReason} IS NOT NULL)`,
    ),
    check(
      'quotation_headers_superseded_meta_chk',
      sql`${table.status} <> 'SUPERSEDED' OR ${table.supersededAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Customer quotation lines anchored to RFQ Item, approved Costing sheet, quantity break, DFM review,
 * and drawing revision without any Product Master or Inventory dependency.
 */
export const quotationItems = pgTable(
  'quotation_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    costingQuantityBreakId: uuid('costing_quantity_break_id').references(
      () => costingQuantityBreaks.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    dfmReviewId: uuid('dfm_review_id')
      .notNull()
      .references(() => dfmReviews.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    drawingRevisionId: uuid('drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),

    // Frozen engineering & part snapshot
    lineNumber: integer('line_number').notNull(),
    customerPartNumber: varchar('customer_part_number', { length: 120 }).notNull(),
    partName: varchar('part_name', { length: 200 }).notNull(),
    frozenDescription: text('frozen_description'),
    drawingReference: varchar('drawing_reference', { length: 160 }),
    drawingRevisionCode: varchar('drawing_revision_code', { length: 32 }),
    uom: varchar('uom', { length: 30 }).notNull(),
    dfmNumber: varchar('dfm_number', { length: 40 }).notNull(),

    // Costing provenance
    sourceCostingNumber: varchar('source_costing_number', { length: 40 }).notNull(),
    sourceCostingVersion: integer('source_costing_version').notNull(),
    sourceReferenceQty: numeric('source_reference_qty', { precision: 14, scale: 3 }).notNull(),
    sourceCalculationHash: varchar('source_calculation_hash', { length: 64 }).notNull(),
    sourceFormulaVersion: varchar('source_formula_version', { length: 24 }).notNull(),
    sourceEngineVersion: varchar('source_engine_version', { length: 24 }).notNull(),
    sourceApprovedBy: uuid('source_approved_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    sourceApprovedAt: timestamp('source_approved_at', { withTimezone: true }).notNull(),

    // Commercial pricing values
    quotedQuantity: numeric('quoted_quantity', { precision: 14, scale: 3 }).notNull(),
    unitSellingPrice: numeric('unit_selling_price', { precision: 16, scale: 4 }).notNull(),
    lineDiscountPct: numeric('line_discount_pct', { precision: 7, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeToolingAmount: numeric('one_time_tooling_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeChargesAmount: numeric('one_time_charges_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 16 }),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    lineTotal: numeric('line_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    commercialNotes: text('commercial_notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quotation_items_quote_line_uq').on(table.quotationId, table.lineNumber),
    uniqueIndex('quotation_items_quote_rfq_item_uq').on(table.quotationId, table.rfqItemId),
    unique('quotation_items_id_quote_uq').on(table.id, table.quotationId),
    index('quotation_items_rfq_item_idx').on(table.rfqItemId),
    index('quotation_items_costing_sheet_idx').on(table.costingSheetId),
    foreignKey({
      columns: [table.rfqItemId, table.rfqId],
      foreignColumns: [rfqItems.id, rfqItems.rfqId],
      name: 'quotation_items_rfq_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.costingSheetId, table.rfqItemId],
      foreignColumns: [costingSheets.id, costingSheets.rfqItemId],
      name: 'quotation_items_costing_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.costingQuantityBreakId, table.costingSheetId],
      foreignColumns: [costingQuantityBreaks.id, costingQuantityBreaks.costingSheetId],
      name: 'quotation_items_costing_break_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.dfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
      name: 'quotation_items_dfm_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.drawingRevisionId, table.rfqItemId],
      foreignColumns: [
        engineeringDrawingRevisions.id,
        engineeringDrawingRevisions.rfqItemId,
      ],
      name: 'quotation_items_drawing_item_fk',
    }).onDelete('restrict'),
    check('quotation_items_line_num_chk', sql`${table.lineNumber} >= 1`),
    check('quotation_items_src_ver_chk', sql`${table.sourceCostingVersion} >= 1`),
    check('quotation_items_src_ref_qty_chk', sql`${table.sourceReferenceQty} > 0`),
    check('quotation_items_quoted_qty_chk', sql`${table.quotedQuantity} > 0`),
    check('quotation_items_unit_price_chk', sql`${table.unitSellingPrice} >= 0`),
    check(
      'quotation_items_disc_pct_chk',
      sql`${table.lineDiscountPct} >= 0 AND ${table.lineDiscountPct} <= 100`,
    ),
    check(
      'quotation_items_gst_pct_chk',
      sql`${table.gstRatePct} >= 0 AND ${table.gstRatePct} <= 100`,
    ),
    check(
      'quotation_items_amounts_nonneg_chk',
      sql`${table.oneTimeToolingAmount} >= 0 AND ${table.oneTimeChargesAmount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.lineTotal} >= 0`,
    ),
  ],
);

/**
 * Configurable commercial clause terms per quotation header (payment, delivery, warranty, etc.).
 */
export const quotationTerms = pgTable(
  'quotation_terms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    clauseOrder: integer('clause_order').notNull(),
    category: quotationTermCategoryEnum('category').notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quotation_terms_quote_order_uq').on(table.quotationId, table.clauseOrder),
    index('quotation_terms_quote_idx').on(table.quotationId),
    check('quotation_terms_order_chk', sql`${table.clauseOrder} >= 1`),
  ],
);

/**
 * Append-only authoritative quotation status transition & approval history timeline.
 * Application code restricts operations strictly to INSERT + SELECT.
 */
export const quotationStatusHistory = pgTable(
  'quotation_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    fromStatus: quotationStatusEnum('from_status'),
    toStatus: quotationStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    remarks: text('remarks'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    calculationHash: varchar('calculation_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_status_history_quote_time_idx').on(table.quotationId, table.createdAt),
    index('quotation_status_history_to_status_idx').on(table.toStatus),
  ],
);

/**
 * Binds customer-facing quotation PDFs and annexures stored in `documents` with RESTRICT protection.
 * At most one official issued PDF is allowed per quotation revision header.
 */
export const quotationDocuments = pgTable(
  'quotation_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentKind: quotationDocumentKindEnum('document_kind').notNull(),
    revisionNumber: integer('revision_number').notNull(),
    generatedAt: timestamp('generated_at', { withTimezone: true }).defaultNow().notNull(),
    generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
    isOfficialIssuedCopy: boolean('is_official_issued_copy').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quotation_docs_quote_doc_uq').on(table.quotationId, table.documentId),
    uniqueIndex('quotation_docs_official_pdf_uq')
      .on(table.quotationId, table.revisionNumber)
      .where(
        sql`${table.documentKind} = 'QUOTATION_PDF' AND ${table.isOfficialIssuedCopy} = true`,
      ),
    index('quotation_docs_quote_idx').on(table.quotationId),
    index('quotation_docs_document_idx').on(table.documentId),
    check('quotation_docs_rev_chk', sql`${table.revisionNumber} >= 1`),
  ],
);

export type QuotationHeaderRow = typeof quotationHeaders.$inferSelect;
export type NewQuotationHeaderRow = typeof quotationHeaders.$inferInsert;
export type QuotationItemRow = typeof quotationItems.$inferSelect;
export type NewQuotationItemRow = typeof quotationItems.$inferInsert;
export type QuotationTermRow = typeof quotationTerms.$inferSelect;
export type QuotationStatusHistoryRow = typeof quotationStatusHistory.$inferSelect;
export type QuotationDocumentRow = typeof quotationDocuments.$inferSelect;

/**
 * Normalized one-time charge components (Tooling/NRE and Other commercial charges) per quotation item.
 * Persists independent HSN/SAC codes, tax treatment, GST rates, header discount eligibility,
 * allocated header discount, taxable base, CGST/SGST/IGST breakdown, and final charge total.
 */
export const quotationItemCharges = pgTable(
  'quotation_item_charges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    quotationItemId: uuid('quotation_item_id')
      .notNull()
      .references(() => quotationItems.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    chargeOrder: integer('charge_order').notNull(),
    chargeCategory: quotationChargeCategoryEnum('charge_category').notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    amount: numeric('amount', { precision: 16, scale: 4 }).notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 16 }),
    taxTreatment: quotationTaxTreatmentEnum('tax_treatment').notNull(),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    discountEligible: boolean('discount_eligible').default(false).notNull(),
    allocatedHeaderDiscount: numeric('allocated_header_discount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    chargeTotal: numeric('charge_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quotation_item_charges_item_order_uq').on(
      table.quotationItemId,
      table.chargeOrder,
    ),
    index('quotation_item_charges_quote_idx').on(table.quotationId),
    index('quotation_item_charges_item_idx').on(table.quotationItemId),
    index('quotation_item_charges_cat_idx').on(table.quotationId, table.chargeCategory),
    foreignKey({
      columns: [table.quotationItemId, table.quotationId],
      foreignColumns: [quotationItems.id, quotationItems.quotationId],
      name: 'quotation_item_charges_item_quote_fk',
    }).onDelete('cascade'),
    check('quotation_item_charges_order_chk', sql`${table.chargeOrder} >= 1`),
    check(
      'quotation_item_charges_gst_pct_chk',
      sql`${table.gstRatePct} >= 0 AND ${table.gstRatePct} <= 100`,
    ),
    check(
      'quotation_item_charges_tax_treat_chk',
      sql`${table.taxTreatment} = 'TAXABLE' OR ${table.gstRatePct} = 0`,
    ),
    check(
      'quotation_item_charges_amounts_nonneg_chk',
      sql`${table.amount} >= 0 AND ${table.allocatedHeaderDiscount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.cgstAmount} >= 0 AND ${table.sgstAmount} >= 0 AND ${table.igstAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.chargeTotal} >= 0`,
    ),
    check(
      'quotation_item_charges_disc_bound_chk',
      sql`${table.allocatedHeaderDiscount} <= ${table.amount}`,
    ),
    check(
      'quotation_item_charges_gst_split_chk',
      sql`NOT (${table.cgstAmount} > 0 AND ${table.igstAmount} > 0) AND NOT (${table.sgstAmount} > 0 AND ${table.igstAmount} > 0)`,
    ),
  ],
);

export type QuotationItemChargeRow = typeof quotationItemCharges.$inferSelect;
export type NewQuotationItemChargeRow = typeof quotationItemCharges.$inferInsert;
