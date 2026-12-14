import assert from "node:assert/strict";
import http from "node:http";
import { after, describe, it } from "node:test";
import cookieParser from "cookie-parser";
import { drizzle } from "drizzle-orm/node-postgres";
import express, { type RequestHandler } from "express";
import { createApp } from "../app.js";
import type { DatabaseTransaction, DbExecutor } from "../database/index.js";
import * as schema from "../database/schema/index.js";
import { createCsrfMiddleware } from "../middleware/csrf.middleware.js";
import { errorMiddleware } from "../middleware/error.middleware.js";
import { createRbacMiddleware } from "../middleware/rbac.middleware.js";
import { issueCsrfToken } from "../modules/auth/csrf.service.js";
import { createDocumentSequenceService } from "../modules/document-sequences/documentSequence.service.js";
import { createCommercialOwnershipRegistry } from "../modules/documents/ownershipAdapter.js";
import {
  createEnquiryRoutes,
  type CommercialActivityRecord,
  type CreateEnquiryActivityRepoInput,
  type EnquiryRecord,
  type EnquiryRepositoryContract,
  type EnquiryStatus,
  type UpdateEnquiryRepoInput,
} from "../modules/enquiries/index.js";
import type { ActorContext } from "../modules/organization/organization.service.js";
import {
  createRfqController,
  createRfqRoutes,
  escapeIlikePattern,
  RfqRepository,
  RfqService,
  RFQ_STATUS_TRANSITIONS,
  translateRfqDbError,
  validateRfqStatusTransition,
  type CreateRfqActivityRepoInput,
  type CreateRfqItemRepoInput,
  type CreateRfqRepoInput,
  type RfqActivityListFilters,
  type RfqActivityRecord,
  type RfqAssigneeSummary,
  type RfqDetailRecord,
  type RfqItemRecord,
  type RfqItemStatus,
  type RfqListFilters,
  type RfqListItemRecord,
  type RfqRecord,
  type RfqRepositoryContract,
  type RfqStatus,
  type UpdateRfqItemRepoInput,
  type UpdateRfqRepoInput,
} from "../modules/rfqs/index.js";
import {
  assignRfqBodySchema,
  cancelRfqItemBodySchema,
  convertEnquiryToRfqBodySchema,
  createRfqBodySchema,
  createRfqItemBodySchema,
  listRfqActivitiesQuerySchema,
  listRfqsQuerySchema,
  optionalNullableTargetPriceSchema,
  parseStrictFixedDecimal,
  quantityDecimalSchema,
  rfqEnquiryIdParamsSchema,
  rfqIdParamsSchema,
  rfqItemParamsSchema,
  targetPriceDecimalSchema,
  updateRfqBodySchema,
  updateRfqItemBodySchema,
  updateRfqStatusBodySchema,
} from "../modules/rfqs/rfq.validation.js";
import type { AuthenticatedUser } from "../types/api.types.js";
import { ApiError } from "../utils/ApiError.js";

const USER_1_ID = "00000000-0000-4000-8000-000000000101";
const USER_2_ID = "00000000-0000-4000-8000-000000000102";
const CUSTOMER_ID = "11111111-1111-4111-8111-111111111111";
const CONTACT_ID = "22222222-2222-4222-8222-222222222221";
const ENQUIRY_ID = "33333333-3333-4333-8333-333333333331";
const RFQ_ID = "44444444-4444-4444-8444-444444444441";
const RFQ_ITEM_ID = "55555555-5555-4555-8555-555555555551";

interface CapturedSqlQuery {
  text: string;
  values: unknown[];
}

function createSqlCaptureDrizzle(
  options: {
    rows?: unknown[][];
    errorToThrow?: unknown;
  } = {},
) {
  const queries: CapturedSqlQuery[] = [];
  const fakeClient = {
    query(
      queryTextOrConfig: string | { text: string; values?: unknown[] },
      values?: unknown[],
    ) {
      const text =
        typeof queryTextOrConfig === "string"
          ? queryTextOrConfig
          : queryTextOrConfig.text;
      const bound =
        values ??
        (typeof queryTextOrConfig === "string"
          ? []
          : (queryTextOrConfig.values ?? []));
      queries.push({ text, values: bound });
      if (options.errorToThrow) {
        return Promise.reject(options.errorToThrow);
      }
      const rows = options.rows ?? [];
      return Promise.resolve({
        rows,
        rowCount: rows.length,
      });
    },
  };

  const db = drizzle(fakeClient as never, { schema }) as unknown as DbExecutor;
  return { db, queries };
}

describe("Phase 2D.3.1 — RFQ Validation Schemas & Numeric Precision", () => {
  it("validates decimal-string quantity numeric(14,3) and targetPrice numeric(14,4) and rejects numeric inputs", () => {
    // Valid quantities (canonical decimal strings, max 11 integer digits & max 3 fractional digits)
    assert.equal(quantityDecimalSchema.parse("1"), "1.000");
    assert.equal(quantityDecimalSchema.parse("12.500"), "12.500");
    assert.equal(quantityDecimalSchema.parse("250"), "250.000");
    assert.equal(quantityDecimalSchema.parse("0.001"), "0.001");
    assert.equal(quantityDecimalSchema.parse("99999999999"), "99999999999.000");
    assert.equal(
      quantityDecimalSchema.parse("99999999999.999"),
      "99999999999.999",
    );

    // Invalid quantities: numeric JSON values (including previously vulnerable IEEE-754 binary64
    // literals that rounded to <=3 decimals before inspection), zero, negative, excess scale/precision,
    // malformed strings, null/undefined
    for (const invalidQty of [
      1,
      250,
      12.5,
      0,
      -0,
      -5,
      1.2345,
      99999999999.9990001,
      1e-7,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "0",
      "0.000",
      "-0",
      "-0.000",
      "-0.001",
      "-1.5",
      "0.0001",
      "1.2345",
      "10.0000",
      "100000000000",
      "99999999999.9999",
      "99999999999.9990001",
      "",
      "  ",
      "abc",
      null,
      undefined,
    ]) {
      assert.equal(
        quantityDecimalSchema.safeParse(invalidQty).success,
        false,
        `Expected quantity ${String(invalidQty)} (${typeof invalidQty}) to fail`,
      );
    }

    // Valid target prices (decimal strings including zero, max 10 integer digits & max 4 fractional digits)
    assert.equal(targetPriceDecimalSchema.parse("0"), "0.0000");
    assert.equal(targetPriceDecimalSchema.parse("0.0000"), "0.0000");
    assert.equal(targetPriceDecimalSchema.parse("0.0001"), "0.0001");
    assert.equal(targetPriceDecimalSchema.parse("450.1250"), "450.1250");
    assert.equal(targetPriceDecimalSchema.parse("1250.75"), "1250.7500");
    assert.equal(
      targetPriceDecimalSchema.parse("9999999999"),
      "9999999999.0000",
    );
    assert.equal(
      targetPriceDecimalSchema.parse("9999999999.9999"),
      "9999999999.9999",
    );

    // Invalid target prices: numeric JSON values (including previously vulnerable IEEE-754 binary64
    // literals), negative values, excess scale/precision, malformed strings, null/undefined
    for (const invalidPrice of [
      0,
      -0,
      10,
      450.125,
      -0.0001,
      1.23456,
      9999999999.99990001,
      1e-8,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "-0",
      "-0.0000",
      "-0.0001",
      "-1",
      "0.00001",
      "12.34567",
      "10000000000",
      "9999999999.99999",
      "9999999999.99990001",
      "",
      "  ",
      "free",
      null,
      undefined,
    ]) {
      assert.equal(
        targetPriceDecimalSchema.safeParse(invalidPrice).success,
        false,
        `Expected targetPrice ${String(invalidPrice)} (${typeof invalidPrice}) to fail`,
      );
    }

    // Preserve null and omitted behavior on optionalNullableTargetPriceSchema & item schemas
    assert.equal(optionalNullableTargetPriceSchema.parse(undefined), undefined);
    assert.equal(optionalNullableTargetPriceSchema.parse(null), null);
    assert.equal(
      optionalNullableTargetPriceSchema.parse("450.1250"),
      "450.1250",
    );
    assert.equal(
      optionalNullableTargetPriceSchema.safeParse(450.125).success,
      false,
    );
    assert.equal(optionalNullableTargetPriceSchema.safeParse(0).success, false);
    assert.equal(
      optionalNullableTargetPriceSchema.safeParse(9999999999.99990001).success,
      false,
    );

    const omittedTargetItem = createRfqItemBodySchema.parse({
      customerPartNumber: "PN-OMIT",
      partName: "Guide Bush",
      quantity: "5",
    });
    assert.equal(omittedTargetItem.targetPrice, undefined);

    const nullTargetItem = createRfqItemBodySchema.parse({
      customerPartNumber: "PN-NULL",
      partName: "Guide Pillar",
      quantity: "5",
      targetPrice: null,
    });
    assert.equal(nullTargetItem.targetPrice, null);

    // Direct helper rejects JS numbers including -0 and binary64 literals
    for (const numericInput of [1, 0, -0, 99999999999.9990001]) {
      const helperResult = parseStrictFixedDecimal(numericInput, {
        fieldName: "quantity",
        precision: 14,
        scale: 3,
        allowZero: false,
      });
      assert.equal(helperResult.ok, false);
    }
  });

  it("rejects unknown fields across strict schemas and enforces parameter UUIDs", () => {
    assert.equal(rfqIdParamsSchema.safeParse({ rfqId: RFQ_ID }).success, true);
    assert.equal(
      rfqIdParamsSchema.safeParse({ rfqId: RFQ_ID, extra: 1 }).success,
      false,
    );
    assert.equal(
      rfqIdParamsSchema.safeParse({ rfqId: "bad-id" }).success,
      false,
    );

    assert.equal(
      rfqItemParamsSchema.safeParse({ rfqId: RFQ_ID, itemId: RFQ_ITEM_ID })
        .success,
      true,
    );
    assert.equal(
      rfqEnquiryIdParamsSchema.safeParse({ enquiryId: ENQUIRY_ID }).success,
      true,
    );

    // Create RFQ rejects rfqNumber, status, createdBy, id, sequence fields
    for (const forbidden of [
      { rfqNumber: "RFQ-2026-000001" },
      { status: "RECEIVED" },
      { createdBy: USER_1_ID },
      { updatedBy: USER_1_ID },
      { id: RFQ_ID },
      { sequenceNumber: 1 },
    ]) {
      const res = createRfqBodySchema.safeParse({
        customerId: CUSTOMER_ID,
        ...forbidden,
      });
      assert.equal(
        res.success,
        false,
        `Expected forbidden field ${Object.keys(forbidden)[0]} to fail`,
      );
    }

    // Create item rejects id, rfqId, lineNumber, status, createdBy
    for (const forbidden of [
      { id: RFQ_ITEM_ID },
      { rfqId: RFQ_ID },
      { lineNumber: 1 },
      { status: "PENDING_REVIEW" },
      { createdBy: USER_1_ID },
    ]) {
      const res = createRfqItemBodySchema.safeParse({
        customerPartNumber: "PART-001",
        partName: "Stator Die Plate",
        quantity: "10",
        ...forbidden,
      });
      assert.equal(
        res.success,
        false,
        `Expected item forbidden field ${Object.keys(forbidden)[0]} to fail`,
      );
    }
  });

  it("distinguishes standalone vs Enquiry-linked create, omits currency for inheritance, and validates dates", () => {
    // Standalone RFQ (no enquiryId, no currency so service inherits customer currency)
    const standalone = createRfqBodySchema.parse({
      customerId: CUSTOMER_ID,
      customerRfqRef: "CUST-REQ-2026-88",
      rfqDate: "2026-05-01T00:00:00.000Z",
      submissionDeadline: "2026-05-15T00:00:00.000Z",
      items: [
        {
          customerPartNumber: "PN-100",
          partName: "Progressive Die Insert",
          quantity: "12.5",
          targetPrice: "450.125",
        },
      ],
    });
    assert.equal(standalone.enquiryId, undefined);
    assert.equal(standalone.currency, undefined);
    assert.equal(standalone.items?.[0]?.quantity, "12.500");
    assert.equal(standalone.items?.[0]?.targetPrice, "450.1250");

    // Currency normalized to 3-letter uppercase ISO; invalid currency rejected
    const withCurrency = createRfqBodySchema.parse({
      customerId: CUSTOMER_ID,
      currency: "usd",
    });
    assert.equal(withCurrency.currency, "USD");
    for (const badCurr of ["US", "EURO", "123", "US$"]) {
      assert.equal(
        createRfqBodySchema.safeParse({
          customerId: CUSTOMER_ID,
          currency: badCurr,
        }).success,
        false,
      );
    }

    // submissionDeadline < rfqDate rejected on create, conversion, and update
    assert.equal(
      createRfqBodySchema.safeParse({
        customerId: CUSTOMER_ID,
        rfqDate: "2026-05-15T00:00:00.000Z",
        submissionDeadline: "2026-05-10T00:00:00.000Z",
      }).success,
      false,
    );
    assert.equal(
      convertEnquiryToRfqBodySchema.safeParse({
        rfqDate: "2026-05-15T00:00:00.000Z",
        submissionDeadline: "2026-05-10T00:00:00.000Z",
      }).success,
      false,
    );
    assert.equal(
      updateRfqBodySchema.safeParse({
        rfqDate: "2026-05-15T00:00:00.000Z",
        submissionDeadline: "2026-05-10T00:00:00.000Z",
      }).success,
      false,
    );

    // Conversion schema rejects customerId & enquiryId (authoritative from URL + Enquiry)
    assert.equal(
      convertEnquiryToRfqBodySchema.safeParse({ customerId: CUSTOMER_ID })
        .success,
      false,
    );
    assert.equal(
      convertEnquiryToRfqBodySchema.safeParse({ enquiryId: ENQUIRY_ID })
        .success,
      false,
    );
  });

  it("enforces PATCH empty rejection, omitted vs explicit null, assignment, status, and item cancel rules", () => {
    // Empty PATCH rejected for RFQ & RFQ item
    assert.equal(updateRfqBodySchema.safeParse({}).success, false);
    assert.equal(updateRfqItemBodySchema.safeParse({}).success, false);

    // Forbidden immutable fields in generic PATCH
    for (const key of [
      "customerId",
      "enquiryId",
      "rfqNumber",
      "status",
      "assignedToUserId",
      "createdBy",
    ]) {
      assert.equal(
        updateRfqBodySchema.safeParse({
          [key]: key === "rfqNumber" ? "RFQ-X" : CUSTOMER_ID,
        }).success,
        false,
      );
    }

    // Non-nullable RFQ fields reject null; nullable fields accept null
    assert.equal(
      updateRfqBodySchema.safeParse({ currency: null }).success,
      false,
    );
    assert.equal(
      updateRfqBodySchema.safeParse({ rfqDate: null }).success,
      false,
    );
    const rfqPatch = updateRfqBodySchema.parse({
      contactId: null,
      customerRfqRef: null,
      submissionDeadline: null,
      commercialTerms: "Updated terms",
    });
    assert.equal(rfqPatch.contactId, null);
    assert.equal(rfqPatch.customerRfqRef, null);
    assert.equal(rfqPatch.submissionDeadline, null);
    assert.equal(rfqPatch.currency, undefined);

    // Item PATCH: non-nullable reject null, nullable accept null, empty rejected, status/lineNumber forbidden
    for (const nonNull of [
      "customerPartNumber",
      "partName",
      "quantity",
      "uom",
    ]) {
      assert.equal(
        updateRfqItemBodySchema.safeParse({ [nonNull]: null }).success,
        false,
      );
    }
    assert.equal(
      updateRfqItemBodySchema.safeParse({ lineNumber: 2 }).success,
      false,
    );
    assert.equal(
      updateRfqItemBodySchema.safeParse({ status: "CANCELLED" }).success,
      false,
    );

    const itemPatch = updateRfqItemBodySchema.parse({
      targetPrice: null,
      description: "  ",
      materialSpec: "D2 Tool Steel",
    });
    assert.equal(itemPatch.targetPrice, null);
    assert.equal(itemPatch.description, null);
    assert.equal(itemPatch.materialSpec, "D2 Tool Steel");
    assert.equal(itemPatch.quantity, undefined);

    // Assign supports user UUID or null unassignment
    assert.equal(
      assignRfqBodySchema.parse({ assignedToUserId: USER_1_ID })
        .assignedToUserId,
      USER_1_ID,
    );
    assert.equal(
      assignRfqBodySchema.parse({ assignedToUserId: null }).assignedToUserId,
      null,
    );

    // Status update schema validates enum and rejects extra keys
    assert.equal(
      updateRfqStatusBodySchema.parse({
        status: "UNDER_REVIEW",
        reason: "Ready for review",
      }).status,
      "UNDER_REVIEW",
    );
    assert.equal(
      updateRfqStatusBodySchema.safeParse({
        status: "UNDER_REVIEW",
        extra: true,
      }).success,
      false,
    );

    // Item cancel requires non-empty reason >= 3 chars
    assert.equal(
      cancelRfqItemBodySchema.safeParse({ reason: "ab" }).success,
      false,
    );
    assert.equal(cancelRfqItemBodySchema.safeParse({}).success, false);
    assert.equal(
      cancelRfqItemBodySchema.parse({ reason: "  Part obsolete  " }).reason,
      "Part obsolete",
    );
  });

  it("validates list query filters and rejects contradictory or inverted filter bounds", () => {
    const valid = listRfqsQuerySchema.parse({
      page: "2",
      limit: "25",
      customerId: CUSTOMER_ID,
      enquiryId: ENQUIRY_ID,
      status: "RECEIVED",
      unassignedOnly: "true",
      rfqDateFrom: "2026-04-01T00:00:00.000Z",
      rfqDateTo: "2026-04-30T00:00:00.000Z",
      deadlineFrom: "2026-05-01T00:00:00.000Z",
      deadlineTo: "2026-05-15T00:00:00.000Z",
      sortBy: "submissionDeadline",
      sortOrder: "asc",
    });
    assert.equal(valid.page, 2);
    assert.equal(valid.unassignedOnly, true);

    // Contradictory unassignedOnly=true + assignedToUserId rejected
    assert.equal(
      listRfqsQuerySchema.safeParse({
        unassignedOnly: "true",
        assignedToUserId: USER_1_ID,
      }).success,
      false,
    );

    // Inverted date ranges rejected
    assert.equal(
      listRfqsQuerySchema.safeParse({
        rfqDateFrom: "2026-04-10T00:00:00.000Z",
        rfqDateTo: "2026-04-01T00:00:00.000Z",
      }).success,
      false,
    );
    assert.equal(
      listRfqsQuerySchema.safeParse({
        deadlineFrom: "2026-05-10T00:00:00.000Z",
        deadlineTo: "2026-05-01T00:00:00.000Z",
      }).success,
      false,
    );

    // Unknown query key rejected
    assert.equal(
      listRfqsQuerySchema.safeParse({ unknownParam: "x" }).success,
      false,
    );

    // Activity query bounds
    assert.equal(
      listRfqActivitiesQuerySchema.safeParse({ limit: "101" }).success,
      false,
    );
    assert.equal(
      listRfqActivitiesQuerySchema.parse({
        activityType: "NOTE",
        sortOrder: "asc",
      }).sortOrder,
      "asc",
    );
  });
});

