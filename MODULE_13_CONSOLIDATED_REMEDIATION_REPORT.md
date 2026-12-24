# ROLLAMO ENGINEERING ERP — MODULE 13 INVENTORY & FIFO
# CONSOLIDATED REMEDIATION AND FINAL ACCEPTANCE READINESS REPORT

**Repository:** `E:/Codes/Rollamo-ERP`  
**Branch:** `feat/qc`  
**Base HEAD Commit:** `ee2a4caf318ef7c9caccec3eeb159d3f79687b82` (no commits, resets, pushes, or shared-DB migrations executed)  
**Target Audit:** [`MODULE_13_FINAL_ACCEPTANCE_AUDIT.md`](./MODULE_13_FINAL_ACCEPTANCE_AUDIT.md) (`M13-01` through `M13-20`)  
**Migration Added:** `0034_phase13_remediation_hardening.sql` (forward-only; snapshots `0000`–`0034` intact)  

---

## 1. Executive Summary

A consolidated remediation pass was completed across backend services, PostgreSQL migration `0034`, Drizzle schemas, RBAC routes, reporting repositories, frontend Inventory & Reporting modules, and automated unit/PostgreSQL runtime/Vitest regression suites to address findings `M13-01` through `M13-20`.

All Critical and High findings (`M13-01`–`M13-12`) and all Medium database/concurrency/workflow findings (`M13-13`–`M13-19`) were resolved in code and verified with regression tests, while explicitly documenting two narrow cross-module/constraint boundaries that were intentionally preserved (`document_sequences` global table without `organization_id` and `computePeriodLabel` UTC rollover in shared `documentSequence.service.ts`; same-actor receipt/issue/return store reversals vs strict maker-checker on adjustments & write-offs).

---

## 2. Repository & Working-Tree Status Summary

Verified via read-only Git checks after all edits:
- Branch: `feat/qc`
- HEAD: `ee2a4caf318ef7c9caccec3eeb159d3f79687b82`
- `git diff --check`: exited `0` (zero whitespace/conflict errors)
- Database schema invariant: **22** tables and **15** PostgreSQL enums preserved in [`inventory.schema.ts`](backend/src/database/schema/inventory.schema.ts) (`module13InventorySchema.test.ts` passes `22/22` and `15/15`).
- Drizzle schema consistency: `npx drizzle-kit check` (`Everything's fine`) passes cleanly against snapshot `0034`.

---

## 3. Finding-by-Finding Remediation Matrix (`M13-01` – `M13-20`)

