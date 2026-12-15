import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import {
  QUOTATION_FROZEN_HEADER_FIELDS,
  QuotationRepository,
  assertDraftHeaderPatchSafe,
  assertValidQuotationTransitionPatch,
  translateQuotationDbError,
  type QuotationStatus,
} from '../modules/quotations/index.js';
import { ApiError } from '../utils/ApiError.js';

const QUOTE_ID = '11111111-1111-4111-8111-111111111001';
const ITEM_ID = '22222222-2222-4222-8222-222222222001';
const RFQ_ID = '33333333-3333-4333-8333-333333333001';
const COSTING_ID = '44444444-4444-4444-8444-444444444001';
const DFM_ID = '55555555-5555-4555-8555-555555555001';
const USER_ID = '99999999-9999-4999-8999-999999999001';
const ORG_ID = '11111111-1111-4111-8111-111111111999';
const CUST_ID = '22222222-2222-4222-8222-222222222999';

function createMockParentStatusTx(
  statusById: Record<string, QuotationStatus>,
  onWrite: (tableOp: string) => void,
): DbExecutor {
  return {
    select() {
      const builder = {
        from() {
          return builder;
        },
        where() {
          return builder;
        },
        orderBy() {
          return builder;
        },
        for() {
          return builder;
        },
        then(resolve: (rows: unknown[]) => void) {
          resolve(
            Object.entries(statusById).map(([id, status]) => ({
              id,
              status,
            })),
          );
        },
      };
      return builder;
    },
    insert() {
      onWrite('insert');
      throw new Error('Should not execute DB insert when guard rejects');
    },
    update() {
      onWrite('update');
      throw new Error('Should not execute DB update when guard rejects');
    },
    delete() {
      onWrite('delete');
      throw new Error('Should not execute DB delete when guard rejects');
    },
  } as unknown as DbExecutor;
}

describe('Phase 2G.3.1 — Deletion Safety & Foreign Key Policies', () => {
  it('enforces ON DELETE restrict on all header-owned children while preserving DRAFT item->charge cascade', () => {
    const restrictedHeaderTables = [
      ['quotation_items', schema.quotationItems],
      ['quotation_item_charges', schema.quotationItemCharges],
      ['quotation_terms', schema.quotationTerms],
      ['quotation_status_history', schema.quotationStatusHistory],
      ['quotation_documents', schema.quotationDocuments],
    ] as const;

    for (const [tableName, table] of restrictedHeaderTables) {
      const cfg = getTableConfig(table);
      const headerFk = cfg.foreignKeys.find(
        (f) => f.reference().columns[0]?.name === 'quotation_id',
      );
      assert.ok(headerFk, `${tableName} must define FK on quotation_id`);
      assert.equal(
        headerFk.onDelete,
        'restrict',
        `${tableName}.quotation_id must use ON DELETE restrict to prevent header cascade-wipe`,
      );
    }

    // Verify canonical documents remain protected against accidental deletion
    const qDocsCfg = getTableConfig(schema.quotationDocuments);
    const docFk = qDocsCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'document_id');
    assert.equal(docFk?.onDelete, 'restrict');

    // Verify item->charge cleanup cascade remains intact for legitimate DRAFT replacements
    const chargesCfg = getTableConfig(schema.quotationItemCharges);
    const itemFk = chargesCfg.foreignKeys.find(
      (f) => f.getName() === 'quotation_item_charges_item_quote_fk',
    );
    assert.equal(itemFk?.onDelete, 'cascade');
  });

  it('exposes no deleteHeader, deleteStatusHistory, or deleteDocument methods on QuotationRepository and blocks non-DRAFT child deletion', async () => {
    const repo = new QuotationRepository();
    const repoRec = repo as unknown as Record<string, unknown>;
    assert.equal('deleteHeader' in repoRec, false);
    assert.equal('deleteStatusHistory' in repoRec, false);
    assert.equal('deleteQuotationDocument' in repoRec, false);

    for (const blockedStatus of [
      'SUBMITTED_FOR_APPROVAL',
      'APPROVED',
      'REJECTED',
      'ISSUED',
      'SENT',
      'ACCEPTED',
      'EXPIRED',
      'CANCELLED',
      'SUPERSEDED',
    ] as const) {
      const writes: string[] = [];
      const tx = createMockParentStatusTx({ [QUOTE_ID]: blockedStatus }, (op) => writes.push(op));

      await assert.rejects(
        () => repo.deleteItemsAndTermsForDraft(QUOTE_ID, tx),
        (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /status/.test(err.message),
        `Expected deleteItemsAndTermsForDraft to reject ${blockedStatus}`,
      );
      assert.equal(writes.length, 0, 'Guard must fail before any DELETE statement runs');
    }
  });
});

