import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import {
  createDocumentSequenceService,
  DEFAULT_DOCUMENT_SEQUENCES,
} from '../modules/document-sequences/documentSequence.service.js';

describe('Phase 2A Commercial schema tables, enums, and relations', () => {
  it('defines all 9 Commercial & Document tables and Drizzle relations', () => {
    const tables = [
      ['customers', schema.customers],
      ['customer_contacts', schema.customerContacts],
      ['enquiries', schema.enquiries],
      ['rfqs', schema.rfqs],
      ['rfq_items', schema.rfqItems],
      ['commercial_activities', schema.commercialActivities],
      ['commercial_followups', schema.commercialFollowups],
      ['documents', schema.documents],
      ['commercial_document_links', schema.commercialDocumentLinks],
    ] as const;

    for (const [expectedName, table] of tables) {
      const cfg = getTableConfig(table);
      assert.equal(cfg.name, expectedName);
      assert.ok(cfg.columns.some((c) => c.name === 'id' && c.primary));
    }

    assert.ok(schema.customersRelations);
    assert.ok(schema.customerContactsRelations);
    assert.ok(schema.enquiriesRelations);
    assert.ok(schema.rfqsRelations);
    assert.ok(schema.rfqItemsRelations);
    assert.ok(schema.commercialActivitiesRelations);
    assert.ok(schema.commercialFollowupsRelations);
    assert.ok(schema.documentsRelations);
    assert.ok(schema.commercialDocumentLinksRelations);
  });

  it('defines all 8 Commercial enums accurately and keeps notificationCategoryEnum unchanged', () => {
    assert.deepEqual(schema.customerTypeEnum.enumValues, ['PROSPECT', 'ACTIVE_CUSTOMER']);
    assert.deepEqual(schema.enquirySourceEnum.enumValues, [
      'EMAIL',
      'PHONE',
      'WEBSITE',
      'EXHIBITION',
      'REFERRAL',
      'DIRECT',
      'OTHER',
    ]);
    assert.deepEqual(schema.enquiryPriorityEnum.enumValues, ['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
    assert.deepEqual(schema.enquiryStatusEnum.enumValues, [
      'NEW',
      'IN_REVIEW',
      'RFQ_CREATED',
      'DFM_PENDING',
      'COSTING_PENDING',
      'QUOTED',
      'WON',
      'LOST',
      'CLOSED',
      'CANCELLED',
    ]);
    assert.deepEqual(schema.rfqStatusEnum.enumValues, [
      'DRAFT',
      'RECEIVED',
      'UNDER_REVIEW',
      'FEASIBILITY_PENDING',
      'COSTING_READY',
      'QUOTED',
      'CLOSED',
      'CANCELLED',
    ]);
    assert.deepEqual(schema.rfqItemStatusEnum.enumValues, [
      'PENDING_REVIEW',
      'DFM_IN_PROGRESS',
      'DFM_APPROVED',
      'COSTED',
      'QUOTED',
      'CANCELLED',
    ]);
    assert.deepEqual(schema.commercialActivityTypeEnum.enumValues, [
      'CALL',
      'EMAIL',
      'MEETING',
      'NOTE',
      'STATUS_CHANGE',
    ]);
    assert.deepEqual(schema.followUpStatusEnum.enumValues, ['PENDING', 'COMPLETED', 'CANCELLED']);
    assert.deepEqual(schema.notificationCategoryEnum.enumValues, ['ADMIN', 'SECURITY', 'SYSTEM']);
  });
});

describe('Phase 2A Data integrity constraints & delete protections', () => {
  it('enforces customer code uniqueness, credit check, and single active primary contact per customer', () => {
    const custCfg = getTableConfig(schema.customers);
    const codeIdx = custCfg.indexes.find((i) => i.config.name === 'customers_code_lower_uq');
    assert.equal(codeIdx?.config.unique, true);
    assert.ok(custCfg.checks.some((c) => c.name === 'customers_credit_days_chk'));

    const contactCfg = getTableConfig(schema.customerContacts);
    const primaryIdx = contactCfg.indexes.find(
      (i) => i.config.name === 'customer_contacts_primary_active_uq',
    );
    assert.equal(primaryIdx?.config.unique, true);
    assert.ok(primaryIdx?.config.where);

    const custFk = contactCfg.foreignKeys.find(
      (fk) => fk.reference().columns[0]?.name === 'customer_id',
    );
    assert.equal(custFk?.onDelete, 'restrict');
  });

  it('enforces enquiry/RFQ uniqueness, non-cascading FKs, closure/deadline checks, and line-item bounds', () => {
    const enqCfg = getTableConfig(schema.enquiries);
    assert.ok(enqCfg.uniqueConstraints.some((u) => u.name === 'enquiries_enquiry_number_uq'));
    assert.ok(enqCfg.checks.some((c) => c.name === 'enquiries_closure_consistency_chk'));
    assert.equal(
      enqCfg.foreignKeys.find((fk) => fk.reference().columns[0]?.name === 'customer_id')?.onDelete,
      'restrict',
    );

    const rfqCfg = getTableConfig(schema.rfqs);
    assert.ok(rfqCfg.uniqueConstraints.some((u) => u.name === 'rfqs_rfq_number_uq'));
    assert.ok(rfqCfg.checks.some((c) => c.name === 'rfqs_deadline_after_date_chk'));
    const enqIdCol = rfqCfg.columns.find((c) => c.name === 'enquiry_id');
    assert.equal(enqIdCol?.notNull, false); // Supports standalone customer RFQs
    assert.equal(
      rfqCfg.foreignKeys.find((fk) => fk.getName() === 'rfqs_enquiry_customer_fk')?.onDelete,
      'restrict',
    );
    assert.ok(rfqCfg.indexes.some((i) => i.config.name === 'rfqs_contact_id_idx'));

    const itemCfg = getTableConfig(schema.rfqItems);
    assert.ok(itemCfg.uniqueConstraints.some((u) => u.name === 'rfq_items_rfq_line_uq'));
    assert.ok(itemCfg.checks.some((c) => c.name === 'rfq_items_line_number_chk'));
    assert.ok(itemCfg.checks.some((c) => c.name === 'rfq_items_quantity_pos_chk'));
    assert.ok(itemCfg.checks.some((c) => c.name === 'rfq_items_target_price_chk'));
    assert.equal(
      itemCfg.foreignKeys.find((fk) => fk.reference().columns[0]?.name === 'rfq_id')?.onDelete,
      'restrict',
    );
  });

  it('enforces explicit single-owner document referential integrity and checksum/size checks', () => {
    const docCfg = getTableConfig(schema.documents);
    assert.ok(docCfg.uniqueConstraints.some((u) => u.name === 'documents_storage_key_uq'));
    assert.ok(docCfg.checks.some((c) => c.name === 'documents_file_size_pos_chk'));
    assert.ok(docCfg.checks.some((c) => c.name === 'documents_sha256_hex_chk'));

    const linkCfg = getTableConfig(schema.commercialDocumentLinks);
    assert.ok(linkCfg.checks.some((c) => c.name === 'commercial_document_links_single_owner_chk'));
    for (const idxName of [
      'commercial_doc_links_doc_customer_uq',
      'commercial_doc_links_doc_enquiry_uq',
      'commercial_doc_links_doc_rfq_uq',
      'commercial_doc_links_doc_rfq_item_uq',
    ]) {
      const idx = linkCfg.indexes.find((i) => i.config.name === idxName);
      assert.equal(idx?.config.unique, true);
      assert.ok(idx?.config.where);
    }
    assert.equal(linkCfg.foreignKeys.length, 6);
  });
});

describe('Phase 2A Commercial RBAC extensions & RFQ document numbering', () => {
  it('maintains unique valid permission keys and non-overlapping commercial role mappings', () => {
    const allKeys = INITIAL_PERMISSIONS.map((p) => p.key);
    assert.equal(new Set(allKeys).size, allKeys.length);
    for (const key of allKeys) {
      assert.match(key, /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$/);
    }

    for (const expectedKey of [
      'enquiries.records.assign',
      'enquiries.records.close',
      'enquiries.followups.read',
      'enquiries.followups.manage',
      'rfqs.records.read',
      'rfqs.records.create',
      'rfqs.records.update',
      'rfqs.records.manage',
    ]) {
      assert.ok(allKeys.includes(expectedKey), `Missing key ${expectedKey}`);
    }

    const roleByCode = new Map(INITIAL_ROLES.map((r) => [r.code, r]));
    const salesDirector = roleByCode.get('SALES_DIRECTOR');
    assert.ok(salesDirector && Array.isArray(salesDirector.permissionKeys));
    for (const required of [
      'crm.customers.read',
      'enquiries.records.assign',
      'enquiries.records.close',
      'enquiries.followups.manage',
      'rfqs.records.create',
      'rfqs.records.manage',
      'documents.files.upload',
    ]) {
      assert.ok((salesDirector.permissionKeys as readonly string[]).includes(required));
    }

    for (const roleCode of ['PRODUCTION_MANAGER', 'QUALITY_HEAD', 'FINANCE_MANAGER']) {
      const role = roleByCode.get(roleCode);
      assert.ok(role && Array.isArray(role.permissionKeys));
      assert.ok((role.permissionKeys as readonly string[]).includes('rfqs.records.read'));
    }
  });

  it('configures RFQ in DEFAULT_DOCUMENT_SEQUENCES and allocates RFQ numbers transactionally', async () => {
    const rfqDef = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === 'RFQ');
    assert.deepEqual(rfqDef, {
      documentType: 'RFQ',
      prefix: 'RFQ',
      padding: 6,
      resetCycle: 'CALENDAR_YEAR',
    });

    const mockTx = {} as DatabaseTransaction;
    let advancedNext: number | null = null;
    const seqService = createDocumentSequenceService({
      now: () => new Date('2026-12-11T00:00:00Z'),
      runInTransaction: async (fn) => fn(mockTx),
      sequenceRepo: {
        async list() {
          return [];
        },
        async findByType() {
          return null;
        },
        async findByTypeForUpdate() {
          return {
            id: 'seq-rfq',
            documentType: 'RFQ',
            prefix: 'RFQ',
            padding: 6,
            resetCycle: 'CALENDAR_YEAR',
            currentPeriod: '2026',
            nextNumber: 1,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        },
        async upsert() {
          throw new Error('unused');
        },
        async advanceSequence(_id, period, nextNumber) {
          advancedNext = nextNumber;
          return {
            id: 'seq-rfq',
            documentType: 'RFQ',
            prefix: 'RFQ',
            padding: 6,
            resetCycle: 'CALENDAR_YEAR',
            currentPeriod: period,
            nextNumber,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        },
      },
    });

    const allocated = await seqService.allocateNextNumber('RFQ');
    assert.equal(allocated.documentNumber, 'RFQ-2026-000001');
    assert.equal(allocated.sequenceNumber, 1);
    assert.equal(allocated.period, '2026');
    assert.equal(advancedNext, 2);
  });
});

describe('Phase 2A.1 Schema & SQL constraint closure (schema-level; no live PostgreSQL writes)', () => {
  const migrationSql = fs.readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../database/migrations/0003_phase2a_commercial_foundation.sql',
    ),
    'utf8',
  );

  // Mirrors PostgreSQL num_nonnulls(VARIADIC "any") = 1
  function checkNumNonnullsEq1(enquiryId: string | null, rfqId: string | null): boolean {
    const count = (enquiryId !== null ? 1 : 0) + (rfqId !== null ? 1 : 0);
    return count === 1;
  }

  // Mirrors PostgreSQL MATCH SIMPLE composite FK (colA, colB) -> parent(id, customerId)
  function checkCompositeFkMatchSimple(
    fkPair: readonly [string | null, string],
    parentPairs: ReadonlyArray<readonly [string, string]>,
  ): boolean {
    if (fkPair[0] === null) {
      return true;
    }
    return parentPairs.some(([id, customerId]) => id === fkPair[0] && customerId === fkPair[1]);
  }

  function checkFollowupCompletion(params: {
    status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
    completedAt: Date | null;
    completedByUserId: string | null;
  }): boolean {
    if (params.status === 'COMPLETED') {
      return params.completedAt !== null;
    }
    return params.completedAt === null && params.completedByUserId === null;
  }

  it('enforces num_nonnulls(enquiry_id, rfq_id) = 1 on commercial_activities in Drizzle, SQL, and constraint semantics', () => {
    const cfg = getTableConfig(schema.commercialActivities);
    assert.ok(cfg.checks.some((c) => c.name === 'commercial_activities_target_chk'));
    assert.match(
      migrationSql,
      /CONSTRAINT "commercial_activities_target_chk" CHECK \(num_nonnulls\("commercial_activities"\."enquiry_id", "commercial_activities"\."rfq_id"\) = 1\)/,
    );

    // Neither target -> rejected
    assert.equal(checkNumNonnullsEq1(null, null), false);
    // Both targets -> rejected
    assert.equal(checkNumNonnullsEq1('enq-1', 'rfq-1'), false);
    // Exactly one target -> accepted
    assert.equal(checkNumNonnullsEq1('enq-1', null), true);
    assert.equal(checkNumNonnullsEq1(null, 'rfq-1'), true);
  });

  it('enforces num_nonnulls(enquiry_id, rfq_id) = 1 and completion metadata consistency on commercial_followups', () => {
    const cfg = getTableConfig(schema.commercialFollowups);
    assert.ok(cfg.checks.some((c) => c.name === 'commercial_followups_target_chk'));
    assert.ok(cfg.checks.some((c) => c.name === 'commercial_followups_completion_chk'));
    assert.ok(cfg.indexes.some((i) => i.config.name === 'commercial_followups_status_due_idx'));

    assert.match(
      migrationSql,
      /CONSTRAINT "commercial_followups_target_chk" CHECK \(num_nonnulls\("commercial_followups"\."enquiry_id", "commercial_followups"\."rfq_id"\) = 1\)/,
    );
    assert.match(
      migrationSql,
      /CONSTRAINT "commercial_followups_completion_chk" CHECK \(\(\("commercial_followups"\."status" = 'COMPLETED' AND "commercial_followups"\."completed_at" IS NOT NULL\) OR \("commercial_followups"\."status" <> 'COMPLETED' AND "commercial_followups"\."completed_at" IS NULL AND "commercial_followups"\."completed_by_user_id" IS NULL\)\)\)/,
    );

    // Neither / both / single target cases
    assert.equal(checkNumNonnullsEq1(null, null), false);
    assert.equal(checkNumNonnullsEq1('enq-1', 'rfq-1'), false);
    assert.equal(checkNumNonnullsEq1('enq-1', null), true);
    assert.equal(checkNumNonnullsEq1(null, 'rfq-1'), true);

    // Completion status invariants (PENDING / COMPLETED / CANCELLED)
    assert.equal(
      checkFollowupCompletion({ status: 'PENDING', completedAt: null, completedByUserId: null }),
      true,
    );
    assert.equal(
      checkFollowupCompletion({
        status: 'PENDING',
        completedAt: new Date(),
        completedByUserId: null,
      }),
      false,
    );
    assert.equal(
      checkFollowupCompletion({
        status: 'PENDING',
        completedAt: null,
        completedByUserId: 'user-1',
      }),
      false,
    );
    assert.equal(
      checkFollowupCompletion({ status: 'COMPLETED', completedAt: null, completedByUserId: null }),
      false,
    );
    assert.equal(
      checkFollowupCompletion({
        status: 'COMPLETED',
        completedAt: new Date(),
        completedByUserId: 'user-1',
      }),
      true,
    );
    // completed_by_user_id remains nullable for ON DELETE SET NULL on users
    assert.equal(
      checkFollowupCompletion({
        status: 'COMPLETED',
        completedAt: new Date(),
        completedByUserId: null,
      }),
      true,
    );
    assert.equal(
      checkFollowupCompletion({ status: 'CANCELLED', completedAt: null, completedByUserId: null }),
      true,
    );
    assert.equal(
      checkFollowupCompletion({
        status: 'CANCELLED',
        completedAt: null,
        completedByUserId: 'user-1',
      }),
      false,
    );
    assert.equal(
      checkFollowupCompletion({
        status: 'CANCELLED',
        completedAt: new Date(),
        completedByUserId: 'user-1',
      }),
      false,
    );
  });

  it('enforces composite contact/customer FK on enquiries and rfqs while keeping contact optional', () => {
    const contactCfg = getTableConfig(schema.customerContacts);
    assert.ok(contactCfg.uniqueConstraints.some((u) => u.name === 'customer_contacts_id_customer_uq'));

    const enqCfg = getTableConfig(schema.enquiries);
    const enqContactCol = enqCfg.columns.find((c) => c.name === 'contact_id');
    assert.equal(enqContactCol?.notNull, false);

    const enqContactFk = enqCfg.foreignKeys.find(
      (fk) => fk.getName() === 'enquiries_contact_customer_fk',
    );
    assert.ok(enqContactFk);
    assert.equal(enqContactFk.onDelete, 'restrict');
    assert.equal(enqContactFk.onUpdate, 'cascade');
    assert.deepEqual(
      enqContactFk.reference().columns.map((c) => c.name),
      ['contact_id', 'customer_id'],
    );
    assert.deepEqual(
      enqContactFk.reference().foreignColumns.map((c) => c.name),
      ['id', 'customer_id'],
    );

    const rfqCfg = getTableConfig(schema.rfqs);
    const rfqContactFk = rfqCfg.foreignKeys.find(
      (fk) => fk.getName() === 'rfqs_contact_customer_fk',
    );
    assert.ok(rfqContactFk);
    assert.deepEqual(
      rfqContactFk.reference().columns.map((c) => c.name),
      ['contact_id', 'customer_id'],
    );

    assert.match(
      migrationSql,
      /CONSTRAINT "customer_contacts_id_customer_uq" UNIQUE\("id","customer_id"\)/,
    );
    assert.match(
      migrationSql,
      /ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_contact_customer_fk" FOREIGN KEY \("contact_id","customer_id"\) REFERENCES "public"\."customer_contacts"\("id","customer_id"\) ON DELETE restrict ON UPDATE cascade;/,
    );
    assert.match(
      migrationSql,
      /ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_contact_customer_fk" FOREIGN KEY \("contact_id","customer_id"\) REFERENCES "public"\."customer_contacts"\("id","customer_id"\) ON DELETE restrict ON UPDATE cascade;/,
    );

    const contacts: ReadonlyArray<readonly [string, string]> = [
      ['contact-custA', 'cust-A'],
      ['contact-custB', 'cust-B'],
    ];

    // Enquiry with contact from another customer -> rejected
    assert.equal(checkCompositeFkMatchSimple(['contact-custB', 'cust-A'], contacts), false);
    // Enquiry without contact -> valid (optional contact preserved via MATCH SIMPLE)
    assert.equal(checkCompositeFkMatchSimple([null, 'cust-A'], contacts), true);
    // Enquiry with contact from same customer -> valid
    assert.equal(checkCompositeFkMatchSimple(['contact-custA', 'cust-A'], contacts), true);
  });

  it('enforces composite enquiry/customer FK on rfqs while allowing standalone RFQs', () => {
    const enqCfg = getTableConfig(schema.enquiries);
    assert.ok(enqCfg.uniqueConstraints.some((u) => u.name === 'enquiries_id_customer_uq'));

    const rfqCfg = getTableConfig(schema.rfqs);
    const rfqEnquiryFk = rfqCfg.foreignKeys.find(
      (fk) => fk.getName() === 'rfqs_enquiry_customer_fk',
    );
    assert.ok(rfqEnquiryFk);
    assert.equal(rfqEnquiryFk.onDelete, 'restrict');
    assert.equal(rfqEnquiryFk.onUpdate, 'cascade');
    assert.deepEqual(
      rfqEnquiryFk.reference().columns.map((c) => c.name),
      ['enquiry_id', 'customer_id'],
    );
    assert.deepEqual(
      rfqEnquiryFk.reference().foreignColumns.map((c) => c.name),
      ['id', 'customer_id'],
    );

    assert.match(
      migrationSql,
      /CONSTRAINT "enquiries_id_customer_uq" UNIQUE\("id","customer_id"\)/,
    );
    assert.match(
      migrationSql,
      /ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_enquiry_customer_fk" FOREIGN KEY \("enquiry_id","customer_id"\) REFERENCES "public"\."enquiries"\("id","customer_id"\) ON DELETE restrict ON UPDATE cascade;/,
    );

    const enquiriesList: ReadonlyArray<readonly [string, string]> = [
      ['enq-custA', 'cust-A'],
      ['enq-custB', 'cust-B'],
    ];

    // RFQ linked to an enquiry from another customer -> rejected
    assert.equal(checkCompositeFkMatchSimple(['enq-custB', 'cust-A'], enquiriesList), false);
    // Valid standalone RFQ (enquiry_id = NULL) -> accepted via MATCH SIMPLE
    assert.equal(checkCompositeFkMatchSimple([null, 'cust-A'], enquiriesList), true);
    // Valid RFQ + enquiry belonging to the same customer -> accepted
    assert.equal(checkCompositeFkMatchSimple(['enq-custA', 'cust-A'], enquiriesList), true);
  });

  it('enforces enquiries_closure_consistency_chk across all open and terminal statuses', () => {
    const enqCfg = getTableConfig(schema.enquiries);
    assert.ok(enqCfg.checks.some((c) => c.name === 'enquiries_closure_consistency_chk'));
    assert.match(
      migrationSql,
      /CONSTRAINT "enquiries_closure_consistency_chk" CHECK \(\(\("enquiries"\."status" IN \('WON', 'LOST', 'CLOSED', 'CANCELLED'\) AND "enquiries"\."closed_at" IS NOT NULL\) OR \("enquiries"\."status" NOT IN \('WON', 'LOST', 'CLOSED', 'CANCELLED'\) AND "enquiries"\."closed_at" IS NULL AND "enquiries"\."closed_by_user_id" IS NULL\)\)\)/,
    );

    const terminalStatuses = ['WON', 'LOST', 'CLOSED', 'CANCELLED'] as const;
    const openStatuses = schema.enquiryStatusEnum.enumValues.filter(
      (s): s is Exclude<(typeof schema.enquiryStatusEnum.enumValues)[number], (typeof terminalStatuses)[number]> =>
        !(terminalStatuses as readonly string[]).includes(s),
    );
    assert.deepEqual(openStatuses, [
      'NEW',
      'IN_REVIEW',
      'RFQ_CREATED',
      'DFM_PENDING',
      'COSTING_PENDING',
      'QUOTED',
    ]);

    function checkEnquiryClosure(params: {
      status: (typeof schema.enquiryStatusEnum.enumValues)[number];
      closedAt: Date | null;
      closedByUserId: string | null;
    }): boolean {
      if ((terminalStatuses as readonly string[]).includes(params.status)) {
        return params.closedAt !== null;
      }
      return params.closedAt === null && params.closedByUserId === null;
    }

    for (const status of openStatuses) {
      assert.equal(checkEnquiryClosure({ status, closedAt: null, closedByUserId: null }), true);
      assert.equal(
        checkEnquiryClosure({ status, closedAt: new Date(), closedByUserId: null }),
        false,
      );
      assert.equal(
        checkEnquiryClosure({ status, closedAt: null, closedByUserId: 'user-1' }),
        false,
      );
      assert.equal(
        checkEnquiryClosure({ status, closedAt: new Date(), closedByUserId: 'user-1' }),
        false,
      );
    }

    for (const status of terminalStatuses) {
      assert.equal(checkEnquiryClosure({ status, closedAt: null, closedByUserId: null }), false);
      assert.equal(
        checkEnquiryClosure({ status, closedAt: null, closedByUserId: 'user-1' }),
        false,
      );
      assert.equal(
        checkEnquiryClosure({ status, closedAt: new Date(), closedByUserId: 'user-1' }),
        true,
      );
      // closed_by_user_id remains nullable for ON DELETE SET NULL on users
      assert.equal(
        checkEnquiryClosure({ status, closedAt: new Date(), closedByUserId: null }),
        true,
      );
    }
  });

  it('enforces 64-char lowercase hexadecimal SHA-256 checksum constraint in documents migration SQL', () => {
    assert.match(
      migrationSql,
      /CONSTRAINT "documents_sha256_hex_chk" CHECK \("documents"\."sha256_checksum" ~ '\^\[0-9a-f\]\{64\}\$'\)/,
    );
    const shaRegex = /^[0-9a-f]{64}$/;
    assert.equal(shaRegex.test('a'.repeat(64)), true);
    assert.equal(shaRegex.test(' '.repeat(64)), false);
    assert.equal(shaRegex.test('g'.repeat(64)), false);
    assert.equal(shaRegex.test('A'.repeat(64)), false);
    assert.equal(shaRegex.test('a'.repeat(63)), false);
  });
});

describe('Phase 2D.1 Enquiry-to-RFQ Cardinality Guard (schema-level; no live PostgreSQL writes)', () => {
  const migration0004Path = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../database/migrations/0005_phase2d_enquiry_rfq_conversion_guard.sql',
  );
  const snapshot0004Path = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../database/migrations/meta/0005_snapshot.json',
  );
  const journalPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../database/migrations/meta/_journal.json',
  );

  it('defines partial unique index rfqs_enquiry_id_active_uq on Drizzle rfqs schema', () => {
    const rfqCfg = getTableConfig(schema.rfqs);
    const activeUqIdx = rfqCfg.indexes.find(
      (i) => i.config.name === 'rfqs_enquiry_id_active_uq',
    );
    assert.ok(activeUqIdx, 'rfqs_enquiry_id_active_uq index must exist on schema.rfqs');
    assert.equal(activeUqIdx.config.unique, true);
    assert.equal(activeUqIdx.config.columns.length, 1);
    assert.equal((activeUqIdx.config.columns[0] as { name?: string })?.name, 'enquiry_id');
    assert.ok(activeUqIdx.config.where, 'Partial index WHERE predicate must be configured');

    // Original non-unique lookup index remains intact alongside partial unique index
    const lookupIdx = rfqCfg.indexes.find((i) => i.config.name === 'rfqs_enquiry_id_idx');
    assert.ok(lookupIdx);
    assert.equal(lookupIdx.config.unique, false);
  });

  it('generates additive 0004 migration containing only the intended partial unique index and matching journal/snapshot', () => {
    const sql0004 = fs.readFileSync(migration0004Path, 'utf8').trim();
    assert.equal(
      sql0004,
      'CREATE UNIQUE INDEX "rfqs_enquiry_id_active_uq" ON "rfqs" USING btree ("enquiry_id") WHERE "rfqs"."enquiry_id" IS NOT NULL AND "rfqs"."status" <> \'CANCELLED\';',
    );
    assert.equal(/\b(ALTER|DROP|CREATE TABLE|INSERT|UPDATE|DELETE)\b/i.test(sql0004), false);

    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      entries: Array<{ idx: number; tag: string }>;
    };
    const entry4 = journal.entries.find((e) => e.idx === 5);
    assert.ok(entry4);
    assert.equal(entry4.tag, '0005_phase2d_enquiry_rfq_conversion_guard');

    const snapshot0004 = JSON.parse(fs.readFileSync(snapshot0004Path, 'utf8')) as {
      tables: Record<
        string,
        {
          indexes: Record<
            string,
            { name: string; isUnique: boolean; columns: Array<{ expression: string }>; where?: string }
          >;
        }
      >;
    };
    const snapIdx = snapshot0004.tables['public.rfqs']?.indexes['rfqs_enquiry_id_active_uq'];
    assert.ok(snapIdx);
    assert.equal(snapIdx.isUnique, true);
    assert.equal(snapIdx.columns[0]?.expression, 'enquiry_id');
    assert.match(snapIdx.where ?? '', /enquiry_id.*IS NOT NULL/i);
    assert.match(snapIdx.where ?? '', /status.*<>.*'CANCELLED'/i);
  });

  it('models partial-unique predicate semantics allowing standalone NULLs and CANCELLED replacements while blocking duplicate active RFQs', () => {
    type RfqStatus = (typeof schema.rfqStatusEnum.enumValues)[number];
    function acceptsRfqInsert(
      existing: ReadonlyArray<{ enquiryId: string | null; status: RfqStatus }>,
      candidate: { enquiryId: string | null; status: RfqStatus },
    ): boolean {
      if (candidate.enquiryId === null || candidate.status === 'CANCELLED') {
        return true;
      }
      return !existing.some(
        (row) => row.enquiryId === candidate.enquiryId && row.status !== 'CANCELLED',
      );
    }

    const baseRows: Array<{ enquiryId: string | null; status: RfqStatus }> = [
      { enquiryId: null, status: 'DRAFT' },
      { enquiryId: 'enq-1', status: 'CANCELLED' },
    ];

    // Multiple standalone RFQs (enquiry_id IS NULL) permitted
    assert.equal(acceptsRfqInsert(baseRows, { enquiryId: null, status: 'RECEIVED' }), true);
    assert.equal(acceptsRfqInsert(baseRows, { enquiryId: null, status: 'QUOTED' }), true);

    // Prior CANCELLED RFQ does not block replacement RFQ on enq-1
    assert.equal(acceptsRfqInsert(baseRows, { enquiryId: 'enq-1', status: 'RECEIVED' }), true);

    const withActiveEnq1 = [...baseRows, { enquiryId: 'enq-1', status: 'RECEIVED' as const }];
    // Second non-cancelled RFQ on same enquiry is blocked for every non-CANCELLED status
    for (const status of schema.rfqStatusEnum.enumValues) {
      const expected = status === 'CANCELLED';
      assert.equal(
        acceptsRfqInsert(withActiveEnq1, { enquiryId: 'enq-1', status }),
        expected,
        `Expected acceptsRfqInsert=${expected} for status ${status}`,
      );
    }
  });
});