| ID | Sev | Area | Remediation Implemented | Key File(s) | Status |
|---|---|---|---|---|---|
| **M13-01** | **CRITICAL** | Frontend Contract | Reduced oversized `limit: 200` lookup queries to `limit: 100` (within backend `.max(100)` Zod bound) across all 5 affected pages. | `InventoryReceiptsPage.tsx`, `InventoryReservationsPage.tsx`, `InventoryIssuesPage.tsx`, `InventoryReturnsAdjustmentsPage.tsx`, `InventoryLedgerPage.tsx` | **RESOLVED** |
| **M13-02** | **HIGH** | Frontend Reports | Fixed `reports.service.ts` (`getExecutiveOverview`, `getCategorySummary`, `getReportDetail`) to wrap cleaned query filters inside `{ params }` instead of passing raw filters as Axios config. | `frontend/src/modules/reports/services/reports.service.ts` | **RESOLVED** |
| **M13-03** | **HIGH** | Security / RBAC | Masked `balanceAfterLotJson.unitCostInr` in `inventory.repository.ts` (`listLedger`) via `maskLedgerSnapshot`, typed nullable `unitCostInr: string | null`, and enforced recursive controller boundary masking (`maskInventoryValuationDeep`) across all `inventory.controller.ts` responses. | `inventory.decimal.ts`, `inventory.types.ts`, `inventory.repository.ts`, `inventory.controller.ts`, `inventory.schema.ts` | **RESOLVED** |
| **M13-04** | **HIGH** | Security / RBAC | Applied `maskInventoryValuationDeep(payload, hasValuationAccess(actor))` uniformly at `inventory.controller.ts` across all mutating endpoints (`createReceipt`, `reverseReceipt`, `applyLotQcDisposition`, `createIssue`, `reverseIssue`, `createReturn`, `reverseReturn`, `createSupplierReturn`, `createAdjustment`, `reverseAdjustment`, `approveAdjustment`). | `backend/src/modules/inventory/inventory.controller.ts` | **RESOLVED** |
| **M13-05** | **HIGH** | Integration / FG | Updated `getLookups()` in `inventory.repository.ts` to join `qcProductionWorkOrders` and return `authoritativeWorkOrderId` as `workOrderId` alongside `qcWorkOrderId`; mandated `qcEligibilityId` on `PRODUCTION_FG_RECEIPT` lines and validated part match, authoritative WO match, `ELIGIBLE` status, and cumulative net-received ceiling (`dispatchedQty` + prior receipts). | `backend/src/modules/inventory/inventory.repository.ts`, `backend/src/modules/inventory/inventoryCore.service.ts` | **RESOLVED** |
| **M13-06** | **HIGH** | QC Disposition | Implemented `FG_ELIGIBILITY_RECEIPT` handler in `applyLotQcDisposition`, validated referenced `qualityInspections` status (`PASSED`/`PARTIALLY_ACCEPTED`, blocking `IN_PROGRESS`/`SUBMITTED`), lotNumber & partId match, emitted dual ledger entries (`QC_ACCEPT_RELEASE`/`QC_PARTIAL_ACCEPT` + `QC_REJECT_SCRAP`) for mixed outcomes, and fixed `assertFractionPolicy4` with `allowZero = true` for optional zero QC components. | `backend/src/modules/inventory/inventoryCore.service.ts`, `backend/src/modules/inventory/inventory.decimal.ts` | **RESOLVED** |
| **M13-07** | **HIGH** | BOM Bridge | Updated `getWorkOrderMaterialRequirements` to convert BOM `totalGrossQuantity` from `bomUom` to inventory `baseUom` via `resolveConversionFactor6Tx` and expose `bomRequiredQty`, `uomConverted`, `remainingToReserveQty`, and conversion warnings. | `backend/src/modules/inventory/inventoryMaster.service.ts` | **RESOLVED** |
| **M13-08** | **HIGH** | Costing / Math | Fixed `reverseIssue` to subtract previously returned cost (`returnedCostOnAlloc4`) before applying `computeProportionalOrResidualCost4` across remaining reversible issue quantity. | `backend/src/modules/inventory/inventoryMovements.service.ts` | **RESOLVED** |
| **M13-09** | **HIGH** | WO UI Panel | Updated `WorkOrderMaterialsPanel` to render `ErrorState` on failed fetches, surface conversion/shortfall warnings, use `remainingToReserveQty` as default action qty, and query active WO reservations to offer explicit `Issue Reserved` vs `FIFO Issue` modals. | `frontend/src/modules/production/components/WorkOrderMaterialsPanel.tsx` | **RESOLVED** |
| **M13-10** | **HIGH** | Frontend Gap | Added dedicated Edit Item modal (`PATCH /api/v1/inventory/items/:id`) to `InventoryItemsPage` & `InventoryItemDetailPage`, and rendered the `Recent Supplier Returns (ISR)` table (plus Adjustment Approve action & partial Return/Adjustment reversal modals) in `InventoryReturnsAdjustmentsPage`. | `InventoryItemsPage.tsx`, `InventoryItemDetailPage.tsx`, `InventoryReturnsAdjustmentsPage.tsx` | **RESOLVED** |
| **M13-11** | **HIGH** | Doc Sequences | Added concurrency-safe `insertIfNotExists` (`ON CONFLICT (document_type) DO NOTHING`) in `documentSequenceRepository` and switched `allocateInventoryDocNumber` 404 fallback + `ensureDefaultsSeeded()` to use it (preserving optional contract compatibility on mocks). | `documentSequence.repository.ts`, `documentSequence.service.ts`, `inventory.repository.ts` | **RESOLVED** |
| **M13-12** | **HIGH** | Reporting | Fixed `netConsumedQty` SQL formula in `inventory_issue_register` & `inventory_production_consumption` to subtract net unreversed returns (`issued - reversed - SUM(rt.returned - rt.reversed)`). | `backend/src/modules/reports/inventoryReports.repository.ts` | **RESOLVED** |
| **M13-13** | **MEDIUM** | Concurrency | Fixed `createSupplierReturn` lock order (`acquireItemLock` before `lockLotsByIds` per item), enforced current-IST expiry sweep (`syncLotExpiryHoldIfPastDueTx`), and validated optional `qualityRejectionId` vendor/part/qty bounds. | `backend/src/modules/inventory/inventoryMovements.service.ts` | **RESOLVED** |
| **M13-14** | **MEDIUM** | QC Lifecycle | Fixed `REINSPECTION_HOLD` hold derivation (`hasQcHold = avail4 === 0n && quar4 > 0n` so partial holds become `PARTIALLY_ACCEPTED` without violating `inv_lots_hold_no_avail_chk`) and fixed `REINSPECTION_RELEASE` under `hasExpiryHold`. | `backend/src/modules/inventory/inventoryCore.service.ts` | **RESOLVED** |
| **M13-15** | **MEDIUM** | Idempotency | Added `idempotencyKey` on `releaseReservation` backed by `inventory_stock_ledger.request_idempotency_key` (`0034` partial index) & `FOR UPDATE` reservation locking; scoped reversal idempotency checks to matching parent target ID; restored full child arrays on replays. | `inventory.schema.ts`, `0034_phase13_remediation_hardening.sql`, `inventory.validation.ts`, `inventoryCore.service.ts`, `inventoryMovements.service.ts` | **RESOLVED** |
| **M13-16** | **MEDIUM** | DB Triggers | Migration `0034` adds `fn_guard_inv_lot_integrity` (blocks `DELETE`, locks immutable lot core/cost columns, blocks expired available qty), `fn_guard_inv_tx_doc_immutable` across all 8 transaction doc/allocation tables, `FOR UPDATE` locking in all 4 ceiling triggers, `expiry_date < ist_today` check on `ret_rev_alloc`, item key immutability once transacted, and same-lot/org check on `reverses_ledger_id`. | `backend/src/database/migrations/0034_phase13_remediation_hardening.sql`, `backend/src/database/migrations/meta/0034_snapshot.json` | **RESOLVED** |
| **M13-17** | **MEDIUM** | RBAC / Authz | Enforced `POST /adjustments/:id/approve` & `SCRAP_WRITE_OFF` `inventory.adjustments.approve` guard + maker-checker (`adjustedByUserId !== actor.userId` unless `SUPER_ADMIN` / `*`), tightened `GET /receipts` / `/transactions-summary` / `/lookups` permissions, aligned `reports.authz.ts` `canReadInventory`, and aligned frontend routes & `InventoryNavTabs` (`returns`, `supplier_returns`, `adjustments`, `receipts`). *(Note: maker-checker non-self-reversal applies to adjustments & write-offs; receipt/issue/return store reversals allow same-user correction by store staff.)* | `inventory.routes.ts`, `inventoryMovements.service.ts`, `reports.authz.ts`, `router/index.tsx`, `InventoryNavTabs.tsx` | **RESOLVED** *(with adjustment-scoped maker-checker note)* |
| **M13-18** | **MEDIUM** | Expiry / WO | Enforced current-IST expiry evaluation on `createReceipt` and `createIssue`, restricted WO reservation/issue to `['RELEASED', 'IN_PROGRESS', 'ON_HOLD']`. *(Cross-module `document_sequences.organization_id` remains global by shared Modules 4–26 schema design.)* | `inventoryCore.service.ts`, `inventoryMovements.service.ts` | **RESOLVED** *(global `document_sequences` preserved)* |
| **M13-19** | **MEDIUM** | Reporting / UI | Implemented allowlisted `filters.sortBy` ordering across all 16 inventory reports, joined `raw_materials` / `raw_material_sizes` on `inventory_production_returns`, filtered `onHand > 0` on `inventory_expiry_near_expiry`, added pagination/status/search filters across Receipts/Reservations/Issues/Returns, hid Cost INR inputs when `!canViewVal`, and added chart visualization on `InventoryReportsPage.tsx`. | `inventoryReports.repository.ts`, `inventoryMaster.service.ts`, frontend Inventory pages | **RESOLVED** |
| **M13-20** | **LOW** | Hygiene | Applied `assertFractionPolicy4` consistently across reversals/returns/supplier-returns/QC/adjustments, replaced `limit: 1000` internal helper caps with `unbounded: true` + `id` single-record queries, removed dead `remainderNonZero` variable, and converted `listItemConfigs`/`listLots` valuation to BigInt. *(Shared `documentSequence.service.ts` `computePeriodLabel` UTC rollover & `deriveLotQualityStatus` SQL CHECK parity preserved.)* | `inventory.decimal.ts`, `inventory.repository.ts`, `inventoryMaster.service.ts`, `inventoryCore.service.ts`, `inventoryMovements.service.ts` | **RESOLVED** *(shared sequence helper preserved)* |

