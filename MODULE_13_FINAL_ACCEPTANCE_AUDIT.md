# ROLLAMO MODULE 13 — FINAL INDEPENDENT ACCEPTANCE AUDIT

**Audit Date:** 2026-12-22  
**Repository:** `E:/Codes/Rollamo-ERP`  
**Branch:** `feat/qc`  
**HEAD Commit:** `ee2a4caf318ef7c9caccec3eeb159d3f79687b82`  
**Audit Mode:** Strictly read-only inspection (no source, schema, migration, test, RBAC, or database modifications made during audit)  
**Comparison Baseline:** Approved Phase 1B.2 Domain Design Closure (`22` tables, `15` enums, `11` document sequences) and Phase 1C.0 Database Foundation Preflight  

---

## Executive Summary & Final Verdict

### **VERDICT: `NOT ACCEPTED`**

While the **Module 13 Inventory & FIFO** implementation shows strong structural discipline across its **22-table / 15-enum relational schema**, **migrations `0032` & `0033`**, **BigInt fixed-point write math**, and **automated test pass counts (`391/391` backend, `192/192` frontend)**, independent source-level inspection uncovered **confirmed High/Critical integrity, security, integration, and frontend contract defects** that prevent acceptance until remediated:

1. **Critical/High Frontend API Contract Breakage (5 Pages HTTP 400 + Dropped Report Params):** Five Inventory pages request `limit: 200`, exceeding the backend Zod `.max(100)` ceiling and failing with `400 Validation Failed`; `frontend/src/modules/reports/services/reports.service.ts` also passes query parameters as Axios config instead of `{ params }`, silently dropping filters, pagination, sorting, and search across Report Viewer pages.
2. **High Security & Valuation Masking Leaks:** `GET /inventory/ledger`, `GET /inventory/lots/:id`, and `GET /inventory/items/:id` leak lot `unitCostInr` inside unmasked `balanceAfterLotJson` snapshots, and **10 of 11** mutating Inventory endpoints return unmasked INR cost fields to roles lacking `inventory.valuation.read` (including `QUALITY_HEAD` and `PRODUCTION_MANAGER`). Declared permission `inventory.adjustments.approve` is completely unenforced.
3. **High Accounting/Ledger & Workflow Bugs:**
   - `applyLotQcDisposition` accepts `FG_ELIGIBILITY_RECEIPT` via Zod validation without handling it in service logic, corrupting ledger vs lot state if invoked; mixed accept + reject dispositions omit the `REJECTED` ledger entry; partial `REINSPECTION_HOLD` violates `inv_lots_hold_no_avail_chk`; and `REINSPECTION_RELEASE` under `hasExpiryHold` writes a phantom ledger movement.
   - `reverseIssue` over-allocates cost after partial shop-floor returns (`inventoryMovements.service.ts:1022–1027`).
   - `createSupplierReturn` acquires row locks before `acquireItemLock` (lock-order inversion deadlock risk).
4. **High Production & Quality Integration Gaps:** `GET /inventory/lookups` returns `qc_production_work_orders.id` instead of `production_work_orders.id` on `fgEligibilities` (breaking UI FG receipts with `404`); `PRODUCTION_FG_RECEIPT` can bypass `qcEligibilityId` whenever `workOrderId` is passed; `applyLotQcDisposition` does not verify `quality_inspections.status`; `getWorkOrderMaterialRequirements` compares `bomUom` directly against `baseUom` with no UOM conversion; and `WorkOrderMaterialsPanel.tsx` swallows API errors, over-reserves `remainingToIssueQty`, and bypasses open reservations on FIFO issue.
5. **High Reporting Defect:** `inventory_issue_register` and `inventory_production_consumption` undercount `netConsumedQty` when shop-floor returns are later return-reversed (`inventory_returns.reversed_qty` ignored), and `inventory_production_returns` prints raw `RMS:<uuid>` keys for raw materials.

---

## 1. Repository Identity & Working-Tree Baseline

- **Branch:** `feat/qc`
- **HEAD:** `ee2a4caf318ef7c9caccec3eeb159d3f79687b82`
- **`git diff --check`:** Exited `0` (zero merge markers or whitespace errors).
- **Working Tree State:**
  - **117** tracked modified/staged entries (all pre-existing uncommitted ERP module work preserved alongside Module 13 integration hooks across `backend/src/app.ts`, `documentSequence.service.ts`, `rbac.catalog.ts`, `dashboard/*`, `reports/*`, `production/pages/ProductionWorkspacePage.tsx`, and frontend router/nav).
  - **38** untracked Module 13 files (`0032` & `0033` SQL + snapshots, `inventory.schema.ts`, `backend/src/modules/inventory/*`, `inventoryReports.repository.ts`, `backend/src/tests/module13*`, `frontend/src/modules/inventory/*`, `WorkOrderMaterialsPanel.tsx`, `frontend/src/tests/module13Inventory.test.tsx`).
- **Database Safety:** Migrations `0000`–`0033` have **not** been applied to any shared, staging, or production database; all runtime tests run against disposable local PostgreSQL 18.1 clusters.

---

## 2. Approved Design vs Implemented Schema Mapping (Audit 1)

### 2.1 Enums (`15/15` Exact Match)
Verified in `backend/src/database/schema/enums.ts` (L569–689) and `backend/src/database/migrations/0032_phase13_inventory_fifo.sql` (L1–15):
`inv_item_kind` (2), `inv_stock_stage` (5), `inv_receipt_type` (5), `inv_receipt_status` (3), `inv_lot_qc_status` (5), `inv_qc_app_action` (4), `inv_reservation_source_type` (4), `inv_reservation_status` (5), `inv_issue_type` (3), `inv_issue_status` (3), `inv_return_status` (3), `inv_adjustment_type` (3), `inv_adjustment_status` (2), `inv_ledger_movement_type` (24), `inv_stock_bucket` (8).