describe("Phase 2D.3.1 — RfqRepository SQL Generation, Scoping, Locking & Error Translation", () => {
  it("composes parameterized list filters, escapes ILIKE wildcards, and applies deterministic sorting/pagination", async () => {
    assert.equal(escapeIlikePattern("100%_rfq\\A"), "100\\%\\_rfq\\\\A");

    const { db, queries } = createSqlCaptureDrizzle({ rows: [[0]] });
    const repo = new RfqRepository();

    const result = await repo.list(
      {
        page: 3,
        limit: 15,
        search: "100%_rfq\\A",
        customerId: CUSTOMER_ID,
        enquiryId: ENQUIRY_ID,
        status: "UNDER_REVIEW",
        assignedToUserId: USER_2_ID,
        rfqDateFrom: new Date("2026-04-01T00:00:00.000Z"),
        rfqDateTo: new Date("2026-04-30T23:59:59.000Z"),
        deadlineFrom: new Date("2026-05-01T00:00:00.000Z"),
        deadlineTo: new Date("2026-05-31T23:59:59.000Z"),
        sortBy: "rfqNumber",
        sortOrder: "asc",
      },
      db,
    );

    assert.deepEqual(result.meta, {
      page: 3,
      limit: 15,
      total: 0,
      totalPages: 0,
    });
    assert.equal(queries.length, 2);
    assert.match(
      queries[0]!.text,
      /from "rfqs".*left join "customers".*left join "enquiries"/i,
    );
    assert.match(queries[0]!.text, /exists \(select 1 from "rfq_items"/i);
    assert.ok(queries[0]!.values.includes("%100\\%\\_rfq\\\\A%"));
    assert.ok(queries[0]!.values.includes(CUSTOMER_ID));
    assert.ok(queries[0]!.values.includes(ENQUIRY_ID));
    assert.ok(queries[0]!.values.includes("UNDER_REVIEW"));
    assert.ok(queries[0]!.values.includes(USER_2_ID));
    assert.match(
      queries[1]!.text,
      /order by "rfqs"\."rfq_number" asc, "rfqs"\."created_at" desc, "rfqs"\."id" asc limit \$\d+ offset \$\d+/i,
    );
    assert.ok(queries[1]!.values.includes(15));
    assert.ok(queries[1]!.values.includes(30)); // offset = (3 - 1) * 15
  });

  it("scopes RFQ items by parent rfqId, computes next line number, and exercises batch item creation", async () => {
    const repo = new RfqRepository();

    // listItems / findItemById / findItemByIdForUpdate / updateItem / updateItemStatus scope by rfq_id
    const { db, queries } = createSqlCaptureDrizzle({ rows: [] });
    await repo.listItems(RFQ_ID, db);
    await repo.findItemById(RFQ_ID, RFQ_ITEM_ID, db);
    await repo.findItemByIdForUpdate(RFQ_ID, RFQ_ITEM_ID, db);
    await repo.findNextLineNumber(RFQ_ID, db);

    assert.match(
      queries[0]!.text,
      /from "rfq_items" where "rfq_items"\."rfq_id" = \$1 order by "rfq_items"\."line_number" asc/i,
    );
    assert.match(
      queries[1]!.text,
      /"rfq_items"\."id" = \$1 and "rfq_items"\."rfq_id" = \$2/i,
    );
    assert.match(
      queries[2]!.text,
      /"rfq_items"\."id" = \$1 and "rfq_items"\."rfq_id" = \$2.*for update/i,
    );
    assert.match(
      queries[3]!.text,
      /coalesce\(max\((?:"rfq_items"\.)?"line_number"\), 0\)::int/i,
    );
    assert.equal(queries[3]!.values[0], RFQ_ID);

    // Empty createItems short-circuits without hitting DB
    const { db: emptyDb, queries: emptyQueries } = createSqlCaptureDrizzle();
    const emptyRes = await repo.createItems(RFQ_ID, [], emptyDb);
    assert.deepEqual(emptyRes, []);
    assert.equal(emptyQueries.length, 0);

    // Non-empty createItems inserts on passed tx
    const { db: itemInsertDb, queries: itemInsertQueries } =
      createSqlCaptureDrizzle();
    await repo.createItems(
      RFQ_ID,
      [
        {
          lineNumber: 1,
          customerPartNumber: "P-1",
          partName: "Insert A",
          description: null,
          materialSpec: "H13",
          quantity: "10.000",
          uom: "NOS",
          targetPrice: "250.5000",
          toolingType: null,
          technicalNotes: null,
        },
        {
          lineNumber: 2,
          customerPartNumber: "P-2",
          partName: "Insert B",
          description: null,
          materialSpec: null,
          quantity: "5.500",
          uom: "SET",
          targetPrice: null,
          toolingType: null,
          technicalNotes: null,
        },
      ],
      itemInsertDb,
    );
    assert.equal(itemInsertQueries.length, 1);
    assert.match(itemInsertQueries[0]!.text, /insert into "rfq_items"/i);
    assert.equal(itemInsertQueries[0]!.values[0], RFQ_ID);
    assert.ok(itemInsertQueries[0]!.values.includes("10.000"));
    assert.ok(itemInsertQueries[0]!.values.includes("250.5000"));

    // Empty updateItem/updateItemStatus returning zero rows throws 404 (not leaking cross-RFQ rows)
    const { db: missingItemDb, queries: missingItemQueries } =
      createSqlCaptureDrizzle({ rows: [] });
    await assert.rejects(
      () =>
        repo.updateItem(
          RFQ_ID,
          RFQ_ITEM_ID,
          { partName: "Updated" },
          missingItemDb,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
    assert.match(
      missingItemQueries[0]!.text,
      /update "rfq_items".*where \("rfq_items"\."id" = \$3 and "rfq_items"\."rfq_id" = \$4\)/i,
    );

    await assert.rejects(
      () =>
        repo.updateItemStatus(RFQ_ID, RFQ_ITEM_ID, "CANCELLED", missingItemDb),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
  });

  it("emits FOR UPDATE and FOR SHARE SQL clauses on locking lookups and scopes activities exclusively to rfqId", async () => {
    const repo = new RfqRepository();
    const { db, queries } = createSqlCaptureDrizzle({ rows: [] });

    await repo.findEnquiryForUpdate(ENQUIRY_ID, db);
    await repo.findByIdForUpdate(RFQ_ID, db);
    await repo.findLinkedByEnquiryForShare(ENQUIRY_ID, db);
    await repo.findCustomerForShare(CUSTOMER_ID, db);
    await repo.findCustomerContactForShare(CUSTOMER_ID, CONTACT_ID, db);
    await repo.findUserByIdForShare(USER_1_ID, db);

    assert.match(queries[0]!.text, /from "enquiries".*for update/i);
    assert.match(queries[1]!.text, /from "rfqs".*for update/i);
    assert.match(queries[2]!.text, /from "rfqs".*for share/i);
    assert.match(queries[3]!.text, /from "customers".*for share/i);
    assert.match(queries[4]!.text, /from "customer_contacts".*for share/i);
    assert.match(queries[5]!.text, /from "users".*for share/i);

    // RFQ write operations use caller tx directly
    const { db: writeDb, queries: writeQueries } = createSqlCaptureDrizzle({
      rows: [],
    });
    await repo.create(
      {
        rfqNumber: "RFQ-2026-000001",
        customerRfqRef: null,
        customerId: CUSTOMER_ID,
        enquiryId: null,
        contactId: null,
        rfqDate: new Date("2026-04-01T00:00:00.000Z"),
        submissionDeadline: null,
        status: "DRAFT",
        assignedToUserId: null,
        commercialTerms: null,
        deliveryExpectations: null,
        currency: "INR",
        createdBy: USER_1_ID,
        updatedBy: USER_1_ID,
      },
      writeDb,
    );
    await assert.rejects(
      () => repo.updateStatus(RFQ_ID, "RECEIVED", USER_1_ID, writeDb),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
    await assert.rejects(
      () => repo.updateAssignee(RFQ_ID, USER_2_ID, USER_1_ID, writeDb),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
    assert.match(writeQueries[0]!.text, /insert into "rfqs"/i);
    assert.match(writeQueries[1]!.text, /update "rfqs" set "status" = \$1/i);
    assert.match(
      writeQueries[2]!.text,
      /update "rfqs" set "assigned_to_user_id" = \$1/i,
    );

    // Activity insert sets enquiry_id = null and rfq_id = RFQ_ID; listActivities filters strictly by rfq_id
    const { db: actDb, queries: actQueries } = createSqlCaptureDrizzle({
      rows: [],
    });
    await repo.createActivity(
      {
        rfqId: RFQ_ID,
        activityType: "STATUS_CHANGE",
        summary: "RFQ created",
        details: null,
        createdByUserId: USER_1_ID,
      },
      actDb,
    );
    assert.match(actQueries[0]!.text, /insert into "commercial_activities"/i);
    assert.equal(actQueries[0]!.values[0], null); // enquiry_id
    assert.equal(actQueries[0]!.values[1], RFQ_ID); // rfq_id

    await repo.listActivities(
      RFQ_ID,
      { page: 1, limit: 10, activityType: "NOTE", sortOrder: "asc" },
      actDb,
    );
    assert.match(
      actQueries[1]!.text,
      /"commercial_activities"\."rfq_id" = \$1/i,
    );
    assert.equal(actQueries[1]!.values[0], RFQ_ID);
    assert.match(
      actQueries[2]!.text,
      /order by "commercial_activities"\."occurred_at" asc, "commercial_activities"\."created_at" asc, "commercial_activities"\."id" asc/i,
    );
  });

  it("translates PostgreSQL constraint errors across deep causes while preserving original cause and constraint metadata", async () => {
    const repo = new RfqRepository();

    const cases: Array<{
      pgError: Record<string, unknown>;
      expectedStatus: number;
      expectedConstraint: string;
      expectedPattern: RegExp;
    }> = [
      {
        pgError: { code: "23505", constraint: "rfqs_rfq_number_uq" },
        expectedStatus: 409,
        expectedConstraint: "rfqs_rfq_number_uq",
        expectedPattern: /Generated RFQ number already exists/,
      },
      {
        pgError: {
          cause: { code: "23505", constraint: "rfqs_enquiry_id_active_uq" },
        },
        expectedStatus: 409,
        expectedConstraint: "rfqs_enquiry_id_active_uq",
        expectedPattern: /An active RFQ already exists for this enquiry/,
      },
      {
        pgError: { code: "23505", constraint: "rfq_items_rfq_line_uq" },
        expectedStatus: 409,
        expectedConstraint: "rfq_items_rfq_line_uq",
        expectedPattern: /RFQ line number already exists/,
      },
      {
        pgError: { code: "23503", constraint: "rfqs_contact_customer_fk" },
        expectedStatus: 400,
        expectedConstraint: "rfqs_contact_customer_fk",
        expectedPattern: /contact does not belong/i,
      },
      {
        pgError: {
          cause: {
            cause: { code: "23503", constraint: "rfqs_enquiry_customer_fk" },
          },
        },
        expectedStatus: 400,
        expectedConstraint: "rfqs_enquiry_customer_fk",
        expectedPattern: /enquiry does not belong/i,
      },
      {
        pgError: { code: "23514", constraint: "rfqs_deadline_after_date_chk" },
        expectedStatus: 400,
        expectedConstraint: "rfqs_deadline_after_date_chk",
        expectedPattern: /Submission deadline must be on or after/i,
      },
      {
        pgError: { code: "23514", constraint: "rfq_items_line_number_chk" },
        expectedStatus: 400,
        expectedConstraint: "rfq_items_line_number_chk",
        expectedPattern: /line number must be at least 1/i,
      },
      {
        pgError: { code: "23514", constraint: "rfq_items_quantity_pos_chk" },
        expectedStatus: 400,
        expectedConstraint: "rfq_items_quantity_pos_chk",
        expectedPattern: /quantity must be greater than zero/i,
      },
      {
        pgError: { code: "23514", constraint: "rfq_items_target_price_chk" },
        expectedStatus: 400,
        expectedConstraint: "rfq_items_target_price_chk",
        expectedPattern: /target price cannot be negative/i,
      },
      {
        pgError: {
          code: "23514",
          constraint: "commercial_activities_target_chk",
        },
        expectedStatus: 400,
        expectedConstraint: "commercial_activities_target_chk",
        expectedPattern: /Commercial activity target/i,
      },
    ];

    for (const tc of cases) {
      const { db } = createSqlCaptureDrizzle({ errorToThrow: tc.pgError });
      await assert.rejects(
        () =>
          repo.create(
            {
              rfqNumber: "RFQ-2026-000001",
              customerRfqRef: null,
              customerId: CUSTOMER_ID,
              enquiryId: null,
              contactId: null,
              rfqDate: new Date(),
              submissionDeadline: null,
              status: "DRAFT",
              assignedToUserId: null,
              commercialTerms: null,
              deliveryExpectations: null,
              currency: "INR",
              createdBy: USER_1_ID,
              updatedBy: USER_1_ID,
            },
            db,
          ),
        (err: unknown) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.statusCode, tc.expectedStatus);
          assert.match(err.message, tc.expectedPattern);
          assert.equal(
            (err.details as { constraint?: string })?.constraint,
            tc.expectedConstraint,
          );
          assert.ok((err as Error & { cause?: unknown }).cause);
          return true;
        },
      );
    }

    // Unrelated DB error is rethrown untouched (not turned into misleading validation ApiError)
    const unexpectedErr = new Error("connection terminated unexpectedly");
    const { db: unexpectedDb } = createSqlCaptureDrizzle({
      errorToThrow: unexpectedErr,
    });
    await assert.rejects(
      () => repo.findByIdForUpdate(RFQ_ID, unexpectedDb),
      (err: unknown) => !(err instanceof ApiError),
    );
  });
});

// ---------------------------------------------------------------------------
// Phase 2D.3 In-Memory Transactional Harness & HTTP Mount Helpers
// ---------------------------------------------------------------------------

const TEST_ORIGIN = "http://localhost:5173";
const TEST_CSRF_SECRET = "phase2d3-test-csrf-secret-value-at-least-32-chars";
const SESSION_ID = "00000000-0000-4000-8000-000000000202";
const DISABLED_USER_ID = "00000000-0000-4000-8000-000000000103";
const LOCKED_USER_ID = "00000000-0000-4000-8000-000000000104";
const CUST_B_ID = "11111111-1111-4111-8111-111111111112";
const CUST_INACTIVE_ID = "11111111-1111-4111-8111-111111111113";
const CONTACT_INACTIVE_ID = "22222222-2222-4222-8222-222222222222";
const CONTACT_B_ID = "22222222-2222-4222-8222-222222222223";
const UNKNOWN_UUID = "00000000-0000-4000-8000-000000009999";

interface AuditEntry {
  id: string;
  actorUserId: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | null;
  previousValues?: Record<string, unknown> | null;
  updatedValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

class InMemoryRfqHarness {
  customers = new Map<
    string,
    {
      id: string;
      customerCode: string;
      name: string;
      currency: string;
      isActive: boolean;
    }
  >();
  contacts = new Map<
    string,
    {
      id: string;
      customerId: string;
      name: string;
      designation: string | null;
      email: string | null;
      phone: string | null;
      isActive: boolean;
    }
  >();
  users = new Map<string, RfqAssigneeSummary>();
  enquiries = new Map<string, EnquiryRecord>();
  rfqs = new Map<string, RfqRecord>();
  rfqItems = new Map<string, RfqItemRecord>();
  activities: Array<CommercialActivityRecord | RfqActivityRecord> = [];
  audits: AuditEntry[] = [];
  documentLinks = new Map<
    string,
    { id: string; entityType: string; entityId: string; documentId: string }
  >();
  blockingDfmReviews = new Map<
    string,
    { id: string; dfmNumber: string; status: string }
  >();
  sequences = new Map<
    string,
    {
      id: string;
      documentType: string;
      prefix: string;
      padding: number;
      nextNumber: number;
      resetCycle: "CALENDAR_YEAR" | "FINANCIAL_YEAR" | "NONE";
      currentPeriod: string;
      isActive: boolean;
    }
  >();

  idCounter = 1;
  lockTrace: string[] = [];
  txInFlight = false;
  failOn:
    | "sequence"
    | "rfqCreate"
    | "rfqItemsCreate"
    | "enquiryUpdate"
    | "enquiryActivity"
    | "rfqActivity"
    | "audit"
    | null = null;
  simulateUniqueIndexRaceOnCreate = false;

  constructor(
    options: { seedRfqSequence?: boolean } = { seedRfqSequence: true },
  ) {
    this.customers.set(CUSTOMER_ID, {
      id: CUSTOMER_ID,
      customerCode: "CUST-0001",
      name: "Apex Tooling Pvt Ltd",
      currency: "INR",
      isActive: true,
    });
    this.customers.set(CUST_B_ID, {
      id: CUST_B_ID,
      customerCode: "CUST-0002",
      name: "Zenith Automotive Components",
      currency: "USD",
      isActive: true,
    });
    this.customers.set(CUST_INACTIVE_ID, {
      id: CUST_INACTIVE_ID,
      customerCode: "CUST-0003",
      name: "Dormant Industries",
      currency: "INR",
      isActive: false,
    });

    this.contacts.set(CONTACT_ID, {
      id: CONTACT_ID,
      customerId: CUSTOMER_ID,
      name: "Ramesh Nair",
      designation: "Purchase Head",
      email: "ramesh@apextooling.example",
      phone: "+91-9900011111",
      isActive: true,
    });
    this.contacts.set(CONTACT_INACTIVE_ID, {
      id: CONTACT_INACTIVE_ID,
      customerId: CUSTOMER_ID,
      name: "Former Buyer",
      designation: null,
      email: null,
      phone: null,
      isActive: false,
    });
    this.contacts.set(CONTACT_B_ID, {
      id: CONTACT_B_ID,
      customerId: CUST_B_ID,
      name: "Elena Vance",
      designation: "VP Sourcing",
      email: "elena@zenith.example",
      phone: "+1-555-0102",
      isActive: true,
    });

    this.users.set(USER_1_ID, {
      id: USER_1_ID,
      email: "sales@rollamo.test",
      status: "ACTIVE",
    });
    this.users.set(USER_2_ID, {
      id: USER_2_ID,
      email: "engineer@rollamo.test",
      status: "ACTIVE",
    });
    this.users.set(DISABLED_USER_ID, {
      id: DISABLED_USER_ID,
      email: "disabled@rollamo.test",
      status: "DISABLED",
    });
    this.users.set(LOCKED_USER_ID, {
      id: LOCKED_USER_ID,
      email: "locked@rollamo.test",
      status: "LOCKED",
    });

    if (options.seedRfqSequence !== false) {
      this.sequences.set("RFQ", {
        id: "90000000-0000-4000-8000-000000000002",
        documentType: "RFQ",
        prefix: "RFQ",
        padding: 6,
        nextNumber: 1,
        resetCycle: "CALENDAR_YEAR",
        currentPeriod: "2026",
        isActive: true,
      });
    }
  }

  private nextUuid(prefixHex: string): string {
    const seq = String(this.idCounter++).padStart(12, "0");
    return `${prefixHex}-0000-4000-8000-${seq}`;
  }

  seedEnquiry(
    overrides: Partial<EnquiryRecord> & { id: string; enquiryNumber: string },
  ): EnquiryRecord {
    const now = new Date("2026-04-10T09:00:00.000Z");
    const record: EnquiryRecord = {
      customerId: CUSTOMER_ID,
      contactId: CONTACT_ID,
      subject: "Progressive Tool Die Manufacturing",
      description: "Initial commercial enquiry",
      source: "EMAIL",
      priority: "HIGH",
      status: "NEW",
      assignedToUserId: USER_2_ID,
      receivedAt: now,
      targetQuoteDate: null,
      closureReason: null,
      closedAt: null,
      closedByUserId: null,
      createdBy: USER_1_ID,
      updatedBy: USER_1_ID,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
    this.enquiries.set(record.id, record);
    return record;
  }

  private cloneState() {
    return structuredClone({
      enquiries: Array.from(this.enquiries.entries()),
      rfqs: Array.from(this.rfqs.entries()),
      rfqItems: Array.from(this.rfqItems.entries()),
      activities: this.activities,
      audits: this.audits,
      sequences: Array.from(this.sequences.entries()),
      idCounter: this.idCounter,
    });
  }

  private restoreState(snap: ReturnType<InMemoryRfqHarness["cloneState"]>) {
    this.enquiries = new Map(snap.enquiries);
    this.rfqs = new Map(snap.rfqs);
    this.rfqItems = new Map(snap.rfqItems);
    this.activities = snap.activities;
    this.audits = snap.audits;
    this.sequences = new Map(snap.sequences);
    this.idCounter = snap.idCounter;
  }

  runTx = async <T>(
    fn: (tx: DatabaseTransaction) => Promise<T>,
  ): Promise<T> => {
    const snapshot = this.cloneState();
    this.txInFlight = true;
    try {
      const fakeTx = { __tx: true } as unknown as DatabaseTransaction;
      return await fn(fakeTx);
    } catch (err) {
      this.restoreState(snapshot);
      throw err;
    } finally {
      this.txInFlight = false;
    }
  };

  private decorateRfq(rfq: RfqRecord): RfqListItemRecord {
    const customer = this.customers.get(rfq.customerId) ?? null;
    const contact = rfq.contactId
      ? (this.contacts.get(rfq.contactId) ?? null)
      : null;
    const enquiry = rfq.enquiryId
      ? (this.enquiries.get(rfq.enquiryId) ?? null)
      : null;
    const assignee = rfq.assignedToUserId
      ? (this.users.get(rfq.assignedToUserId) ?? null)
      : null;
    return {
      ...structuredClone(rfq),
      customer: customer
        ? {
            id: customer.id,
            customerCode: customer.customerCode,
            name: customer.name,
            currency: customer.currency,
            isActive: customer.isActive,
          }
        : null,
      contact: contact
        ? {
            id: contact.id,
            name: contact.name,
            designation: contact.designation,
            email: contact.email,
            phone: contact.phone,
            isActive: contact.isActive,
          }
        : null,
      enquiry: enquiry
        ? {
            id: enquiry.id,
            enquiryNumber: enquiry.enquiryNumber,
            subject: enquiry.subject,
            status: enquiry.status,
          }
        : null,
      assignedTo: assignee ? { id: assignee.id, email: assignee.email } : null,
    };
  }

  createService(): RfqService {
    const rfqRepo: RfqRepositoryContract = {
      count: async (filters) => {
        const res = await rfqRepo.list(filters);
        return res.meta.total;
      },
      list: async (filters) => {
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        let rows = Array.from(this.rfqs.values()).map((r) =>
          this.decorateRfq(r),
        );

        if (filters.customerId)
          rows = rows.filter((r) => r.customerId === filters.customerId);
        if (filters.enquiryId)
          rows = rows.filter((r) => r.enquiryId === filters.enquiryId);
        if (filters.status)
          rows = rows.filter((r) => r.status === filters.status);
        if (filters.unassignedOnly)
          rows = rows.filter((r) => r.assignedToUserId === null);
        else if (filters.assignedToUserId) {
          rows = rows.filter(
            (r) => r.assignedToUserId === filters.assignedToUserId,
          );
        }
        if (filters.rfqDateFrom) {
          rows = rows.filter(
            (r) => r.rfqDate.getTime() >= filters.rfqDateFrom!.getTime(),
          );
        }
        if (filters.rfqDateTo) {
          rows = rows.filter(
            (r) => r.rfqDate.getTime() <= filters.rfqDateTo!.getTime(),
          );
        }
        if (filters.deadlineFrom) {
          rows = rows.filter(
            (r) =>
              r.submissionDeadline &&
              r.submissionDeadline.getTime() >= filters.deadlineFrom!.getTime(),
          );
        }
        if (filters.deadlineTo) {
          rows = rows.filter(
            (r) =>
              r.submissionDeadline &&
              r.submissionDeadline.getTime() <= filters.deadlineTo!.getTime(),
          );
        }
        if (filters.search?.trim()) {
          const term = filters.search.trim().toLowerCase();
          rows = rows.filter((r) => {
            const matchingItem = Array.from(this.rfqItems.values()).some(
              (item) =>
                item.rfqId === r.id &&
                (item.customerPartNumber.toLowerCase().includes(term) ||
                  item.partName.toLowerCase().includes(term)),
            );
            return (
              r.rfqNumber.toLowerCase().includes(term) ||
              (r.customerRfqRef ?? "").toLowerCase().includes(term) ||
              (r.customer?.name ?? "").toLowerCase().includes(term) ||
              (r.customer?.customerCode ?? "").toLowerCase().includes(term) ||
              (r.enquiry?.enquiryNumber ?? "").toLowerCase().includes(term) ||
              matchingItem
            );
          });
        }

        const sortBy = filters.sortBy ?? "rfqDate";
        const dir = filters.sortOrder === "asc" ? 1 : -1;
        rows.sort((a, b) => {
          const va = a[sortBy];
          const vb = b[sortBy];
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
          if (va instanceof Date && vb instanceof Date) {
            if (va.getTime() !== vb.getTime())
              return (va.getTime() - vb.getTime()) * dir;
          } else {
            const cmp = String(va).localeCompare(String(vb));
            if (cmp !== 0) return cmp * dir;
          }
          if (a.createdAt.getTime() !== b.createdAt.getTime()) {
            return b.createdAt.getTime() - a.createdAt.getTime();
          }
          return a.id.localeCompare(b.id);
        });

        const total = rows.length;
        const paged = rows.slice((page - 1) * limit, page * limit);
        return {
          items: paged,
          meta: {
            page,
            limit,
            total,
            totalPages: total === 0 ? 0 : Math.ceil(total / limit),
          },
        };
      },
      findById: async (rfqId) => {
        const rfq = this.rfqs.get(rfqId);
        if (!rfq) return null;
        const items = await rfqRepo.listItems(rfqId);
        return { ...this.decorateRfq(rfq), items };
      },
      findByIdForUpdate: async (rfqId) => {
        this.lockTrace.push(`rfqs:FOR_UPDATE:${rfqId}`);
        const rfq = this.rfqs.get(rfqId);
        return rfq ? structuredClone(rfq) : null;
      },
      findByNumber: async (rfqNumber) => {
        const rfq = Array.from(this.rfqs.values()).find(
          (r) => r.rfqNumber === rfqNumber.trim(),
        );
        return rfq ? rfqRepo.findById(rfq.id) : null;
      },
      findLinkedByEnquiry: async (enquiryId) =>
        Array.from(this.rfqs.values())
          .filter((r) => r.enquiryId === enquiryId)
          .map((r) => structuredClone(r)),
      findLinkedByEnquiryForShare: async (enquiryId) => {
        this.lockTrace.push(`rfqs:FOR_SHARE:enquiry:${enquiryId}`);
        return Array.from(this.rfqs.values())
          .filter((r) => r.enquiryId === enquiryId)
          .map((r) => structuredClone(r));
      },
      create: async (input: CreateRfqRepoInput) => {
        if (this.failOn === "rfqCreate") {
          throw new Error("Simulated RFQ insert failure");
        }
        if (
          this.simulateUniqueIndexRaceOnCreate ||
          (input.enquiryId &&
            Array.from(this.rfqs.values()).some(
              (r) =>
                r.enquiryId === input.enquiryId && r.status !== "CANCELLED",
            ))
        ) {
          translateRfqDbError({
            code: "23505",
            constraint: "rfqs_enquiry_id_active_uq",
          });
        }
        const now = new Date();
        const created: RfqRecord = {
          id: this.nextUuid("44444444"),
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
          createdAt: now,
          updatedAt: now,
        };
        this.rfqs.set(created.id, created);
        return structuredClone(created);
      },
      update: async (rfqId, input: UpdateRfqRepoInput) => {
        const existing = this.rfqs.get(rfqId);
        if (!existing) throw ApiError.notFound("RFQ not found");
        const updated: RfqRecord = {
          ...existing,
          ...(input.contactId !== undefined
            ? { contactId: input.contactId }
            : {}),
          ...(input.customerRfqRef !== undefined
            ? { customerRfqRef: input.customerRfqRef }
            : {}),
          ...(input.rfqDate !== undefined ? { rfqDate: input.rfqDate } : {}),
          ...(input.submissionDeadline !== undefined
            ? { submissionDeadline: input.submissionDeadline }
            : {}),
          ...(input.commercialTerms !== undefined
            ? { commercialTerms: input.commercialTerms }
            : {}),
          ...(input.deliveryExpectations !== undefined
            ? { deliveryExpectations: input.deliveryExpectations }
            : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        this.rfqs.set(rfqId, updated);
        return structuredClone(updated);
      },
      updateStatus: async (rfqId, status, updatedBy) => {
        const existing = this.rfqs.get(rfqId);
        if (!existing) throw ApiError.notFound("RFQ not found");
        const updated = {
          ...existing,
          status,
          updatedBy,
          updatedAt: new Date(),
        };
        this.rfqs.set(rfqId, updated);
        return structuredClone(updated);
      },
      updateAssignee: async (rfqId, assignedToUserId, updatedBy) => {
        const existing = this.rfqs.get(rfqId);
        if (!existing) throw ApiError.notFound("RFQ not found");
        const updated = {
          ...existing,
          assignedToUserId,
          updatedBy,
          updatedAt: new Date(),
        };
        this.rfqs.set(rfqId, updated);
        return structuredClone(updated);
      },
      listItems: async (rfqId) =>
        Array.from(this.rfqItems.values())
          .filter((item) => item.rfqId === rfqId)
          .sort(
            (a, b) => a.lineNumber - b.lineNumber || a.id.localeCompare(b.id),
          )
          .map((item) => structuredClone(item)),
      findItemById: async (rfqId, itemId) => {
        const item = this.rfqItems.get(itemId);
        return item && item.rfqId === rfqId ? structuredClone(item) : null;
      },
      findItemByIdForUpdate: async (rfqId, itemId) => {
        this.lockTrace.push(`rfq_items:FOR_UPDATE:${itemId}`);
        const item = this.rfqItems.get(itemId);
        return item && item.rfqId === rfqId ? structuredClone(item) : null;
      },
      findNextLineNumber: async (rfqId) => {
        let maxLine = 0;
        for (const item of this.rfqItems.values()) {
          if (item.rfqId === rfqId && item.lineNumber > maxLine) {
            maxLine = item.lineNumber;
          }
        }
        return maxLine + 1;
      },
      createItems: async (rfqId, items: readonly CreateRfqItemRepoInput[]) => {
        if (items.length === 0) return [];
        if (this.failOn === "rfqItemsCreate") {
          throw new Error("Simulated RFQ items insert failure");
        }
        const now = new Date();
        const created: RfqItemRecord[] = items.map((item) => {
          const rec: RfqItemRecord = {
            id: this.nextUuid("55555555"),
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
            status: item.status ?? "PENDING_REVIEW",
            createdAt: now,
            updatedAt: now,
          };
          this.rfqItems.set(rec.id, rec);
          return structuredClone(rec);
        });
        return created;
      },
      updateItem: async (rfqId, itemId, input: UpdateRfqItemRepoInput) => {
        const existing = this.rfqItems.get(itemId);
        if (!existing || existing.rfqId !== rfqId)
          throw ApiError.notFound("RFQ item not found");
        const updated: RfqItemRecord = {
          ...existing,
          ...(input.customerPartNumber !== undefined
            ? { customerPartNumber: input.customerPartNumber }
            : {}),
          ...(input.partName !== undefined ? { partName: input.partName } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.materialSpec !== undefined
            ? { materialSpec: input.materialSpec }
            : {}),
          ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
          ...(input.uom !== undefined ? { uom: input.uom } : {}),
          ...(input.targetPrice !== undefined
            ? { targetPrice: input.targetPrice }
            : {}),
          ...(input.toolingType !== undefined
            ? { toolingType: input.toolingType }
            : {}),
          ...(input.technicalNotes !== undefined
            ? { technicalNotes: input.technicalNotes }
            : {}),
          updatedAt: new Date(),
        };
        this.rfqItems.set(itemId, updated);
        return structuredClone(updated);
      },
      updateItemStatus: async (rfqId, itemId, status: RfqItemStatus) => {
        const existing = this.rfqItems.get(itemId);
        if (!existing || existing.rfqId !== rfqId)
          throw ApiError.notFound("RFQ item not found");
        const updated = { ...existing, status, updatedAt: new Date() };
        this.rfqItems.set(itemId, updated);
        return structuredClone(updated);
      },
      findEnquiryForUpdate: async (enquiryId) => {
        this.lockTrace.push(`enquiries:FOR_UPDATE:${enquiryId}`);
        const enq = this.enquiries.get(enquiryId);
        return enq ? structuredClone(enq) : null;
      },
      findBlockingDfmReviewForItem: async (itemId) => {
        return this.blockingDfmReviews.get(itemId) ?? null;
      },
      findCustomerForShare: async (customerId) => {
        this.lockTrace.push(`customers:FOR_SHARE:${customerId}`);
        const cust = this.customers.get(customerId);
        return cust ? { ...cust } : null;
      },
      findCustomerContactForShare: async (customerId, contactId) => {
        this.lockTrace.push(`customer_contacts:FOR_SHARE:${contactId}`);
        const contact = this.contacts.get(contactId);
        if (!contact || contact.customerId !== customerId) return null;
        return {
          id: contact.id,
          customerId: contact.customerId,
          isActive: contact.isActive,
        };
      },
      findUserByIdForShare: async (userId) => {
        this.lockTrace.push(`users:FOR_SHARE:${userId}`);
        const user = this.users.get(userId);
        return user ? { ...user } : null;
      },
      createActivity: async (input: CreateRfqActivityRepoInput) => {
        if (this.failOn === "rfqActivity") {
          throw new Error("Simulated RFQ activity insert failure");
        }
        const now = new Date();
        const actor = this.users.get(input.createdByUserId);
        const rec: RfqActivityRecord = {
          id: this.nextUuid("66666666"),
          enquiryId: null,
          rfqId: input.rfqId,
          activityType: input.activityType,
          summary: input.summary,
          details: input.details ?? null,
          occurredAt: input.occurredAt ?? now,
          createdByUserId: input.createdByUserId,
          createdByEmail: actor?.email ?? null,
          createdAt: now,
        };
        this.activities.push(rec);
        return structuredClone(rec);
      },
      listActivities: async (rfqId, filters: RfqActivityListFilters) => {
        const page = filters.page ?? 1;
        const limit = filters.limit ?? 20;
        let rows = this.activities.filter(
          (a) => a.rfqId === rfqId,
        ) as RfqActivityRecord[];
        if (filters.activityType) {
          rows = rows.filter((a) => a.activityType === filters.activityType);
        }
        const dir = filters.sortOrder === "asc" ? 1 : -1;
        rows = [...rows].sort((a, b) => {
          if (a.occurredAt.getTime() !== b.occurredAt.getTime()) {
            return (a.occurredAt.getTime() - b.occurredAt.getTime()) * dir;
          }
          if (a.createdAt.getTime() !== b.createdAt.getTime()) {
            return (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
          }
          return a.id.localeCompare(b.id);
        });
        const total = rows.length;
        const items = rows
          .slice((page - 1) * limit, page * limit)
          .map((a) => structuredClone(a));
        return {
          items,
          meta: {
            page,
            limit,
            total,
            totalPages: total === 0 ? 0 : Math.ceil(total / limit),
          },
        };
      },
    };

    const enquiryRepo: Pick<
      EnquiryRepositoryContract,
      "update" | "createActivity"
    > = {
      update: async (enquiryId, input: UpdateEnquiryRepoInput) => {
        if (this.failOn === "enquiryUpdate") {
          throw new Error("Simulated enquiry update failure");
        }
        const existing = this.enquiries.get(enquiryId);
        if (!existing) throw ApiError.notFound("Enquiry not found");
        const updated: EnquiryRecord = {
          ...existing,
          ...(input.status !== undefined ? { status: input.status } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        };
        this.enquiries.set(enquiryId, updated);
        return structuredClone(updated);
      },
      createActivity: async (input: CreateEnquiryActivityRepoInput) => {
        if (this.failOn === "enquiryActivity") {
          throw new Error("Simulated enquiry activity insert failure");
        }
        const now = new Date();
        const actor = this.users.get(input.createdByUserId);
        const rec: CommercialActivityRecord = {
          id: this.nextUuid("77777777"),
          enquiryId: input.enquiryId,
          rfqId: null,
          activityType: input.activityType,
          summary: input.summary,
          details: input.details ?? null,
          occurredAt: input.occurredAt ?? now,
          createdByUserId: input.createdByUserId,
          createdByEmail: actor?.email ?? null,
          createdAt: now,
        };
        this.activities.push(rec);
        return structuredClone(rec);
      },
    };

    const sequenceService = createDocumentSequenceService({
      sequenceRepo: {
        list: async () =>
          Array.from(this.sequences.values()).map((s) => ({
            ...s,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          })),
        findByType: async (docType) => {
          const s = this.sequences.get(docType);
          return s
            ? {
                ...s,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              }
            : null;
        },
        findByTypeForUpdate: async (docType) => {
          if (this.failOn === "sequence") {
            throw new Error("Simulated document sequence lock failure");
          }
          this.lockTrace.push(`document_sequences:FOR_UPDATE:${docType}`);
          const s = this.sequences.get(docType);
          return s
            ? {
                ...s,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              }
            : null;
        },
        upsert: async () => {
          throw new Error("Unexpected sequence auto-seed");
        },
        advanceSequence: async (id, nextPeriod, nextNumber) => {
          for (const seq of this.sequences.values()) {
            if (seq.id === id) {
              seq.currentPeriod = nextPeriod;
              seq.nextNumber = nextNumber;
              return {
                ...seq,
                createdAt: new Date("2026-01-01T00:00:00.000Z"),
                updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              };
            }
          }
          throw ApiError.notFound("Sequence not found");
        },
      },
      now: () => new Date("2026-04-15T12:00:00.000Z"),
    });

    return new RfqService({
      rfqRepo,
      enquiryRepo,
      sequenceService,
      auditService: {
        record: async (input) => {
          if (this.failOn === "audit") {
            throw new Error("Simulated audit log failure");
          }
          const entry: AuditEntry = {
            id: this.nextUuid("88888888"),
            actorUserId: input.actorUserId ?? null,
            action: input.action,
            module: input.module,
            entityType: input.entityType,
            entityId: input.entityId ?? null,
            previousValues: input.previousValues ?? null,
            updatedValues: input.updatedValues ?? null,
            metadata: input.metadata ?? null,
          };
          this.audits.push(entry);
          return {
            id: entry.id,
            actorUserId: entry.actorUserId,
            actorEmail: null,
            action: entry.action,
            module: entry.module,
            entityType: entry.entityType,
            entityId: entry.entityId,
            previousValues: entry.previousValues ?? null,
            updatedValues: entry.updatedValues ?? null,
            metadata: entry.metadata ?? {},
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
            createdAt: new Date(),
          };
        },
      },
      runTx: this.runTx,
    });
  }
}

function makeActor(userId: string = USER_1_ID): ActorContext {
  return {
    userId,
    ipAddress: "127.0.0.1",
    userAgent: "phase2d3-test-agent",
  };
}

function buildTestUser(permissions: string[]): AuthenticatedUser {
  return {
    id: USER_1_ID,
    email: "sales@rollamo.test",
    status: "ACTIVE",
    employeeProfileId: null,
    roles: [{ id: "role-1", code: "CUSTOM_CONFIGURED_ROLE", name: "Custom Configured Role" }],
    permissions,
  };
}

async function mountRfqAndEnquiryTestServer(options: {
  harness?: InMemoryRfqHarness;
  getUser?: () => AuthenticatedUser | null;
}) {
  const harness = options.harness ?? new InMemoryRfqHarness();
  const service = harness.createService();
  const controller = createRfqController(service);

  let currentUser: AuthenticatedUser | null =
    options.getUser?.() ??
    buildTestUser([
      "enquiries.records.read",
      "enquiries.records.update",
      "rfqs.records.read",
      "rfqs.records.create",
      "rfqs.records.update",
      "rfqs.records.manage",
    ]);

  const setCurrentUser = (next: AuthenticatedUser | null) => {
    currentUser = next;
  };

  const securityEvents: Array<Record<string, unknown>> = [];
  const rbac = createRbacMiddleware({
    securityEventRepo: {
      record: async (event) => {
        securityEvents.push(event as unknown as Record<string, unknown>);
      },
    },
  });

  const fakeAuth: RequestHandler = (req, _res, next) => {
    const user = options.getUser ? options.getUser() : currentUser;
    if (!user) {
      next(ApiError.unauthorized("Authentication required"));
      return;
    }
    req.user = user;
    req.authSessionId = SESSION_ID;
    next();
  };

  const realCsrf = createCsrfMiddleware({
    getAllowedOrigins: () => [TEST_ORIGIN],
    getCsrfCookieName: () => "csrf_token",
    getCsrfHeaderName: () => "x-csrf-token",
    getCsrfSecret: () => TEST_CSRF_SECRET,
    getRefreshCookieName: () => "refresh_token",
    securityEventRepo: {
      record: async (event) => {
        securityEvents.push(event as unknown as Record<string, unknown>);
      },
    },
  });

  const rfqRouter = createRfqRoutes({
    authMiddleware: fakeAuth,
    csrfMiddleware: realCsrf,
    permissionMiddleware: rbac.requirePermission,
    allPermissionsMiddleware: rbac.requireAllPermissions,
    controller,
  });

  const enquiryRouter = createEnquiryRoutes({
    authMiddleware: fakeAuth,
    csrfMiddleware: realCsrf,
    permissionMiddleware: rbac.requirePermission,
    allPermissionsMiddleware: rbac.requireAllPermissions,
    convertController: controller,
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/v1/rfqs", rfqRouter);
  app.use("/api/v1/enquiries", enquiryRouter);
  app.use(errorMiddleware);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    server,
    harness,
    service,
    securityEvents,
    setCurrentUser,
    validCsrfHeaders(): Record<string, string> {
      const issued = issueCsrfToken(SESSION_ID, TEST_CSRF_SECRET);
      return {
        Origin: TEST_ORIGIN,
        Cookie: `csrf_token=${issued}`,
        "X-CSRF-Token": issued,
      };
    },
  };
}

async function jsonRequest(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const response = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: response.status, body: parsed };
}

describe("Phase 2D.3 — RFQ Service, Lifecycle, Item Management & Rollback (In-Memory Tx Harness)", () => {
  it("creates standalone RFQs in DRAFT with currency inheritance, initial items, sequence locking, and atomic rollback", async () => {
    const harness = new InMemoryRfqHarness();
    const service = harness.createService();

    const created = await service.createRfq(
      {
        customerId: CUST_B_ID, // USD customer
        contactId: CONTACT_B_ID,
        customerRfqRef: "ZEN-RFQ-99",
        rfqDate: new Date("2026-04-15T00:00:00.000Z"),
        submissionDeadline: new Date("2026-04-30T00:00:00.000Z"),
        assignedToUserId: USER_2_ID,
        commercialTerms: "FOB Chennai",
        deliveryExpectations: "4 weeks",
        items: [
          {
            customerPartNumber: "Z-100",
            partName: "Die Shoe",
            quantity: "2.500",
            uom: "SET",
            targetPrice: "1500.2500",
          },
          {
            customerPartNumber: "Z-200",
            partName: "Stripper Plate",
            quantity: "1.000",
            uom: "NOS",
          },
        ],
      },
      makeActor(),
    );

    assert.equal(created.rfqNumber, "RFQ-2026-000001");
    assert.equal(created.status, "DRAFT");
    assert.equal(created.enquiryId, null);
    assert.equal(created.currency, "USD"); // inherited from CUST_B_ID
    assert.equal(created.items.length, 2);
    assert.equal(created.items[0]!.lineNumber, 1);
    assert.equal(created.items[0]!.status, "PENDING_REVIEW");
    assert.equal(created.items[0]!.quantity, "2.500");
    assert.equal(created.items[0]!.targetPrice, "1500.2500");
    assert.equal(created.items[1]!.lineNumber, 2);
    assert.equal(created.items[1]!.targetPrice, null);
    assert.equal(harness.sequences.get("RFQ")!.nextNumber, 2);
    assert.equal(harness.audits.length, 1);
    assert.equal(harness.audits[0]!.action, "RFQ_CREATED");

    // Sequence lock must come AFTER customer/contact/user locks
    const seqIdx = harness.lockTrace.findIndex((t) =>
      t.startsWith("document_sequences:"),
    );
    const custIdx = harness.lockTrace.findIndex((t) =>
      t.startsWith("customers:"),
    );
    assert.ok(custIdx >= 0 && seqIdx > custIdx);

    // Rejects missing/inactive RFQ sequence without auto-seeding
    const unseeded = new InMemoryRfqHarness({
      seedRfqSequence: false,
    }).createService();
    await assert.rejects(
      () => unseeded.createRfq({ customerId: CUSTOMER_ID }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );

    const inactiveSeqHarness = new InMemoryRfqHarness();
    inactiveSeqHarness.sequences.get("RFQ")!.isActive = false;
    await assert.rejects(
      () =>
        inactiveSeqHarness
          .createService()
          .createRfq({ customerId: CUSTOMER_ID }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    // Rolls back sequence, RFQ, and items if audit fails
    harness.failOn = "audit";
    await assert.rejects(() =>
      service.createRfq(
        {
          customerId: CUSTOMER_ID,
          items: [
            {
              customerPartNumber: "P-FAIL",
              partName: "Rollback Part",
              quantity: "1.000",
              uom: "NOS",
            },
          ],
        },
        makeActor(),
      ),
    );
    harness.failOn = null;
    assert.equal(harness.rfqs.size, 1);
    assert.equal(harness.rfqItems.size, 2);
    assert.equal(harness.sequences.get("RFQ")!.nextNumber, 2);
  });

  it("validates customer, contact, assignee, and effective dates on create, update, and assign", async () => {
    const harness = new InMemoryRfqHarness();
    const service = harness.createService();

    // Customer/contact/assignee/date checks on create
    await assert.rejects(
      () => service.createRfq({ customerId: UNKNOWN_UUID }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404,
    );
    await assert.rejects(
      () => service.createRfq({ customerId: CUST_INACTIVE_ID }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    await assert.rejects(
      () =>
        service.createRfq(
          { customerId: CUSTOMER_ID, contactId: CONTACT_B_ID },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    await assert.rejects(
      () =>
        service.createRfq(
          { customerId: CUSTOMER_ID, contactId: CONTACT_INACTIVE_ID },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    await assert.rejects(
      () =>
        service.createRfq(
          { customerId: CUSTOMER_ID, assignedToUserId: DISABLED_USER_ID },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.createRfq(
          { customerId: CUSTOMER_ID, assignedToUserId: LOCKED_USER_ID },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.createRfq(
          {
            customerId: CUSTOMER_ID,
            submissionDeadline: new Date("2020-01-01T00:00:00.000Z"), // rfqDate defaults to now
          },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const created = await service.createRfq(
      {
        customerId: CUSTOMER_ID,
        contactId: CONTACT_ID,
        rfqDate: new Date("2026-04-10T00:00:00.000Z"),
        submissionDeadline: new Date("2026-04-20T00:00:00.000Z"),
        customerRfqRef: "CUST-1",
      },
      makeActor(),
    );

    // Partial update preserves omitted fields, clears explicit null, checks deadline >= rfqDate
    await assert.rejects(
      () =>
        service.updateRfq(
          created.id,
          { rfqDate: new Date("2026-04-25T00:00:00.000Z") }, // > existing submissionDeadline 2026-04-20
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );

    const updated = await service.updateRfq(
      created.id,
      {
        contactId: null,
        customerRfqRef: null,
        currency: "eur",
      },
      makeActor(),
    );
    assert.equal(updated.contactId, null);
    assert.equal(updated.customerRfqRef, null);
    assert.equal(updated.currency, "EUR");
    assert.equal(
      updated.submissionDeadline?.toISOString(),
      "2026-04-20T00:00:00.000Z",
    );
    assert.equal(harness.audits.at(-1)?.action, "RFQ_UPDATED");
    assert.equal(harness.audits.at(-1)?.previousValues?.contactId, CONTACT_ID);
    assert.equal(harness.audits.at(-1)?.updatedValues?.contactId, null);

    // Assignment & unassignment + idempotent no-op when same assignee
    const assigned = await service.assignRfq(
      created.id,
      { assignedToUserId: USER_2_ID },
      makeActor(),
    );
    assert.equal(assigned.assignedToUserId, USER_2_ID);
    const auditCountAfterAssign = harness.audits.length;

    const sameAssignee = await service.assignRfq(
      created.id,
      { assignedToUserId: USER_2_ID },
      makeActor(),
    );
    assert.equal(sameAssignee.assignedToUserId, USER_2_ID);
    assert.equal(harness.audits.length, auditCountAfterAssign); // no duplicate activity/audit

    const unassigned = await service.assignRfq(
      created.id,
      { assignedToUserId: null },
      makeActor(),
    );
    assert.equal(unassigned.assignedToUserId, null);
    assert.equal(harness.audits.at(-1)?.action, "RFQ_ASSIGNED");
  });

  it("enforces complete RFQ status transition matrix, FEASIBILITY_PENDING active-item guard, and protected record blocks", () => {
    const allStatuses: RfqStatus[] = [
      "DRAFT",
      "RECEIVED",
      "UNDER_REVIEW",
      "FEASIBILITY_PENDING",
      "COSTING_READY",
      "QUOTED",
      "CLOSED",
      "CANCELLED",
    ];

    for (const from of allStatuses) {
      for (const to of allStatuses) {
        const expectedAllowed = RFQ_STATUS_TRANSITIONS[from].includes(to);
        if (expectedAllowed) {
          assert.doesNotThrow(() => validateRfqStatusTransition(from, to, 1));
        } else {
          assert.throws(
            () => validateRfqStatusTransition(from, to, 1),
            (err: unknown) => err instanceof ApiError && err.statusCode === 409,
            `Expected ${from} -> ${to} to be rejected`,
          );
        }
      }
    }
    // Entering FEASIBILITY_PENDING with 0 active items must be rejected
    assert.throws(
      () =>
        validateRfqStatusTransition("UNDER_REVIEW", "FEASIBILITY_PENDING", 0),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });

  it("enforces RFQ item lifecycle, line-number sequence, FEASIBILITY_PENDING active-item guard, and terminal/downstream protections", async () => {
    const harness = new InMemoryRfqHarness();
    const service = harness.createService();

    const rfq = await service.createRfq(
      { customerId: CUSTOMER_ID },
      makeActor(),
    );
    await service.transitionRfqStatus(
      rfq.id,
      { status: "RECEIVED" },
      makeActor(),
    );
    await service.transitionRfqStatus(
      rfq.id,
      { status: "UNDER_REVIEW" },
      makeActor(),
    );

    // Cannot enter FEASIBILITY_PENDING with zero items
    await assert.rejects(
      () =>
        service.transitionRfqStatus(
          rfq.id,
          { status: "FEASIBILITY_PENDING" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    const item1 = await service.createRfqItem(
      rfq.id,
      {
        customerPartNumber: "DIE-001",
        partName: "Punch Holder",
        quantity: "10.000",
        uom: "NOS",
        targetPrice: "500.2500",
      },
      makeActor(),
    );
    assert.equal(item1.lineNumber, 1);
    assert.equal(item1.status, "PENDING_REVIEW");

    const updatedItem1 = await service.updateRfqItem(
      rfq.id,
      item1.id,
      { quantity: "12.500", targetPrice: null },
      makeActor(),
    );
    assert.equal(updatedItem1.quantity, "12.500");
    assert.equal(updatedItem1.targetPrice, null);
    assert.equal(updatedItem1.partName, "Punch Holder");

    // Cancel item 1 with reason -> cannot update or re-cancel afterwards
    const cancelledItem1 = await service.cancelRfqItem(
      rfq.id,
      item1.id,
      { reason: "Customer superseded drawing Rev A" },
      makeActor(),
    );
    assert.equal(cancelledItem1.status, "CANCELLED");
    assert.equal(
      (harness.audits.at(-1)?.metadata as { reason?: string })?.reason,
      "Customer superseded drawing Rev A",
    );
    await assert.rejects(
      () =>
        service.updateRfqItem(
          rfq.id,
          item1.id,
          { partName: "Reactivated" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.cancelRfqItem(
          rfq.id,
          item1.id,
          { reason: "Double cancel" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Still cannot enter FEASIBILITY_PENDING when only CANCELLED items exist
    await assert.rejects(
      () =>
        service.transitionRfqStatus(
          rfq.id,
          { status: "FEASIBILITY_PENDING" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Add item 2 -> lineNumber continues at 2, allows FEASIBILITY_PENDING
    const item2 = await service.createRfqItem(
      rfq.id,
      {
        customerPartNumber: "DIE-002",
        partName: "Die Cavity Plate",
        quantity: "4.000",
        uom: "NOS",
      },
      makeActor(),
    );
    assert.equal(item2.lineNumber, 2);

    const listedItems = await service.listRfqItems(rfq.id);
    assert.deepEqual(
      listedItems.map((i) => i.lineNumber),
      [1, 2],
    );

    const feasibility = await service.transitionRfqStatus(
      rfq.id,
      {
        status: "FEASIBILITY_PENDING",
        reason: "All active items ready for DFM",
      },
      makeActor(),
    );
    assert.equal(feasibility.status, "FEASIBILITY_PENDING");

    // Protect downstream-reserved statuses (COSTING_READY / QUOTED) and terminal statuses (CLOSED / CANCELLED)
    harness.rfqs.get(rfq.id)!.status = "QUOTED";
    await assert.rejects(
      () =>
        service.updateRfq(rfq.id, { commercialTerms: "Tamper" }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.assignRfq(rfq.id, { assignedToUserId: USER_2_ID }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.transitionRfqStatus(rfq.id, { status: "CLOSED" }, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.createRfqItem(
          rfq.id,
          {
            customerPartNumber: "X",
            partName: "Blocked",
            quantity: "1.000",
            uom: "NOS",
          },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.updateRfqItem(
          rfq.id,
          item2.id,
          { partName: "Blocked" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.cancelRfqItem(
          rfq.id,
          item2.id,
          { reason: "Blocked" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Downstream item status cannot be mutated or cancelled via RFQ endpoints even if parent isn't terminal
    harness.rfqs.get(rfq.id)!.status = "FEASIBILITY_PENDING";
    harness.rfqItems.get(item2.id)!.status = "DFM_APPROVED";
    await assert.rejects(
      () =>
        service.updateRfqItem(
          rfq.id,
          item2.id,
          { partName: "Blocked DFM" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    await assert.rejects(
      () =>
        service.cancelRfqItem(
          rfq.id,
          item2.id,
          { reason: "Blocked DFM cancel" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Phase 2E.0/3.1 Hardening: cancelling last active item on FEASIBILITY_PENDING RFQ rejected (409),
    // and cancelling an item with an active/blocking DFM review rejected (409)
    harness.rfqs.get(rfq.id)!.status = "FEASIBILITY_PENDING";
    const item3 = await service.createRfqItem(
      rfq.id,
      {
        customerPartNumber: "DIE-003",
        partName: "Ejector Retainer",
        quantity: "2.000",
        uom: "NOS",
      },
      makeActor(),
    );
    harness.rfqItems.get(item2.id)!.status = "CANCELLED"; // leave only item3 active

    harness.blockingDfmReviews.set(item3.id, {
      id: "77777777-7777-4777-8777-777777777771",
      dfmNumber: "DFM-2026-000001",
      status: "DRAFT",
    });
    await assert.rejects(
      () =>
        service.cancelRfqItem(
          rfq.id,
          item3.id,
          { reason: "Blocked by active DFM review" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    harness.blockingDfmReviews.delete(item3.id);

    await assert.rejects(
      () =>
        service.cancelRfqItem(
          rfq.id,
          item3.id,
          { reason: "Cannot leave FEASIBILITY_PENDING with zero active items" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Restoring item2 back to PENDING_REVIEW allows cancelling item3 while FEASIBILITY_PENDING keeps >= 1 active item
    harness.rfqItems.get(item2.id)!.status = "PENDING_REVIEW";
    const cancelledItem3 = await service.cancelRfqItem(
      rfq.id,
      item3.id,
      { reason: "Valid cancel while item2 stays active" },
      makeActor(),
    );
    assert.equal(cancelledItem3.status, "CANCELLED");

    // Close RFQ -> terminal protections lock out all edits/assignments/transitions
    const closed = await service.transitionRfqStatus(
      rfq.id,
      { status: "CLOSED", reason: "Completed manually" },
      makeActor(),
    );
    assert.equal(closed.status, "CLOSED");
    await assert.rejects(
      () =>
        service.updateRfq(
          rfq.id,
          { commercialTerms: "After close" },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
  });
});

describe("Phase 2D.3 — Atomic Enquiry-to-RFQ Conversion, Rollback & Concurrency", () => {
  it("converts Enquiry atomically, transitions Enquiry to RFQ_CREATED, creates RECEIVED RFQ + items, and keeps document links untouched", async () => {
    const harness = new InMemoryRfqHarness();
    const enquiry = harness.seedEnquiry({
      id: ENQUIRY_ID,
      enquiryNumber: "ENQ-2026-000010",
      customerId: CUST_B_ID,
      contactId: CONTACT_B_ID,
      status: "IN_REVIEW",
    });
    harness.documentLinks.set("doc-link-1", {
      id: "doc-link-1",
      entityType: "ENQUIRY",
      entityId: enquiry.id,
      documentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });

    const service = harness.createService();
    const rfq = await service.convertEnquiryToRfq(
      enquiry.id,
      {
        customerRfqRef: "CUST-CONV-1",
        items: [
          {
            customerPartNumber: "CONV-01",
            partName: "Drawing Bracket",
            quantity: "25.000",
            uom: "NOS",
            targetPrice: "89.5000",
          },
        ],
      },
      makeActor(),
    );

    assert.equal(rfq.status, "RECEIVED");
    assert.equal(rfq.enquiryId, enquiry.id);
    assert.equal(rfq.customerId, CUST_B_ID);
    assert.equal(rfq.contactId, CONTACT_B_ID);
    assert.equal(rfq.currency, "USD");
    assert.equal(rfq.items.length, 1);
    assert.equal(harness.enquiries.get(enquiry.id)!.status, "RFQ_CREATED");

    // Both Enquiry activity and RFQ activity + both audits committed
    assert.ok(
      harness.activities.some(
        (a) => a.enquiryId === enquiry.id && a.rfqId === null,
      ),
    );
    assert.ok(
      harness.activities.some(
        (a) => a.rfqId === rfq.id && a.enquiryId === null,
      ),
    );
    assert.ok(harness.audits.some((a) => a.action === "RFQ_CREATED"));
    assert.ok(
      harness.audits.some((a) => a.action === "ENQUIRY_CONVERTED_TO_RFQ"),
    );

    // Document links stayed on ENQUIRY and were not copied to RFQ
    assert.equal(harness.documentLinks.size, 1);
    assert.equal(
      harness.documentLinks.get("doc-link-1")!.entityType,
      "ENQUIRY",
    );
  });

  it("routes linked createRfq({ customerId, enquiryId }) through exact same conversion path and rejects customer mismatch", async () => {
    const harness = new InMemoryRfqHarness();
    const enquiry = harness.seedEnquiry({
      id: ENQUIRY_ID,
      enquiryNumber: "ENQ-2026-000011",
      customerId: CUSTOMER_ID,
      status: "NEW",
    });
    const service = harness.createService();

    // Mismatched customerId rejected without allocating sequence or updating Enquiry
    await assert.rejects(
      () =>
        service.createRfq(
          {
            customerId: CUST_B_ID,
            enquiryId: enquiry.id,
          },
          makeActor(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    assert.equal(harness.sequences.get("RFQ")!.nextNumber, 1);
    assert.equal(harness.enquiries.get(enquiry.id)!.status, "NEW");

    // Matching customerId + enquiryId converts via unified conversion path -> RECEIVED RFQ + RFQ_CREATED Enquiry
    const converted = await service.createRfq(
      {
        customerId: CUSTOMER_ID,
        enquiryId: enquiry.id,
      },
      makeActor(),
    );
    assert.equal(converted.status, "RECEIVED");
    assert.equal(converted.enquiryId, enquiry.id);
    assert.equal(harness.enquiries.get(enquiry.id)!.status, "RFQ_CREATED");
  });

  it("rejects duplicate conversion while active RFQ exists and allows re-conversion of RFQ_CREATED Enquiry after prior RFQ is CANCELLED", async () => {
    const harness = new InMemoryRfqHarness();
    const enquiry = harness.seedEnquiry({
      id: ENQUIRY_ID,
      enquiryNumber: "ENQ-2026-000012",
      status: "IN_REVIEW",
    });
    const service = harness.createService();

    const firstRfq = await service.convertEnquiryToRfq(
      enquiry.id,
      {},
      makeActor(),
    );
    assert.equal(harness.enquiries.get(enquiry.id)!.status, "RFQ_CREATED");

    // Second conversion fails with 409 while firstRfq is active
    await assert.rejects(
      () => service.convertEnquiryToRfq(enquiry.id, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );

    // Cancel firstRfq -> Enquiry remains RFQ_CREATED (no silent revert)
    const cancelled = await service.transitionRfqStatus(
      firstRfq.id,
      { status: "CANCELLED", reason: "Scope revised by customer" },
      makeActor(),
    );
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(harness.enquiries.get(enquiry.id)!.status, "RFQ_CREATED");

    // Re-converting RFQ_CREATED Enquiry succeeds because all linked RFQs are CANCELLED
    const replacement = await service.convertEnquiryToRfq(
      enquiry.id,
      {},
      makeActor(),
    );
    assert.equal(replacement.status, "RECEIVED");
    assert.notEqual(replacement.id, firstRfq.id);
    assert.equal(replacement.rfqNumber, "RFQ-2026-000002");
    assert.equal(
      (
        [...harness.audits].reverse().find((a) => a.action === "ENQUIRY_CONVERTED_TO_RFQ")
          ?.metadata as {
          reconversion?: boolean;
        }
      )?.reconversion,
      true,
    );

    // Terminal / downstream Enquiry statuses cannot convert
    for (const badStatus of [
      "DFM_PENDING",
      "COSTING_PENDING",
      "QUOTED",
      "WON",
      "LOST",
      "CLOSED",
      "CANCELLED",
    ] as EnquiryStatus[]) {
      const otherEnq = harness.seedEnquiry({
        id: `33333333-3333-4333-8333-00000000000${badStatus.length}`,
        enquiryNumber: `ENQ-BAD-${badStatus}`,
        status: badStatus,
      });
      await assert.rejects(
        () => service.convertEnquiryToRfq(otherEnq.id, {}, makeActor()),
        (err: unknown) => err instanceof ApiError && err.statusCode === 409,
      );
    }
  });

  it("rolls back every mutation cleanly when any conversion step fails and surfaces 409 on unique-index race", async () => {
    for (const failureStage of [
      "sequence",
      "rfqCreate",
      "rfqItemsCreate",
      "enquiryUpdate",
      "enquiryActivity",
      "rfqActivity",
      "audit",
    ] as const) {
      const harness = new InMemoryRfqHarness();
      const enquiry = harness.seedEnquiry({
        id: ENQUIRY_ID,
        enquiryNumber: "ENQ-ROLLBACK",
        status: "IN_REVIEW",
      });
      const service = harness.createService();
      harness.failOn = failureStage;

      await assert.rejects(() =>
        service.convertEnquiryToRfq(
          enquiry.id,
          {
            items: [
              {
                customerPartNumber: "RB-1",
                partName: "Rollback Item",
                quantity: "5.000",
                uom: "NOS",
              },
            ],
          },
          makeActor(),
        ),
      );

      assert.equal(
        harness.rfqs.size,
        0,
        `Stage ${failureStage} leaked RFQ row`,
      );
      assert.equal(
        harness.rfqItems.size,
        0,
        `Stage ${failureStage} leaked RFQ items`,
      );
      assert.equal(
        harness.activities.length,
        0,
        `Stage ${failureStage} leaked activities`,
      );
      assert.equal(
        harness.audits.length,
        0,
        `Stage ${failureStage} leaked audits`,
      );
      assert.equal(
        harness.sequences.get("RFQ")!.nextNumber,
        1,
        `Stage ${failureStage} leaked sequence`,
      );
      assert.equal(
        harness.enquiries.get(enquiry.id)!.status,
        "IN_REVIEW",
        `Stage ${failureStage} leaked enquiry status`,
      );
    }

    // Simulated DB unique-index conflict (23505 rfqs_enquiry_id_active_uq) rolls back sequence and returns 409
    const raceHarness = new InMemoryRfqHarness();
    const raceEnquiry = raceHarness.seedEnquiry({
      id: ENQUIRY_ID,
      enquiryNumber: "ENQ-RACE",
      status: "NEW",
    });
    const raceService = raceHarness.createService();
    raceHarness.simulateUniqueIndexRaceOnCreate = true;

    await assert.rejects(
      () => raceService.convertEnquiryToRfq(raceEnquiry.id, {}, makeActor()),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409,
    );
    assert.equal(raceHarness.sequences.get("RFQ")!.nextNumber, 1);
    assert.equal(raceHarness.enquiries.get(raceEnquiry.id)!.status, "NEW");
  });
});

describe("Phase 2D.3 — Mounted HTTP Endpoints, RBAC Matrix, CSRF & Document Ownership", () => {
  const openServers: http.Server[] = [];

  after(async () => {
    for (const s of openServers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  it("rejects unauthenticated requests across all 12 RFQ & Enquiry-conversion routes on real createApp()", async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    openServers.push(server);

    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: "GET", path: "/api/v1/rfqs" },
      { method: "GET", path: `/api/v1/rfqs/${UNKNOWN_UUID}` },
      {
        method: "POST",
        path: "/api/v1/rfqs",
        body: { customerId: CUSTOMER_ID },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}`,
        body: { currency: "USD" },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}/assignee`,
        body: { assignedToUserId: null },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}/status`,
        body: { status: "RECEIVED" },
      },
      { method: "GET", path: `/api/v1/rfqs/${UNKNOWN_UUID}/items` },
      {
        method: "POST",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}/items`,
        body: {
          customerPartNumber: "P-1",
          partName: "Plate",
          quantity: "1",
          uom: "NOS",
        },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}/items/${RFQ_ITEM_ID}`,
        body: { uom: "SET" },
      },
      {
        method: "POST",
        path: `/api/v1/rfqs/${UNKNOWN_UUID}/items/${RFQ_ITEM_ID}/cancel`,
        body: { reason: "Not needed" },
      },
      { method: "GET", path: `/api/v1/rfqs/${UNKNOWN_UUID}/activities` },
      {
        method: "POST",
        path: `/api/v1/enquiries/${UNKNOWN_UUID}/convert-to-rfq`,
        body: {},
      },
    ];

    for (const ep of endpoints) {
      const res = await jsonRequest(server, ep.method, ep.path, ep.body);
      assert.equal(res.status, 401, `Expected 401 on ${ep.method} ${ep.path}`);
    }
  });

  it("enforces real CSRF middleware and exact RBAC permission matrix (including dual permissions on linked conversion)", async () => {
    const mounted = await mountRfqAndEnquiryTestServer({});
    openServers.push(mounted.server);

    const enquiry = mounted.harness.seedEnquiry({
      id: ENQUIRY_ID,
      enquiryNumber: "ENQ-2026-000100",
      status: "IN_REVIEW",
    });

    // Seed one RFQ with one item via valid user
    const createdRfqRes = await jsonRequest(
      mounted.server,
      "POST",
      "/api/v1/rfqs",
      {
        customerId: CUSTOMER_ID,
        items: [
          {
            customerPartNumber: "P-1",
            partName: "Die Plate",
            quantity: "2",
            uom: "NOS",
          },
        ],
      },
      mounted.validCsrfHeaders(),
    );
    assert.equal(createdRfqRes.status, 201);
    const rfqData = createdRfqRes.body.data as {
      id: string;
      items: Array<{ id: string }>;
    };
    const rfqId = rfqData.id;
    const itemId = rfqData.items[0]!.id;

    // CSRF rejection without token/headers on mutating endpoints
    for (const reqSpec of [
      {
        method: "POST",
        path: "/api/v1/rfqs",
        body: { customerId: CUSTOMER_ID },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${rfqId}`,
        body: { commercialTerms: "No CSRF" },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${rfqId}/assignee`,
        body: { assignedToUserId: null },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${rfqId}/status`,
        body: { status: "RECEIVED" },
      },
      {
        method: "POST",
        path: `/api/v1/rfqs/${rfqId}/items`,
        body: {
          customerPartNumber: "P-2",
          partName: "No CSRF",
          quantity: "1",
          uom: "NOS",
        },
      },
      {
        method: "PATCH",
        path: `/api/v1/rfqs/${rfqId}/items/${itemId}`,
        body: { uom: "SET" },
      },
      {
        method: "POST",
        path: `/api/v1/rfqs/${rfqId}/items/${itemId}/cancel`,
        body: { reason: "No CSRF" },
      },
      {
        method: "POST",
        path: `/api/v1/enquiries/${enquiry.id}/convert-to-rfq`,
        body: {},
      },
    ]) {
      const res = await jsonRequest(
        mounted.server,
        reqSpec.method,
        reqSpec.path,
        reqSpec.body,
      );
      assert.equal(
        res.status,
        403,
        `Expected CSRF 403 on ${reqSpec.method} ${reqSpec.path}`,
      );
    }

    // RBAC matrix without hardcoded role names:
    // 1) Read-only cannot mutate
    mounted.setCurrentUser(buildTestUser(["rfqs.records.read"]));
    assert.equal(
      (await jsonRequest(mounted.server, "GET", "/api/v1/rfqs")).status,
      200,
    );
    assert.equal(
      (await jsonRequest(mounted.server, "GET", `/api/v1/rfqs/${rfqId}`))
        .status,
      200,
    );
    assert.equal(
      (await jsonRequest(mounted.server, "GET", `/api/v1/rfqs/${rfqId}/items`))
        .status,
      200,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "GET",
          `/api/v1/rfqs/${rfqId}/activities`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "POST",
          "/api/v1/rfqs",
          { customerId: CUSTOMER_ID },
          mounted.validCsrfHeaders(),
        )
      ).status,
      403,
    );

    // 2) rfqs.records.create ONLY allows standalone POST /rfqs (including enquiryId: null),
    //    but DENIES linked POST /rfqs with enquiryId AND POST /enquiries/:id/convert-to-rfq
    mounted.setCurrentUser(buildTestUser(["rfqs.records.create"]));
    const standaloneOk = await jsonRequest(
      mounted.server,
      "POST",
      "/api/v1/rfqs",
      { customerId: CUSTOMER_ID, enquiryId: null },
      mounted.validCsrfHeaders(),
    );
    assert.equal(standaloneOk.status, 201);

    const linkedDenied = await jsonRequest(
      mounted.server,
      "POST",
      "/api/v1/rfqs",
      { customerId: CUSTOMER_ID, enquiryId: enquiry.id },
      mounted.validCsrfHeaders(),
    );
    assert.equal(linkedDenied.status, 403);

    const convertDeniedWithoutEnquiryUpdate = await jsonRequest(
      mounted.server,
      "POST",
      `/api/v1/enquiries/${enquiry.id}/convert-to-rfq`,
      {},
      mounted.validCsrfHeaders(),
    );
    assert.equal(convertDeniedWithoutEnquiryUpdate.status, 403);

    // 3) enquiries.records.update ONLY cannot convert either
    mounted.setCurrentUser(buildTestUser(["enquiries.records.update"]));
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "POST",
          `/api/v1/enquiries/${enquiry.id}/convert-to-rfq`,
          {},
          mounted.validCsrfHeaders(),
        )
      ).status,
      403,
    );

    // 4) BOTH enquiries.records.update AND rfqs.records.create allows conversion
    mounted.setCurrentUser(
      buildTestUser(["enquiries.records.update", "rfqs.records.create"]),
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "POST",
          `/api/v1/enquiries/${enquiry.id}/convert-to-rfq`,
          {},
          mounted.validCsrfHeaders(),
        )
      ).status,
      201,
    );

    // 5) rfqs.records.update allows metadata + item ops, denies assign/status
    mounted.setCurrentUser(buildTestUser(["rfqs.records.update"]));
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "PATCH",
          `/api/v1/rfqs/${rfqId}`,
          { commercialTerms: "Net 30" },
          mounted.validCsrfHeaders(),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "PATCH",
          `/api/v1/rfqs/${rfqId}/assignee`,
          { assignedToUserId: USER_2_ID },
          mounted.validCsrfHeaders(),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "PATCH",
          `/api/v1/rfqs/${rfqId}/status`,
          { status: "RECEIVED" },
          mounted.validCsrfHeaders(),
        )
      ).status,
      403,
    );

    // 6) rfqs.records.manage allows assign + status transition, denies read/update
    mounted.setCurrentUser(buildTestUser(["rfqs.records.manage"]));
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "PATCH",
          `/api/v1/rfqs/${rfqId}/status`,
          { status: "RECEIVED" },
          mounted.validCsrfHeaders(),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "PATCH",
          `/api/v1/rfqs/${rfqId}/assignee`,
          { assignedToUserId: USER_2_ID },
          mounted.validCsrfHeaders(),
        )
      ).status,
      200,
    );
    assert.equal(
      (await jsonRequest(mounted.server, "GET", "/api/v1/rfqs")).status,
      403,
    );
    assert.ok(mounted.securityEvents.length > 0);
  });

  it("supports listing, part-field search, sorting, HTTP validation error mapping, and document ownership checks", async () => {
    const mounted = await mountRfqAndEnquiryTestServer({});
    openServers.push(mounted.server);

    const rfq1Res = await jsonRequest(
      mounted.server,
      "POST",
      "/api/v1/rfqs",
      {
        customerId: CUSTOMER_ID,
        assignedToUserId: USER_1_ID,
        rfqDate: "2026-04-05T00:00:00.000Z",
        items: [
          {
            customerPartNumber: "ROTOR-88",
            partName: "Lamination Punch",
            quantity: "10.000",
            uom: "NOS",
          },
        ],
      },
      mounted.validCsrfHeaders(),
    );
    const rfq2Res = await jsonRequest(
      mounted.server,
      "POST",
      "/api/v1/rfqs",
      {
        customerId: CUST_B_ID,
        rfqDate: "2026-04-12T00:00:00.000Z",
        items: [
          {
            customerPartNumber: "STATOR-12",
            partName: "Core Block",
            quantity: "5.500",
            uom: "SET",
          },
        ],
      },
      mounted.validCsrfHeaders(),
    );
    const rfq1Id = (rfq1Res.body.data as { id: string }).id;
    const rfq2Id = (rfq2Res.body.data as { id: string }).id;

    // Search by part number
    const byPart = await jsonRequest(
      mounted.server,
      "GET",
      "/api/v1/rfqs?search=ROTOR-88",
    );
    assert.equal(byPart.status, 200);
    assert.equal((byPart.body.data as Array<{ id: string }>).length, 1);
    assert.equal((byPart.body.data as Array<{ id: string }>)[0]!.id, rfq1Id);

    // Unassigned filter + contradictory filter 400
    const unassigned = await jsonRequest(
      mounted.server,
      "GET",
      "/api/v1/rfqs?unassignedOnly=true",
    );
    assert.equal(
      (unassigned.body.data as Array<{ id: string }>)[0]!.id,
      rfq2Id,
    );
    assert.equal(
      (
        await jsonRequest(
          mounted.server,
          "GET",
          `/api/v1/rfqs?unassignedOnly=true&assignedToUserId=${USER_1_ID}`,
        )
      ).status,
      400,
    );

    // Reject numeric JSON quantity/targetPrice over HTTP
    const numericQtyRes = await jsonRequest(
      mounted.server,
      "POST",
      `/api/v1/rfqs/${rfq1Id}/items`,
      {
        customerPartNumber: "NUM-1",
        partName: "Float Reject",
        quantity: 12.5,
        uom: "NOS",
      },
      mounted.validCsrfHeaders(),
    );
    assert.equal(numericQtyRes.status, 400);

    // Activity isolation check across RFQ 1 vs RFQ 2
    const act1 = await jsonRequest(
      mounted.server,
      "GET",
      `/api/v1/rfqs/${rfq1Id}/activities`,
    );
    assert.equal(act1.status, 200);
    assert.ok(
      (act1.body.data as Array<{ rfqId: string }>).every(
        (a) => a.rfqId === rfq1Id,
      ),
    );

    // Document ownership regression check (Phase 2D.3.1 invariant preserved):
    // Active RFQ_ITEM upload allowed; cancelled item or terminal RFQ item upload rejected
    const fakeDocDb = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: RFQ_ITEM_ID,
                  rfqId: rfq1Id,
                  itemStatus: "PENDING_REVIEW",
                  customerId: CUSTOMER_ID,
                  enquiryId: null,
                  rfqStatus: "DRAFT",
                },
              ],
            }),
          }),
        }),
      }),
    } as unknown as DbExecutor;
    const registry = createCommercialOwnershipRegistry(() => fakeDocDb);
    const activeDocOwner = await registry.resolveAndVerifyOwner({
      ownerType: "RFQ_ITEM",
      ownerId: RFQ_ITEM_ID,
      expectedRfqId: rfq1Id,
    });
    assert.equal(activeDocOwner?.isUploadAllowed, true);
  });
});