describe('Phase 2G.3.1 — Immutable Snapshot & Direct Repository Bypass Protections', () => {
  it('blocks direct repository createHeader in non-DRAFT status and blocks inserting items, charges, or terms into non-DRAFT quotations', async () => {
    const repo = new QuotationRepository();
    const writes: string[] = [];
    const txIssued = createMockParentStatusTx({ [QUOTE_ID]: 'ISSUED' }, (op) => writes.push(op));

    await assert.rejects(
      () =>
        repo.createHeader(
          {
            organizationId: ORG_ID,
            customerId: CUST_ID,
            contactId: null,
            primaryRfqId: RFQ_ID,
            quotationNumber: 'QT-2026-000001',
            revisionNumber: 1,
            displayNumber: 'QT-2026-000001 R01',
            supersedesQuotationId: null,
            status: 'ACCEPTED',
            customerNameSnapshot: 'Acme',
            customerGstinSnapshot: null,
            customerStateSnapshot: 'Gujarat',
            customerCountrySnapshot: 'India',
            billingAddressSnapshot: null,
            shippingAddressSnapshot: null,
            contactNameSnapshot: null,
            contactEmailSnapshot: null,
            contactPhoneSnapshot: null,
            issuerLegalNameSnapshot: 'Rollamo',
            issuerGstinSnapshot: null,
            issuerStateSnapshot: 'Gujarat',
            issuerCountrySnapshot: 'India',
            issuerAddressSnapshot: null,
            currencyCode: 'INR',
            exchangeRateToInr: '1.000000',
            validityDays: 30,
            taxRegime: 'GST',
            gstSupplyType: 'INTRA_STATE',
            placeOfSupplyState: 'Gujarat',
            headerDiscountType: 'NONE',
            headerDiscountValue: '0.0000',
            roundingStep: '0.0100',
            linesSubtotal: '100.0000',
            oneTimeToolingSubtotal: '0.0000',
            oneTimeChargesSubtotal: '0.0000',
            discountTotal: '0.0000',
            taxableSubtotal: '100.0000',
            cgstTotal: '9.0000',
            sgstTotal: '9.0000',
            igstTotal: '0.0000',
            taxTotal: '18.0000',
            roundingAdjustment: '0.0000',
            grandTotal: '118.0000',
            calculationHash: 'a'.repeat(64),
            calculatedAt: new Date(),
            calculatedBy: USER_ID,
            createdBy: USER_ID,
            updatedBy: USER_ID,
          },
          txIssued,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /DRAFT/.test(err.message),
    );

    await assert.rejects(
      () =>
        repo.createItems(
          [
            {
              quotationId: QUOTE_ID,
              rfqId: RFQ_ID,
              rfqItemId: ITEM_ID,
              costingSheetId: COSTING_ID,
              costingQuantityBreakId: null,
              dfmReviewId: DFM_ID,
              drawingRevisionId: null,
              lineNumber: 1,
              customerPartNumber: 'P1',
              partName: 'Part 1',
              frozenDescription: null,
              drawingReference: null,
              drawingRevisionCode: null,
              uom: 'NOS',
              dfmNumber: 'DFM-2026-000001',
              sourceCostingNumber: 'COST-2026-000001',
              sourceCostingVersion: 1,
              sourceReferenceQty: '10.000',
              sourceCalculationHash: 'b'.repeat(64),
              sourceFormulaVersion: '1.0.0',
              sourceEngineVersion: '2F.1.0',
              sourceApprovedBy: USER_ID,
              sourceApprovedAt: new Date(),
              quotedQuantity: '10.000',
              unitSellingPrice: '10.0000',
              lineDiscountPct: '0.0000',
              oneTimeToolingAmount: '0.0000',
              oneTimeChargesAmount: '0.0000',
              hsnSacCode: '87089900',
              gstRatePct: '18.0000',
              taxableAmount: '100.0000',
              taxAmount: '18.0000',
              lineTotal: '118.0000',
              commercialNotes: null,
            },
          ],
          txIssued,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        repo.createItemCharges(
          [
            {
              quotationId: QUOTE_ID,
              quotationItemId: ITEM_ID,
              chargeOrder: 1,
              chargeCategory: 'TOOLING',
              description: 'Die',
              amount: '1000.0000',
              hsnSacCode: '82073000',
              taxTreatment: 'TAXABLE',
              gstRatePct: '12.0000',
              discountEligible: false,
              allocatedHeaderDiscount: '0.0000',
              taxableAmount: '1000.0000',
              cgstAmount: '60.0000',
              sgstAmount: '60.0000',
              igstAmount: '0.0000',
              taxAmount: '120.0000',
              chargeTotal: '1120.0000',
            },
          ],
          txIssued,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    await assert.rejects(
      () =>
        repo.createTerms(
          [
            {
              quotationId: QUOTE_ID,
              clauseOrder: 1,
              category: 'PAYMENT',
              title: 'Terms',
              body: 'Net 30',
            },
          ],
          txIssued,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    assert.equal(writes.length, 0);
  });

  it('prevents smuggling status/lifecycle fields via updateDraftHeader and prevents smuggling frozen financial/snapshot columns via transitionHeaderStatus', async () => {
    const repo = new QuotationRepository();
    const writes: string[] = [];
    const tx = createMockParentStatusTx({ [QUOTE_ID]: 'ISSUED' }, (op) => writes.push(op));

    // updateDraftHeader rejects status/lifecycle field overrides
    assert.throws(
      () => assertDraftHeaderPatchSafe({ status: 'ACCEPTED' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () => repo.updateDraftHeader(QUOTE_ID, { status: 'ISSUED', grandTotal: '1.0000' }, tx),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // transitionHeaderStatus rejects smuggling ANY frozen snapshot or financial column
    for (const frozenCol of [
      'grandTotal',
      'calculationHash',
      'linesSubtotal',
      'cgstTotal',
      'sgstTotal',
      'igstTotal',
      'customerNameSnapshot',
      'issuerGstinSnapshot',
      'currencyCode',
      'taxRegime',
      'gstSupplyType',
      'headerDiscountValue',
    ]) {
      assert.ok(QUOTATION_FROZEN_HEADER_FIELDS.has(frozenCol));
      await assert.rejects(
        () =>
          repo.transitionHeaderStatus(
            QUOTE_ID,
            ['ISSUED'],
            { status: 'SENT', [frozenCol]: 'TAMPERED' } as never,
            tx,
          ),
        (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /frozen commercial snapshot/i.test(err.message),
      );
    }

    // Rejects forbidden state jumps even in direct repository calls
    assert.throws(
      () => assertValidQuotationTransitionPatch(['ACCEPTED'], { status: 'CANCELLED' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () => assertValidQuotationTransitionPatch(['SUPERSEDED'], { status: 'DRAFT' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.throws(
      () => assertValidQuotationTransitionPatch(['ISSUED'], { status: 'DRAFT' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    assert.equal(writes.length, 0);
  });

  it('translates PostgreSQL trigger P0001 and 23514 immutability exceptions into 409 Conflict', () => {
    assert.throws(
      () =>
        translateQuotationDbError({
          code: 'P0001',
          message: 'Quotation header in terminal status ACCEPTED is immutable',
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });
});

describe('Phase 2G.3.1 — Migration 0010 Trigger & Constraint DDL Integrity', () => {
  it('verifies 0010 journal, snapshot, ON DELETE restrict FK changes, and all database immutability triggers', async () => {
    const migrationsDir = path.resolve('src/database/migrations');
    const journal = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; tag: string }> };

    assert.ok(
      journal.entries.length >= 13,
      `Expected at least 13 migration journal entries through Phase 2P, found ${journal.entries.length}`,
    );
    journal.entries.forEach((entry, index) => {
      assert.equal(entry.idx, index, `Journal entry index mismatch at position ${index}`);
    });
    assert.equal(journal.entries[8]?.tag, '0008_phase2g_quotation_management');
    assert.equal(journal.entries[9]?.tag, '0009_phase2g_quotation_item_charges');
    assert.equal(journal.entries[10]?.tag, '0010_phase2g_quotation_immutability');
    assert.equal(journal.entries[11]?.tag, '0011_exotic_tarantula');
    assert.equal(journal.entries[12]?.tag, '0012_phase2p_sales_orders');

    const snap0010 = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/0010_snapshot.json'), 'utf8'),
    ) as { tables: Record<string, unknown> };
    assert.ok(snap0010.tables['public.quotation_headers']);

    const sql0010 = await fs.readFile(
      path.join(migrationsDir, '0010_phase2g_quotation_immutability.sql'),
      'utf8',
    );

    // Every child FK referencing quotation_headers(id) converted to ON DELETE restrict
    for (const childTable of [
      'quotation_documents',
      'quotation_item_charges',
      'quotation_items',
      'quotation_status_history',
      'quotation_terms',
    ]) {
      assert.match(
        sql0010,
        new RegExp(
          `ALTER TABLE "${childTable}" ADD CONSTRAINT "${childTable}_quotation_id_quotation_headers_id_fk" FOREIGN KEY \\("quotation_id"\\) REFERENCES "public"\\."quotation_headers"\\("id"\\) ON DELETE restrict ON UPDATE cascade;`,
        ),
      );
    }

    // All append-only & immutability triggers present
    for (const trgName of [
      'trg_guard_quotation_status_history_append_only',
      'trg_guard_quotation_header_immutability',
      'trg_guard_quotation_items_immutability',
      'trg_guard_quotation_item_charges_immutability',
      'trg_guard_quotation_terms_immutability',
      'trg_guard_quotation_documents_integrity',
    ]) {
      assert.match(sql0010, new RegExp(`CREATE TRIGGER "${trgName}"`));
    }

    // Trigger explicitly freezes ISSUED/SENT/EXPIRED dates & approvals and ACCEPTED/CANCELLED/SUPERSEDED rows
    assert.match(sql0010, /IF OLD\.status IN \('ACCEPTED', 'CANCELLED', 'SUPERSEDED'\)/);
    assert.match(sql0010, /IF OLD\.status IN \('ISSUED', 'SENT', 'EXPIRED'\)/);
    assert.match(sql0010, /NEW\.status IN \('SENT', 'ACCEPTED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED'\)/);
    assert.match(sql0010, /quotation_status_history is append-only/);
  });
});