---

## 4. Schema & Forward-Only Migration `0034`

[`0034_phase13_remediation_hardening.sql`](backend/src/database/migrations/0034_phase13_remediation_hardening.sql) was generated cleanly via Drizzle Kit from [`inventory.schema.ts`](backend/src/database/schema/inventory.schema.ts) (maintaining the 22-table / 15-enum boundary) and extended with PostgreSQL PL/pgSQL hardening:
- Schema DDL: `inventory_adjustments.approved_by_user_id`, `inventory_adjustments.approved_at`, `inventory_stock_ledger.request_idempotency_key`, and unique partial index `inv_ledger_res_req_idem_idx` (enabling idempotent reservation release without adding a 23rd table).
- DB triggers added/updated:
  - `fn_guard_inv_adjustment_lifecycle`: permits single one-time approval stamping on `POSTED` adjustments while locking quantities/costs/reason.
  - `fn_guard_inv_item_config_integrity`: locks `item_key` alongside `base_uom` once transactions exist.
  - `fn_guard_inv_lot_integrity` (`BEFORE INSERT OR UPDATE OR DELETE`): blocks lot deletion, locks immutable lot identity/cost/received columns, and forbids positive `available_qty` past `expiry_date < ist_today`.
  - `fn_guard_inv_tx_doc_immutable` (`BEFORE UPDATE OR DELETE`): blocks deletes and locks header/quantity/cost identity fields (including receipt `source_reference` & `notes`) on all 8 document/allocation tables.
  - `FOR UPDATE` locking in `fn_guard_inv_rcpt_rev_line_ceiling`, `fn_guard_inv_iss_rev_alloc_ceiling`, `fn_guard_inv_ret_alloc_ceiling`, and `fn_guard_inv_ret_rev_alloc_ceiling` (plus `expiry_date < ist_today` enforcement).
  - `fn_guard_inv_ledger_consistency`: enforces `reverses_ledger_id` organization/item/lot consistency.