### 2.2 Tables (`22/22` Exact Match — No Merges, Renames, Splits, or Omissions)

| # | Approved Phase 1B.2 Table | Implemented Table (`inventory.schema.ts`) | Responsibilities & Key Invariants Preserved | Notable Deltas / Gaps vs Baseline |
|---|---|---|---|---|
| 1 | `inventory_item_configs` | `inventory_item_configs` (L53–138) | XOR `PART` vs `RAW_MATERIAL_SIZE` check, org-scoped UQs, composite FK to `raw_material_sizes(id, raw_material_id)` | Trigger `fn_guard_inv_item_config_integrity` omits `item_key` immutability check |
| 2 | `inventory_uom_conversions` | `inventory_uom_conversions` (L143–189) | Upper/trimmed `from_uom` uniqueness per item, `to_base_factor` `numeric(16,6)` | Immutability trigger blocks edit/delete once used in `inventory_receipt_lines` |
| 3 | `inventory_receipts` | `inventory_receipts` (L194–237) | Header for 5 receipt types, org-scoped WO FK, global vendor FK, idempotency UQ | No DB immutability trigger on header update/delete |
| 4 | `inventory_lots` | `inventory_lots` (L243–347) | Lot buckets, unit cost `numeric(16,4)`, conservation check, FIFO partial index (`available_qty > 0`), no duplicate `part_id`/`raw_material_*` cols | **Added** `has_expiry_hold` + `inv_lots_hold_no_avail_chk` (enhancement); **omitted** `trg_inv_lot_derive_quality_status` DB derivation trigger & immutability trigger on `received_qty`/`unit_cost_inr` |
| 5 | `inventory_receipt_lines` | `inventory_receipt_lines` (L352–432) | 1:1 `lot_id` UQ, `reversed_qty <= base_qty`, cost bounds, org-scoped `qc_eligibility_id` FK | No DB trigger protecting direct SQL updates to `base_qty`/`issued` invariants |
| 6 | `inventory_receipt_reversals` | `inventory_receipt_reversals` (L437–474) | Reversal header + idempotency UQ | Append-only protected by `fn_guard_inv_append_only` |
| 7 | `inventory_receipt_reversal_lines` | `inventory_receipt_reversal_lines` (L479–528) | Per-line & lot reversal (`AVAILABLE` \| `QUARANTINED`), unique `(receipt_reversal_id, receipt_line_id)` | Append-only + `BEFORE INSERT` ceiling trigger (lacks `FOR UPDATE` on parent line under direct SQL) |
| 8 | `inventory_lot_qc_applications` | `inventory_lot_qc_applications` (L533–594) | QC action history, `inv_lot_qc_apps_initial_insp_uq` partial unique index | **Added** `idempotency_key` column & UQ; append-only protected |
| 9 | `inventory_reservations` | `inventory_reservations` (L599–669) | Soft/hard reservation headers (`WORK_ORDER`, `SALES_ORDER`, `MATERIAL_REQUEST`, `MANUAL`), org FKs to WO & SO | **No separate `inventory_reservation_releases` table** (not in Phase 1B.2 22-table list either); releases tracked cumulatively via `released_qty`, `status`, `cancel_reason` + `inventory_stock_ledger` (lacks `idempotency_key` on release) |
| 10 | `inventory_reservation_allocations` | `inventory_reservation_allocations` (L674–716) | Lot-pinned reservation slices, `consumed_qty + released_qty <= allocated_qty` | `ON DELETE CASCADE` from header; relies on service locking + FK checks |
| 11 | `inventory_issues` | `inventory_issues` (L721–808) | FIFO/WO/Reservation issue header, `allow_partial_fulfillment`, `shortfall_qty`, `reversed + returned <= issued` | No DB header trigger |
| 12 | `inventory_issue_allocations` | `inventory_issue_allocations` (L813–869) | FIFO sequence & lot-level cost allocations, `reversed + returned <= issued` | `ON DELETE CASCADE` from header; no direct-SQL trigger |
| 13 | `inventory_issue_reversals` | `inventory_issue_reversals` (L874–913) | Issue reversal header + idempotency UQ | Omitted redundant `status` column (`POSTED`); append-only triggered |
| 14 | `inventory_issue_reversal_allocations` | `inventory_issue_reversal_allocations` (L918–970) | Restored bucket (`AVAILABLE` \| `QUARANTINED`), residual cost tracking | Append-only + `BEFORE INSERT` ceiling & bucket trigger |
| 15 | `inventory_returns` | `inventory_returns` (L975–1031) | Shop-floor return header linked to `issue_id`, `requires_qc` flag | Preserved |
| 16 | `inventory_return_allocations` | `inventory_return_allocations` (L1036–1089) | Per-issue-allocation return slices & `restored_bucket` | `BEFORE INSERT` ceiling & quarantine-routing trigger |
| 17 | `inventory_return_reversals` | `inventory_return_reversals` (L1094–1133) | Return reversal header + idempotency UQ | Append-only triggered |
| 18 | `inventory_return_reversal_allocations` | `inventory_return_reversal_allocations` (L1138–1193) | Return reversal slices drawing from `source_bucket` | Append-only + `BEFORE INSERT` ceiling trigger (**omits raw expiry-date check** if `has_expiry_hold` flag hasn't flipped yet) |
| 19 | `inventory_supplier_returns` | `inventory_supplier_returns` (L1198–1246) | RTV header with vendor, receipt, and org-scoped `quality_rejection_id` FKs | Append-only triggered |
| 20 | `inventory_supplier_return_lines` | `inventory_supplier_return_lines` (L1251–1294) | Lot & bucket (`AVAILABLE` \| `QUARANTINED`) RTV lines | Append-only triggered |
| 21 | `inventory_adjustments` | `inventory_adjustments` (L1299–1370) | `INCREASE`, `DECREASE`, `SCRAP_WRITE_OFF` with `inv_adj_state_chk` & dual idempotency keys | `POSTED -> REVERSED` immutability trigger (`0033` L70–113); non-self-reversal enforced in service |
| 22 | `inventory_stock_ledger` | `inventory_stock_ledger` (L1376–1531) | Immutable movement journal with 15 FKs, JSONB balance snapshot key check | Append-only + `BEFORE INSERT` UOM & JSONB conservation trigger |

### 2.3 Parent Organization-Scoped Composite UQs (`5/5` Verified)
`qc_fg_elig_org_id_uq`, `quality_inspections_org_id_uq`, `quality_rejections_org_id_uq`, `prod_wo_org_id_uq`, and pre-existing `sales_order_headers_id_org_uq` are all present and referenced by composite `(organization_id, <fk>)` constraints.

---

## 3. Document Sequences (Audit 2)

Verified in `backend/src/modules/document-sequences/documentSequence.service.ts` (L40–50) & `backend/src/modules/inventory/inventory.repository.ts` (L107–148). Exactly **11** sequences are registered with `padding: 6`, `resetCycle: 'CALENDAR_YEAR'`, and zero prefix collisions across all 35 ERP sequences:

| Prefix | Document Type | Workflow Calling It | Concurrency Safety | Idempotency |
|---|---|---|---|---|
| `LOT` | `INVENTORY_LOT` | Receipt line creation (`inventoryCore.service.ts:344`) | `SELECT ... FOR UPDATE` on `document_sequences` | Checked pre-lock (`inventoryReceipts.idempotencyKey`) |
| `IRN` | `INVENTORY_RECEIPT` | Receipt creation (`inventoryCore.service.ts:212`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `IRR` | `INVENTORY_RECEIPT_REVERSAL` | Receipt reversal (`inventoryCore.service.ts:471`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `IRV` | `INVENTORY_RESERVATION` | Reservation creation (`inventoryMovements.service.ts:169`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `ISS` | `INVENTORY_ISSUE` | FIFO/WO/Reservation issue (`inventoryMovements.service.ts:723`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `IIR` | `INVENTORY_ISSUE_REVERSAL` | Issue reversal (`inventoryMovements.service.ts:1021`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `IRT` | `INVENTORY_RETURN` | Shop-floor return (`inventoryMovements.service.ts:1264`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `ITR` | `INVENTORY_RETURN_REVERSAL` | Return reversal (`inventoryMovements.service.ts:1540`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `ISR` | `INVENTORY_SUPPLIER_RETURN` | Supplier return (`inventoryMovements.service.ts:1779`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey`) |
| `IAD` | `INVENTORY_ADJUSTMENT` | Stock adjustment (`inventoryMovements.service.ts:1985`) | `SELECT ... FOR UPDATE` | Yes (`idempotencyKey` + `reversalIdempotencyKey`) |
| `ITX` | `INVENTORY_LEDGER` | Every ledger entry (`inventory.repository.ts:170`) | `SELECT ... FOR UPDATE` | Inherited from parent tx |

**Document Sequence Defects Identified:**
- **[HIGH] Race in Unseeded Fallback Auto-Seeding (`inventory.repository.ts:107–138` & `documentSequence.repository.ts:90–103`):** On a fresh unseeded `document_sequences` table, `allocateInventoryDocNumber` catches 404 and calls `documentSequenceRepository.upsert({ ..., nextNumber: 1 }, tx)` which executes `ON CONFLICT DO UPDATE SET next_number = 1`. Two concurrent first requests can reset `next_number` back to `1` and collide (`23505`).
- **[MEDIUM] No `organization_id` Scope in `document_sequences`:** `document_sequences` (`documentSequences.schema.ts:13–34`) is globally keyed by `document_type`; multi-org tenants would share counters and serialize every ledger write on the single `INVENTORY_LEDGER` row.
- **[LOW] UTC Year Rollover vs `Asia/Kolkata`:** `computePeriodLabel()` (`documentSequence.service.ts:59–65`) uses `getUTCFullYear()`, causing Dec 31 18:30–23:59 UTC (Jan 1 IST) numbers to carry the prior calendar year.

---

## 4. Migration & Trigger Verification (Audit 3)

- **Migration Sequence & Snapshots:** `_journal.json` cleanly sequences `0032_phase13_inventory_fifo` (`idx: 32`) -> `0033_phase13_inventory_triggers_and_integrity` (`idx: 33`). Snapshot `prevId` links (`0031 -> 0032 -> 0033`) are intact, schema matches `0033_snapshot.json` 100%, and `npx drizzle-kit check` passes (`Everything's fine`). `0032` defines all `22` tables and `15` enums in valid dependency order.
- **Triggers (`19` `CREATE TRIGGER` statements attached to tables in `0033`, plus updated `CHECK` constraints):**
  - Append-only `BEFORE UPDATE OR DELETE` on all 10 immutable tables (`fn_guard_inv_append_only`).
  - Adjustment lifecycle `BEFORE UPDATE OR DELETE` on `inventory_adjustments`.
  - Master/UOM immutability on `inventory_item_configs` and `inventory_uom_conversions`.
  - Lot UOM & `has_expiry_hold` clear guard on `inventory_lots`.
  - 4 `BEFORE INSERT` ceiling & bucket triggers (`rcpt_rev_line`, `iss_rev_alloc`, `ret_alloc`, `ret_rev_alloc`).
  - Ledger JSONB conservation & UOM check (`fn_guard_inv_ledger_consistency`).
- **Database Integrity Gaps in `0033`:**
  - **[MEDIUM] Direct-SQL Concurrency Race on 4 Ceiling Triggers:** `BEFORE INSERT` triggers (`0033` L279–440) aggregate `COALESCE(SUM(...), 0)` without locking the parent line/allocation row (`FOR UPDATE`). While Express API handlers acquire item/parent locks, concurrent direct SQL inserts under `READ COMMITTED` could breach ceilings.
  - **[MEDIUM] Missing Raw Expiry Check in `fn_guard_inv_ret_rev_alloc_ceiling` (`0033` L442–450):** Checks `has_qc_hold` and `has_expiry_hold`, omitting `expiry_date < ist_today` unlike the issue-reversal and return triggers.
  - **[MEDIUM] Unprotected Mutable Tables & Omitted Triggers vs Phase 1B.2:** No `BEFORE DELETE`/column-immutability triggers protect `inventory_lots` (`received_qty`, `unit_cost_inr`, `item_config_id`), `inventory_receipt_lines`, `inventory_issue_allocations`, `inventory_reservations`, `inventory_issues`, or `inventory_returns` from direct SQL tampering, and `trg_inv_lot_derive_quality_status` from Phase 1B.2 was omitted in favor of `CHECK` `inv_lots_qc_status_chk`.
  - **Depleted Lots & Expiry/QC Separation:** Verified fixed in `0033` L1–3 (`inv_lots_hold_no_avail_chk` + updated `inv_lots_qc_status_chk` allowing depleted lots to retain `has_expiry_hold`/`has_qc_hold`). Minor ambiguity: if a lot ever has `available = 0, reserved > 0, quarantined > 0, has_expiry_hold = true`, `deriveLotQualityStatus()` returns `'PARTIALLY_ACCEPTED'` before checking holds (`inventory.decimal.ts:211–215`).

---

## 5. FIFO Correctness Findings (Audit 4)

- **Ordering & Locking (`inventory.repository.ts:265–317`, `inventoryMovements.service.ts:52–61`):**
  - Service acquires `pg_advisory_xact_lock(hashtext(orgId:itemConfigId))`, locks `inventory_item_configs FOR UPDATE`, locks candidate lots ordered by `inventory_lots.id ASC` (deadlock-free), executes `syncLotExpiryHoldIfPastDueTx`, excludes held/expired/`PENDING_QC`/`REJECTED` lots, and sorts eligible lots deterministically by `(receivedAt ASC, createdAt ASC, id ASC)`.
- **Arithmetic & Cost Allocation (`inventory.decimal.ts`):**
  - Write paths use exact `BigInt` (`scale=4` qty/INR, `scale=6` UOM factors, `HALF_UP` rounding).
  - **Read paths (`inventory.repository.ts:556, 679–684`)** fall back to JS `Number` for on-hand valuation sums.
- **Concrete Concurrency, Locking & Cost Bugs:**
  - **[HIGH] `reverseIssue` Cost Bug After Partial Returns (`inventoryMovements.service.ts:1022–1027`):** `elig4 = issued - reversed - returned`. Passing `elig4` as `remainingQtyBeforeAction4` into `computeProportionalOrResidualCost4` assigns `(totalExtendedCost - alreadyReversedCost)` on the final reversal, absorbing the INR cost of units previously returned via `createReturn`!
  - **[MEDIUM] Lock-Order Inversion in `createSupplierReturn` (`inventoryMovements.service.ts:1738–1747`):** Calls `lockLotsByIds` **before** `acquireItemLock`, risking AB-BA deadlocks against concurrent FIFO operations; also skips `syncLotExpiryHoldIfPastDueTx`.
  - **[MEDIUM] Backdated `issuedAt` / `receivedAt` Bypasses Current IST Expiry (`inventoryMovements.service.ts:517`, `inventoryCore.service.ts:213`):** Uses `getAsiaKolkataTodayIso(issuedAtDate)` instead of current server IST date when sweeping expired lots.

---

## 6. Workflow Coverage Findings (Audit 4 Cont.)

All **15** named workflows have implemented routes and services: FIFO issue, WO issue, reservation, reservation consumption, reservation release (`RELEASE` & `CANCEL`), partial issue, issue reversal, production return, return reversal, supplier return, adjustment, adjustment reversal, expiry quarantine, QC disposition, and FG receipt + receipt reversal.

**Workflow Defects:**
1. **[HIGH] `applyLotQcDisposition` Mishandles `FG_ELIGIBILITY_RECEIPT` & Mixed Accept+Reject (`inventoryCore.service.ts:768–905`):**
   - `lotQcDispositionValidation` (`inventory.validation.ts:199`) allows `actionType: 'FG_ELIGIBILITY_RECEIPT'`, which has **no** `if/else if` branch in `applyLotQcDisposition`; it writes a ledger entry (`QC_ACCEPT_RELEASE`) without updating lot buckets.
   - Mixed `acceptedQty > 0` + `rejectedQty > 0` in `INITIAL_INSPECTION_DISPOSITION` or `REINSPECTION_RELEASE` increments `lot.rejectedQty` without writing a `QC_REJECT_SCRAP` ledger entry.
2. **[MEDIUM] Partial `REINSPECTION_HOLD` Always Fails Check Constraint (`inventoryCore.service.ts:799–807`):** Setting `hasQcHold = true` when `availableQty > 0` violates `inv_lots_hold_no_avail_chk` (`409`).
3. **[MEDIUM] `REINSPECTION_RELEASE` Under `hasExpiryHold` Writes Phantom Ledger Row (`inventoryCore.service.ts:815–838`):** Writes `QC_ACCEPT_RELEASE` on `QUARANTINED` with `+acceptedQty` even though `quarantined_qty` did not change, and clears `hasQcHold = false` even on partial release (`avail4 === 0, quar4 > 0`).
4. **[MEDIUM] Reservation Release Lacks `idempotencyKey`; Idempotency Not Resource-Scoped & Concurrent Create Races (`inventory.validation.ts:235–241`, `inventoryCore.service.ts` / `inventoryMovements.service.ts`):**
   - `POST /reservations/:id/release` has no `idempotencyKey`.
   - Reversal idempotency keys are checked org-wide before matching `:id` (reusing a key on a different ID returns the first entity).
   - `idempotencyKey` lookup runs prior to `acquireItemLock`, so concurrent duplicate requests fail with `409` instead of replaying `200`, and replay payloads on create endpoints omit child lines/lots/allocations.
5. **[LOW] `allowFractionalQty = false` Not Enforced on Reversals, Returns, RTVs, Releases, or QC Dispositions.**

---

## 7. Production & Quality Integration Findings (Audit 5)

Module 11 (`production/*`) and Module 18 (`quality/*`) contain **zero** direct imports or writes into Module 13 (`inventory/*`); integration occurs strictly through Module 13 API endpoints and FK links.

| Integration Area | Implementation Status | Confirmed Gaps / Bugs |
|---|---|---|
| **BOM Material Requirements** | Implemented (`GET /work-orders/:workOrderId/material-requirements`) | **[HIGH]** `inventoryMaster.service.ts:1252–1271` subtracts `baseUom` reserved/issued stock directly from `bomUom` `totalGrossQuantity` without UOM conversion. |
| **WO Reservation & Issue** | Implemented (`WORK_ORDER`, `WORK_ORDER_ISSUE`) | **[MEDIUM]** Only blocks `CANCELLED` WOs (allows issuing to `DRAFT`/`COMPLETED` WOs and non-BOM items); WO completion/cancellation in `production.service.ts` never releases open reservations. |
| **Production Consumption & Return** | Separate manual Inventory actions (`POST /issues`, `POST /returns`) | Shop-floor operation logs (`goodQty`/`scrapQty`) in Module 11 remain decoupled from Inventory consumption; manual return works with `requiresQc` quarantine routing. |
| **FG Receipt & Eligibility** | Implemented (`PRODUCTION_FG_RECEIPT` + `qcEligibilityId`) | **[HIGH]** `GET /inventory/lookups` (`inventory.repository.ts:422–447`) returns `qcFinishedGoodsEligibility.workOrderId` (`qc_production_work_orders.id`) instead of `authoritativeWorkOrderId` (`production_work_orders.id`), causing UI FG receipts to fail `404`; **[HIGH]** `qcEligibilityId` is optional if `workOrderId` is supplied, and does not verify `partId` or `workOrderId` match or `dispatchedQty`. |
| **Incoming QC, Partial Accept, Reinspection, Quarantine, Rejection** | Manual bridge via `POST /lots/:id/qc-disposition` & `POST /supplier-returns` | **[HIGH]** `applyLotQcDisposition` accepts any `qualityInspectionId` in org without verifying `status` (`PASSED`/`PARTIALLY_ACCEPTED`), qty bounds, or non-self-approval; `createSupplierReturn` does not validate `qualityRejectionId` vendor/part/qty ceiling. |

---

## 8. RBAC & Security Findings (Audit 6)

Verified all **30** `inventory.*` permissions in `backend/src/database/seeds/rbac.catalog.ts` (L113–143) against `inventory.routes.ts` and services:

1. **[HIGH] Ledger & Detail Valuation Leak (`inventory.repository.ts:877`, `inventory.decimal.ts:238`):** `listLedger`, `getLotDetail`, and `getItemDetail` mask top-level `unitCostInr`/`extendedCostInr`, but **return `balanceAfterLotJson` unmasked**, exposing `unitCostInr` to `PRODUCTION_MANAGER` and `QUALITY_HEAD`.
2. **[HIGH] Valuation Masking Omitted on 10 Mutation Endpoints:** Only `createIssue` checks `hasValuationAccess`. `POST /receipts`, `/receipts/:id/reverse`, `/lots/:id/qc-disposition`, `/lots/:id/expiry-quarantine`, `/issues/:id/reverse`, `/returns`, `/returns/:id/reverse`, `/supplier-returns`, `/adjustments`, and `/adjustments/:id/reverse` all return raw INR cost fields (`unitCostInr`, `extendedCostInr`, `totalCostInr`, `totalReversedCostInr`) to unauthorized roles (`QUALITY_HEAD`, `PRODUCTION_MANAGER`, etc.).
3. **[MEDIUM] Declared Permission `inventory.adjustments.approve` Never Enforced:** Assigned to `FINANCE_MANAGER`, `STORE_MANAGER`, and `SUPER_ADMIN` (`rbac.catalog.ts:138, 622, 721`) with no route/service check; adjustments post immediately on create.
4. **[MEDIUM] Over-Broad `inventory.stock.read` & Unscoped `/lookups`:** `requireAnyPermission` allows any `inventory.stock.read` holder (e.g., `PRODUCTION_MANAGER`, `QUALITY_HEAD`) to read receipts, supplier returns, and adjustments, while `GET /lookups` returns cross-module Sales Orders, Vendors, and Quality lists.
5. **[MEDIUM] Non-Self-Reversal Missing on Receipt, Issue & Return Reversals:** Only `reverseAdjustment` enforces maker-checker non-self-reversal (note: `reverseAdjustment` checks `actor.roleCodes.includes('SUPER_ADMIN')` rather than `actor.permissions.includes('*')`).
6. **[LOW] Single-Org Assumption & Read Truncation:** `inventory.controller.ts:14` passes `organizationId: null`; detail/dashboard aggregations use `limit: 1000` (`inventoryMaster.service.ts:127, 461, 1203`; `inventory.repository.ts:980`); and `listReturnsAndAdjustments` ignores `page`/search/filter params.

---

## 9. Frontend Completeness Findings (Audit 7)

All Module 13 routes (`/inventory`, `/inventory/items`, `/inventory/items/:id`, `/inventory/lots`, `/inventory/lots/:id`, `/inventory/receipts`, `/inventory/reservations`, `/inventory/issues`, `/inventory/returns-adjustments`, `/inventory/ledger`, `/inventory/reports`) exist and bind to real API services.

**Frontend Defects Identified:**
1. **[CRITICAL] 5 Pages Request `limit: 200` Against Zod `.max(100)`:** `InventoryReceiptsPage.tsx:57`, `InventoryReservationsPage.tsx:35`, `InventoryIssuesPage.tsx:41`, `InventoryReturnsAdjustmentsPage.tsx:54`, and `InventoryLedgerPage.tsx:53` fail with **400 Validation Failed**, breaking item/lot dropdowns in production.
2. **[HIGH] `reports.service.ts` Drops All Query Params (`frontend/src/modules/reports/services/reports.service.ts:63–88`):** Passes `cleanReportParams(params)` instead of `{ params: cleanReportParams(params) }` on `getExecutiveOverview`, `getCategorySummary`, and `getReportDetail`, breaking all filters, search, sorting, and pagination across Reports UI.
3. **[HIGH] `WorkOrderMaterialsPanel.tsx` Bugs (`frontend/src/modules/production/components/WorkOrderMaterialsPanel.tsx`):**
   - Swallows `isError` (L18, L25–32), rendering misleading `<EmptyState />` on failure;
   - `Reserve` sends `remainingToIssueQty` (`required - netIssued`), double-counting existing `woReservedOpenQty` (L76–82);
   - Direct `FIFO Issue` ignores `woReservedOpenQty` (`WORK_ORDER_ISSUE` instead of `RESERVATION_CONSUMPTION`, L95–102);
   - Lacks partial qty/UOM modal and fails to render `shortfallQty` or non-empty `warnings` when requirements exist.
4. **[HIGH] Missing Supplier Returns List & Item Update UI:**
   - `InventoryReturnsAdjustmentsPage.tsx` renders `shopFloorReturns` and `adjustments`, **omitting `supplierReturns`**.
   - Neither `InventoryItemsPage.tsx` nor `InventoryItemDetailPage.tsx` exposes `PATCH /inventory/items/:id` (Edit Item).
5. **[MEDIUM] Router/Tab RBAC Mismatches:**
   - `frontend/src/app/router/index.tsx:1007–1017` omits `inventory.supplier_returns.read` & `inventory.adjustments.read`, blocking access to the Returns & Adjustments tab for users holding only those permissions.
   - Users without `inventory.items.read`/`lots.read`/`stock.read` (e.g., `receipts.read` only) land on `/inventory` where `InventoryNavTabs` shows `Overview` -> `403`.
   - `InventoryReportsPage` permits `inventory.stock.read` on the route/tab, but `GET /reports/categories/inventory` requires `reports.inventory.read` -> `403`.
6. **[MEDIUM/LOW] Incomplete Forms, Missing Pagination & Valuation Leak in Receipt Modal:**
   - `InventoryReceiptsPage.tsx:361–368` shows the `Unit Cost (INR)` field even when `!canViewVal` (hardcoding `'0'`).
   - `InventoryReceiptsPage`, `InventoryReservationsPage`, `InventoryIssuesPage`, and `InventoryReturnsAdjustmentsPage` hardcode `page: 1, limit: 25` without rendering pagination controls or `status`/`vendor`/`workOrder` filters; partial `releaseQty` on reservation release and partial `reverseQty` on return reversal have no input UI (`hardcoded` reason strings on cancel/return reversal/adjustment reversal/expiry hold); `InventoryItemDetailPage` omits `toggleConv` error handling and `recentLedger`; `InventoryLotDetailPage` omits `qcApplications` history and shows all 3 qty boxes regardless of disposition action; `InventoryReportsPage` omits the 2 category charts.

---

## 10. Reporting Findings (Audit 8)

Verified all **16** inventory reports in `backend/src/modules/reports/inventoryReports.repository.ts`, `reports.catalog.ts`, `reports.authz.ts`, `reports.service.ts`, and `dashboard.repository.ts`:

- **Snapshot vs Ledger Correctness:** Ledger reports (`inventory_movement_register`, `inventory_reversal_history`) query append-only `inventory_stock_ledger` (`qty_delta`, `org.timezone` date filter) rather than reconstructing from current lot balances. Stock-on-hand / lot / valuation reports accurately report current live lot balances (`available + reserved + quarantined`).
- **Valuation Authz:** `inventory_fifo_valuation` is strictly blocked (`403`) without `inventory.valuation.read` (`reports.authz.ts:207–213`), and INR columns across category KPIs and report rows return `NULL::float` / `'0'` without `inventory.valuation.read`.
- **Reporting Bugs Identified:**
  1. **[HIGH] `netConsumedQty` Undercount on Reversed Returns (`inventoryReports.repository.ts:290`):** `inventory_issue_register` & `inventory_production_consumption` compute `i.issued_qty - i.reversed_qty - i.returned_qty`, failing to add back `inventory_returns.reversed_qty` (`reverseReturn` updates `inventory_returns.reversed_qty` and `lot.returnReversedQty`, never `inventory_issues.returned_qty`).
  2. **[MEDIUM] `inventory_production_returns` Missing Raw Material Join (`inventoryReports.repository.ts:366`):** `COALESCE(p.part_number, c.item_key)` outputs `RMS:<uuid>` instead of raw material grade/size.
  3. **[MEDIUM] `filters.sortBy` Ignored Across All 16 Reports:** `ReportViewerPage` displays sort columns, but `inventoryReports.repository.ts` always orders by fixed default columns.
  4. **[LOW] Minor Query/Authz Polish:** `inventory_expiry_near_expiry` includes depleted `onHandQty = 0` lots and orders by `received_at` instead of `expiry_date`; `inventory_stock_by_item` / `bucket_breakdown` / `fifo_valuation` run identical SQL (returning `valuationInr` when `canVal`); `reports.authz.ts:103` (`canReadInventory`) checks only `inventory.stock.read` for the Executive Overview Inventory card while catalog/detail accept `items.read`/`lots.read`/`ledger.read`.

---

## 11. Exact Verified Test & Build Results (Audit 9)

All verification suites ran **after final code edits** against disposable PostgreSQL 18.1 / jsdom with **0 skipped, 0 cancelled, 0 failed tests**, confirming zero regressions in Production, Quality, Dashboard, Reports, Documents, and Document Sequences:

| Check / Suite | Command | Exact Result |
|---|---|---|
| **Backend TypeScript Compile** | `cd backend && npx tsc --noEmit && npm run build` | **PASSED** (Exit `0`) |
| **Drizzle Schema Integrity** | `cd backend && npx drizzle-kit check` | **PASSED** (Exit `0`, `Everything's fine`) |
| **Backend Full Test Suite** (`58` test files, `node --test`) | `cd backend && npm test` | **391/391 tests passed**, **120/120 suites passed**, **0 failed**, **0 skipped**, **0 cancelled** |
| — `module13InventorySchema.test.ts` | Included in `npm test` | **2/2 tests passed** (`15` enums, `22` tables) |
| — `module13InventoryUnit.test.ts` | Included in `npm test` | **3/3 tests passed** |
| — `module13InventoryPostgresRuntime.test.ts` | Included in `npm test` | **1/1 comprehensive E2E test passed** |
| — Existing Modules (`Production`, `Quality`, `Dashboard`, `Reports`, `Documents`, `Sequences`, etc.) | Included in `npm test` | **All remaining 385 tests passed** |
| **Frontend Typecheck** | `cd frontend && npm run typecheck` | **PASSED** (Exit `0`, `tsc -b`) |
| **Frontend Lint** | `cd frontend && npm run lint` | **PASSED** (`0` errors; `2` pre-existing warnings in BOM module) |
| **Frontend Production Build** | `cd frontend && npm run build` | **PASSED** (Exit `0`, `2593` modules) |
| **Frontend Full Vitest Suite** | `cd frontend && npm run test` | **33/33 test files passed**, **192/192 tests passed** (incl. `module13Inventory.test.tsx`: **3/3 passed**) |

*(Note on test coverage limitation: `module13InventoryPostgresRuntime.test.ts` seeds active BOM/Routing/QC records directly and did not exercise the `limit: 200` UI dropdown path, `reports.service.ts` query param forwarding in browser E2E, `balanceAfterLotJson` valuation masking check on ledger reads, or `FG_ELIGIBILITY_RECEIPT` actionType.)*

---

## 12. Consolidated Issue Register (Sorted by Severity)

| ID | Sev | Area | Issue Summary | File / Line Reference |
|---|---|---|---|---|
| **M13-01** | **CRITICAL** | Frontend Contract | Five pages request `limit: 200` against backend `.max(100)` Zod cap (`400 Validation Failed`), breaking item/lot dropdowns | `InventoryReceiptsPage.tsx:57`, `InventoryReservationsPage.tsx:35`, `InventoryIssuesPage.tsx:41`, `InventoryReturnsAdjustmentsPage.tsx:54`, `InventoryLedgerPage.tsx:53`, `inventory.validation.ts:91,107` |
| **M13-02** | **HIGH** | Frontend Reports | `reports.service.ts` passes query object as Axios config instead of `{ params }`, dropping all report filters/pagination/search/sort | `frontend/src/modules/reports/services/reports.service.ts:63–88` |
| **M13-03** | **HIGH** | Security / RBAC | `GET /inventory/ledger`, `GET /lots/:id`, `GET /items/:id` leak lot `unitCostInr` in unmasked `balanceAfterLotJson` | `inventory.repository.ts:877`, `inventory.decimal.ts:238` |
| **M13-04** | **HIGH** | Security / RBAC | 10 mutating endpoints (`createReceipt`, `qcDisposition`, `returns`, `supplierReturns`, reversals, adjustments) return unmasked INR costs to unauthorized roles | `inventoryCore.service.ts:403,660,931,1022`, `inventoryMovements.service.ts:1138,1405,1658,1874,2038,2209` |
| **M13-05** | **HIGH** | Integration / FG | `GET /inventory/lookups` returns `qc_production_work_orders.id` instead of `production_work_orders.id` (`404` on FG receipt); `PRODUCTION_FG_RECEIPT` allows bypassing `qcEligibilityId` and skips `partId`/`workOrderId` match | `inventory.repository.ts:422–447`, `inventoryCore.service.ts:195–202,259–297` |
| **M13-06** | **HIGH** | QC Disposition | `applyLotQcDisposition` lacks handler for `FG_ELIGIBILITY_RECEIPT`, omits `REJECTED` ledger row on mixed accept+reject, and never validates `quality_inspections.status` or qty bounds | `inventoryCore.service.ts:725–737,768–905`, `inventory.validation.ts:199` |
| **M13-07** | **HIGH** | BOM Bridge | `getWorkOrderMaterialRequirements` compares `bomUom` vs `baseUom` quantities with no UOM conversion | `inventoryMaster.service.ts:1252–1271` |
| **M13-08** | **HIGH** | Costing / Math | `reverseIssue` over-allocates returned unit cost onto reversal when partial `createReturn` occurred earlier | `inventoryMovements.service.ts:1022–1027` |
| **M13-09** | **HIGH** | WO UI Panel | `WorkOrderMaterialsPanel` swallows API errors, over-reserves `remainingToIssueQty`, and ignores open reservations on FIFO issue | `frontend/src/modules/production/components/WorkOrderMaterialsPanel.tsx:18–32,76–102` |
| **M13-10** | **HIGH** | Frontend Gap | `InventoryReturnsAdjustmentsPage` omits `supplierReturns` table; Item Edit (`PATCH /items/:id`) has no UI | `InventoryReturnsAdjustmentsPage.tsx:324–427`, `InventoryItemsPage.tsx`, `InventoryItemDetailPage.tsx` |
| **M13-11** | **HIGH** | Doc Sequences | `allocateInventoryDocNumber` fallback `upsert` resets `nextNumber = 1` on conflict (`23505` race under concurrent unseeded startup) | `inventory.repository.ts:107–138`, `documentSequence.repository.ts:90–103` |
| **M13-12** | **HIGH** | Reporting | `inventory_issue_register` & `inventory_production_consumption` undercount `netConsumedQty` when returns are return-reversed (`inventory_returns.reversed_qty` ignored) | `inventoryReports.repository.ts:290` |
| **M13-13** | **MEDIUM** | Concurrency | `createSupplierReturn` locks lots before `acquireItemLock` (deadlock risk) and skips expiry check | `inventoryMovements.service.ts:1738–1747` |
| **M13-14** | **MEDIUM** | QC Lifecycle | Partial `REINSPECTION_HOLD` violates `inv_lots_hold_no_avail_chk`; `REINSPECTION_RELEASE` under `hasExpiryHold` writes phantom ledger row & clears `hasQcHold` prematurely | `inventoryCore.service.ts:799–838` |
| **M13-15** | **MEDIUM** | Idempotency | `releaseReservation` has no `idempotencyKey`; reversal idempotency checks are not target-ID scoped; concurrent first retries hit `409`; replays omit child rows | `inventory.validation.ts:235–241`, `inventoryCore.service.ts:161–174,419–431`, `inventoryMovements.service.ts:78–91,495–516,912–923` |
| **M13-16** | **MEDIUM** | DB Triggers | Direct-SQL ceiling triggers lack `FOR UPDATE` locking; `ret_rev_alloc` trigger omits `expiry_date < ist_today`; mutable tables lack SQL triggers & `trg_inv_lot_derive_quality_status` omitted | `0033_phase13_inventory_triggers_and_integrity.sql:279–450` |
| **M13-17** | **MEDIUM** | RBAC / Authz | `inventory.adjustments.approve` unenforced; `inventory.stock.read` over-broad; non-self-reversal missing on receipt/issue/return reversals; frontend router omits `supplier_returns.read`/`adjustments.read` & tab/report 403 mismatches | `rbac.catalog.ts:138`, `inventory.routes.ts`, `frontend/src/app/router/index.tsx:1007–1017`, `InventoryNavTabs.tsx:11–70` |
| **M13-18** | **MEDIUM** | Expiry / WO | Backdated `issuedAt`/`receivedAt` weakens IST expiry sweep; WO issue/reserve allowed on `DRAFT`/`COMPLETED` WOs; `document_sequences` lacks `organization_id` | `inventoryMovements.service.ts:517,716`, `inventoryCore.service.ts:213`, `documentSequences.schema.ts:13–34` |
| **M13-19** | **MEDIUM** | Reporting / UI | `filters.sortBy` ignored across all 16 inventory reports; `inventory_production_returns` shows `RMS:<uuid>`; receipt modal shows Cost input without `valuation.read`; pagination/filters missing on 4 list pages | `inventoryReports.repository.ts:169–495`, `InventoryReceiptsPage.tsx:52,361–368`, `InventoryReservationsPage.tsx`, `InventoryIssuesPage.tsx` |
| **M13-20** | **LOW** | Hygiene | `allowFractionalQty = false` unchecked on reversals/returns/QC; `limit: 1000` cap on detail/dashboard helpers; UTC year rollover in `computePeriodLabel`; `deriveLotQualityStatus` checks `PARTIALLY_ACCEPTED` before hold flags | `inventoryMaster.service.ts:127,461,1203`, `inventory.decimal.ts:211–215`, `documentSequence.service.ts:59–65` |

---

## 13. Final Acceptance Verdict

**Final Decision: `NOT ACCEPTED`**

Module 13 cannot be accepted into production until at minimum the **Critical and High** findings (**M13-01 through M13-12**) — and recommended concurrency/trigger hardening (**M13-13 through M13-18**) — are resolved and covered by regression runtime & UI tests.