---

## 5. Verification Results (Post-Final-Edit Runs)

| Check | Command | Observed Result |
|---|---|---|
| **Backend TypeScript & Build** | `Set-Location backend; npx tsc --noEmit; npm run build` | **PASSED** (Exit `0`) |
| **Drizzle Schema Check** | `Set-Location backend; npx drizzle-kit check` | **PASSED** (`Everything's fine`) |
| **Targeted Module 13 Backend Suite** | `Set-Location backend; npx tsx --test src/tests/module13InventoryUnit.test.ts src/tests/module13InventorySchema.test.ts src/tests/module13InventoryPostgresRuntime.test.ts` | **PASSED**: **7/7 tests passed** across **3/3 suites** (`0` failed, `0` skipped, `0` cancelled; isolated PostgreSQL 18.1 cluster through migration `0034`) |
| **Full Backend Suite** | `Set-Location backend; npm test` (`node --import tsx --test "src/tests/**/*.test.ts"`) | **392/393 passed** across **120 suites** (`0` skipped, `0` cancelled). The sole failure (`module25ReportsPostgresRuntime.test.ts:260`) was Windows `EPERM` on `fs.rmSync` temp directory cleanup in the `after` hook under parallel PG load. |
| **Module 25 PG Runtime Re-Run** | `Set-Location backend; npx tsx --test src/tests/module25ReportsPostgresRuntime.test.ts` | **PASSED**: **2/2 tests passed** (`0` failed, `0` skipped) |
| **Frontend Typecheck** | `Set-Location frontend; npm run typecheck` | **PASSED** (Exit `0`) |
| **Frontend Lint** | `Set-Location frontend; npm run lint` | **PASSED** (`0` errors; `2` pre-existing warnings in `BomLineFormModal.tsx` & `BomCreatePage.tsx`) |
| **Frontend Build** | `Set-Location frontend; npm run build` | **PASSED** (`2593` modules transformed) |
| **Frontend Full Vitest Suite** | `Set-Location frontend; npm run test` | **PASSED**: **33/33 test files passed**, **193/193 tests passed** (`module13Inventory.test.tsx`: **4/4 passed**) |

*(Safety attestation: No shared, staging, or production database was modified; no migrations were applied outside ephemeral PostgreSQL 18.1 test clusters; no commits, pushes, resets, stashes, or discards were performed.)*
