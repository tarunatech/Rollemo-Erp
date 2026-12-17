# Rollamo Engineering ERP — Bill of Materials (BOM) Module Design

**Status:** Approved Phase 1 Design Specification (Ready for Phase 2 Implementation)  
**Source of Truth:** Phase 0 Read-Only Audit + Approved Phase 1 Design Decisions (`feat/raw-materials`)  
**Next Available Migration Index:** `0013` (following `0012_phase2p_sales_orders.sql`)

---

## Legend: Separation of Fact vs Approved Design

- **Verified Existing Behavior:** Directly observed in the current repository source files.
- **Approved Design Specification:** Finalized BOM architecture, schemas, constraints, and APIs approved for Phase 2 implementation.

---

## 1. Existing Architecture Findings (Verified)

Re-verified against the current codebase:

- **Item Master `parts` ([itemMaster.schema.ts](../backend/src/database/schema/itemMaster.schema.ts#L138-L185)):**
  - `rawMaterialId` (`uuid`), `rawMaterialSizeId` (`uuid`), and `weightPerPieceKg` (`numeric(12,4) > 0`) are currently **`NOT NULL`**.
  - Composite FK `parts_size_material_fk` enforces `(rawMaterialSizeId, rawMaterialId) → (rawMaterialSizes.id, rawMaterialSizes.rawMaterialId)`.
  - No `item_type` or `uom` column exists on `parts`.
- **Sales Orders ([salesOrders.schema.ts](../backend/src/database/schema/salesOrders.schema.ts#L278-L330)):**
  - `sales_order_items` has **no `parts.id` foreign key**; lines anchor to `quotation_items`, `rfq_items`, `costing_sheets`, `dfm_reviews`, and `engineering_drawing_revisions` with frozen text snapshots (`customerPartNumber`, `partName`, `drawingReference`, `drawingRevisionCode`, `uom`, `orderedQuantity`).
- **Revisions & Immutability ([quotation.schema.ts](../backend/src/database/schema/quotation.schema.ts#L65-L72), [0010_phase2g_quotation_immutability.sql](../backend/src/database/migrations/0010_phase2g_quotation_immutability.sql#L16-L44)):**
  - Quotations use integer `revision_number`, `supersedes_quotation_id`, status `DRAFT → ... → SUPERSEDED`, and PostgreSQL `BEFORE UPDATE OR DELETE` triggers to block mutation of non-`DRAFT` rows.
- **Document Numbering ([documentSequences.schema.ts](../backend/src/database/schema/documentSequences.schema.ts#L15-L35), [documentSequence.service.ts](../backend/src/modules/document-sequences/documentSequence.service.ts#L19-L28)):**
  - `document_sequences.document_type` is `varchar(64)` unique (not an enum), allocating `<PREFIX>-<PERIOD>-<ZERO_PADDED_NUM>` via `SELECT ... FOR UPDATE`.
- **RBAC & Audit ([rbac.catalog.ts](../backend/src/database/seeds/rbac.catalog.ts), [auditLogs.schema.ts](../backend/src/database/schema/auditLogs.schema.ts)):**
  - Permissions follow `module.resource.action` (`permissions_key_format_chk`).
  - `auditLogService.record(..., tx)` writes inside `withTransaction`.
- **UOM Convention ([commercial.schema.ts](../backend/src/database/schema/commercial.schema.ts#L172), [rfq.validation.ts](../backend/src/modules/rfqs/rfq.validation.ts#L282-L287)):**
  - Existing commercial tables use `uom: varchar(30)` with default `'NOS'`.

---

## 2. Item Master Compatibility – Additive Extension of `parts` (Approved)

### 2.1 Approved Additive Changes to `parts` (Migration `0013`)
1. **New PostgreSQL enum `part_item_type`:**
   - `'MANUFACTURED' | 'BOUGHT_OUT' | 'ASSEMBLY' | 'SUBASSEMBLY' | 'FINISHED_GOOD'`
2. **New columns on `parts`:**
   - `item_type`: `part_item_type` `NOT NULL DEFAULT 'MANUFACTURED'` (backfills all existing parts as `'MANUFACTURED'` and defaults new parts to `'MANUFACTURED'` unless explicitly specified).
   - `uom`: `varchar(30)` `NOT NULL DEFAULT 'NOS'` (matches `rfq_items.uom` default `'NOS'`).
3. **Make existing raw-material columns nullable:**
   - `raw_material_id`: `uuid NULL`
   - `raw_material_size_id`: `uuid NULL`
   - `weight_per_piece_kg`: `numeric(12,4) NULL`
4. **Database `CHECK` & FK constraints on `parts`:**
   - Keep `parts_size_material_fk` (`(raw_material_size_id, raw_material_id) → raw_material_sizes(id, raw_material_id)`), which in PostgreSQL (`MATCH SIMPLE`) permits both columns to be `NULL`.
   - `parts_material_pair_chk`: `(raw_material_id IS NULL AND raw_material_size_id IS NULL) OR (raw_material_id IS NOT NULL AND raw_material_size_id IS NOT NULL)`
   - `parts_manufactured_fields_chk`: `item_type <> 'MANUFACTURED' OR (raw_material_id IS NOT NULL AND raw_material_size_id IS NOT NULL AND weight_per_piece_kg IS NOT NULL AND weight_per_piece_kg > 0)`
   - `parts_weight_pos_chk`: `weight_per_piece_kg IS NULL OR weight_per_piece_kg > 0`
   - `parts_uom_nonempty_chk`: `char_length(btrim(uom)) > 0`

### 2.2 Classification Rules

| `item_type` | `raw_material_id` & `raw_material_size_id` | `weight_per_piece_kg` | Can Be BOM Parent? | Can Be BOM Component? | Notes |
|---|---|---|---|---|---|
| `MANUFACTURED` (default) | **Required** | **Required (`> 0`)** | Yes | Yes | Preserves 100% of existing Item Master behavior. |
| `BOUGHT_OUT` | Optional (`NULL` allowed) | Optional (`NULL` or `> 0`) | **No** | Yes | Purchased components without raw material bar stock. |
| `ASSEMBLY` | Optional (`NULL` allowed) | Optional (`NULL` or `> 0`) | Yes | Yes | Defined by child `PART` and/or `RAW_MATERIAL_SIZE` BOM lines. |
| `SUBASSEMBLY` | Optional (`NULL` allowed) | Optional (`NULL` or `> 0`) | Yes | Yes | Intermediate assembly consumed by parent BOMs. |
| `FINISHED_GOOD` | Optional (`NULL` allowed) | Optional (`NULL` or `> 0`) | Yes | Optional | Top-level sellable item; may consume child parts and/or direct raw materials. |

---

## 3. Unit of Measure (UOM) Rules (Approved)

- **Convention:** `varchar(30)` with default `'NOS'`, matching `rfq_items.uom`.
- **Canonical Supported UOM Set:**
  - Count/Discrete: `'NOS'` (default), `'PCS'`, `'SET'`
  - Mass: `'KG'`, `'G'`
  - Length: `'MM'`, `'MTR'`
- **Compatibility & Validation:**
  - `PART` BOM lines inherit `component_part.uom`; line `uom` must match `component_part.uom`.
  - `RAW_MATERIAL_SIZE` BOM lines validate material-specific UOM compatibility against the canonical allowlist (`'KG' | 'G' | 'MM' | 'MTR' | 'NOS' | 'PCS'`).
  - **No Automatic Unit Conversion:** Consolidated explosion aggregates identical `(componentType, componentId, uom)` keys. If two BOM lines reference the same component with **incompatible UOMs**, aggregation is prevented (rejected at explosion/validation with a clear conflict error rather than silently converting or summing incompatible units).
- **Precision:** `quantity_per_parent` uses `numeric(14,4)` (`> 0`); `scrap_pct` uses `numeric(7,4)` (`>= 0 AND <= 100`).

---

## 4. BOM Database Architecture (Approved)

Create `backend/src/database/schema/bom.schema.ts` in migration `0013_bom_management.sql`.

### 4.1 `bom_headers`
| Column | Type | Constraints / Rules |
|---|---|---|
| `id` | `uuid` | PK, `defaultRandom()` |
| `bom_number` | `varchar(40)` | `NOT NULL`, unique (`bom_headers_number_uq`), allocated via `document_sequences` (`BOM`) |
| `parent_part_id` | `uuid` | `NOT NULL`, FK → `parts.id` (`ON DELETE restrict`, `ON UPDATE cascade`), unique (`bom_headers_parent_part_uq`) |
| `description` | `text` | Nullable |
| `active_revision_id` | `uuid` | Nullable; composite FK `(active_revision_id, id) → bom_revisions(id, bom_id)` (`ON DELETE restrict`) |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` (soft-deactivation only) |
| `created_by` / `updated_by` | `uuid` | FK → `users.id` (`ON DELETE set null`) |
| `created_at` / `updated_at` | `timestamp with time zone` | `NOT NULL DEFAULT now()` |

- **Header ↔ Active Revision Consistency:**
  1. `bom_revisions` defines `UNIQUE (id, bom_id)` (`bom_revisions_id_bom_uq`).
  2. `bom_headers` enforces composite FK `(active_revision_id, id) → bom_revisions(id, bom_id)` so `active_revision_id` **must belong to the same BOM header**.
  3. A PostgreSQL trigger on `bom_headers` / `bom_revisions` + transactional service logic guarantees that whenever `active_revision_id IS NOT NULL`, the referenced `bom_revisions` row has `status = 'ACTIVE'` (consistent with `bom_revisions_one_active_uq`).

### 4.2 `bom_revisions`
| Column | Type | Constraints / Rules |
|---|---|---|
| `id` | `uuid` | PK, `defaultRandom()` |
| `bom_id` | `uuid` | `NOT NULL`, FK → `bom_headers.id` (`ON DELETE restrict`, `ON UPDATE cascade`) |
| `revision_number` | `integer` | `NOT NULL`, `CHECK (revision_number >= 1)`, unique `(bom_id, revision_number)` |
| `status` | `bom_revision_status` | Enum `'DRAFT' \| 'ACTIVE' \| 'SUPERSEDED'`, `NOT NULL DEFAULT 'DRAFT'` |
| `effective_from` | `date` | Nullable; set on activation if not supplied |
| `notes` | `text` | Nullable |
| `created_by` | `uuid` | FK → `users.id` (`ON DELETE set null`) |
| `created_at` | `timestamp with time zone` | `NOT NULL DEFAULT now()` |
| `activated_by` | `uuid` | Nullable FK → `users.id` (`ON DELETE set null`) |
| `activated_at` | `timestamp with time zone` | Nullable |

- **Constraints & Indexes:**
  - `bom_revisions_id_bom_uq`: `UNIQUE (id, bom_id)`.
  - `bom_revisions_one_active_uq`: Partial unique index on `(bom_id) WHERE status = 'ACTIVE'`.
  - `bom_revisions_active_meta_chk`: `status <> 'ACTIVE' OR (activated_at IS NOT NULL AND activated_by IS NOT NULL)`.

### 4.3 `bom_lines`
| Column | Type | Constraints / Rules |
|---|---|---|
| `id` | `uuid` | PK, `defaultRandom()` |
| `bom_revision_id` | `uuid` | `NOT NULL`, FK → `bom_revisions.id` (`ON DELETE restrict`, `ON UPDATE cascade`) |
| `line_number` | `integer` | `NOT NULL`, `CHECK (line_number >= 1)`, unique `(bom_revision_id, line_number)` |
| `component_type` | `bom_component_type` | Enum `'PART' \| 'RAW_MATERIAL_SIZE'`, `NOT NULL` |
| `component_part_id` | `uuid` | Nullable FK → `parts.id` (`ON DELETE restrict`) |
| `raw_material_id` | `uuid` | Nullable FK → `raw_materials.id` (`ON DELETE restrict`) |
| `raw_material_size_id` | `uuid` | Nullable FK → `raw_material_sizes.id` (`ON DELETE restrict`) + composite FK `(raw_material_size_id, raw_material_id) → raw_material_sizes(id, raw_material_id)` |
| `quantity_per_parent` | `numeric(14,4)` | `NOT NULL`, `CHECK (quantity_per_parent > 0)` |
| `uom` | `varchar(30)` | `NOT NULL DEFAULT 'NOS'`, `CHECK (char_length(btrim(uom)) > 0)` |
| `scrap_pct` | `numeric(7,4)` | `NOT NULL DEFAULT '0.0000'`, `CHECK (scrap_pct >= 0 AND scrap_pct <= 100)` |
| `make_buy` | `bom_make_buy` | Enum `'MAKE' \| 'BUY'`, `NOT NULL` |
| `notes` | `text` | Nullable |
| `created_at` / `updated_at` | `timestamp with time zone` | `NOT NULL DEFAULT now()` |

- **Component Reference Rules & `make_buy` Semantics:**
  - **Duplicate component references allowed:** The same `component_part_id` or `raw_material_size_id` may appear on multiple lines within a revision as long as `(bom_revision_id, line_number)` is unique.
  - `bom_lines_component_xor_chk`: Exactly one component target (`PART` with `component_part_id` only, OR `RAW_MATERIAL_SIZE` with `(raw_material_id, raw_material_size_id)` only).
  - **`make_buy` (`MAKE | BUY`) Retention Rationale:** Unlike `parts.item_type` (intrinsic engineering classification), `bom_lines.make_buy` captures the **line-level sourcing decision** for that BOM. Defaults: `'BUY'` for `RAW_MATERIAL_SIZE` and `BOUGHT_OUT` parts; `'MAKE'` for `MANUFACTURED`, `ASSEMBLY`, `SUBASSEMBLY`, and `FINISHED_GOOD` parts. Valid overrides: a `MANUFACTURED` or `SUBASSEMBLY` part may be set to `'BUY'` (turnkey/subcontracted sourcing in a specific BOM), whereas `BOUGHT_OUT` and `RAW_MATERIAL_SIZE` lines must always be `'BUY'`. Future MRP/Purchasing uses `make_buy = 'MAKE'` to generate Work Orders / explode sub-BOMs and `make_buy = 'BUY'` to generate Purchase Requisitions / POs without further sub-BOM explosion.

---

## 5. BOM Revision Lifecycle, Activation & Immutability (Approved)

- **Lifecycle:** `DRAFT → ACTIVE → SUPERSEDED` (soft-deactivation on `bom_headers.is_active`; **no hard deletion** of BOM headers or revisions).
- **Creation & Cloning:**
  - Creating a BOM creates `bom_headers` + Revision `1` (`DRAFT`).
  - `POST /api/v1/boms/:bomId/revisions` clones all `bom_lines` from the latest revision into `MAX(revision_number) + 1` (`DRAFT`).
- **Activation (`POST /api/v1/boms/:bomId/revisions/:revisionId/activate`):**
  1. Acquire `pg_advisory_xact_lock(hashtext('bom_dependency_graph'))` **first**.
  2. Lock `bom_headers` (`SELECT ... FOR UPDATE`).
  3. Verify target revision is `DRAFT`, has `>= 1` line, **all referenced components (`parts`, `raw_materials`, `raw_material_sizes`) are currently `is_active = true`**, and no cycles exist.
  4. If an `ACTIVE` revision exists, transition it to `SUPERSEDED`.
  5. Transition target revision to `ACTIVE`, update `bom_headers.active_revision_id`, and record `auditLogService.record(..., tx)`.
- **PostgreSQL Immutability Triggers:**
  - `trg_guard_bom_revision_immutability`: Blocks `DELETE` on `bom_revisions`; blocks `UPDATE` on `SUPERSEDED` rows and restricts `ACTIVE` updates strictly to transitioning `ACTIVE → SUPERSEDED`.
  - `trg_guard_bom_line_immutability`: Blocks `INSERT`, `UPDATE`, and `DELETE` on `bom_lines` whenever the parent `bom_revisions.status <> 'DRAFT'`.

---

## 6. Multi-Level BOM & Concurrency-Safe Cycle Prevention (Approved)

- **Prohibited Dependencies:** Direct self-reference (`component_part_id = parent_part_id`), indirect cycles (`A → B → C → A`), and `BOUGHT_OUT` parent parts.
- **Advisory Lock Serialization:**
  - Every transaction that mutates the BOM dependency graph (`POST/PATCH/DELETE` on `DRAFT` `bom_lines` and `POST .../activate` on `bom_revisions`) acquires:
    ```sql
    SELECT pg_advisory_xact_lock(hashtext('bom_dependency_graph'));
    ```
    **at the very start of the transaction, before acquiring any row locks** (`bom_headers`, `bom_revisions`).
  - **Why this prevents concurrent cycles and deadlocks:** Because all graph-modifying transactions serialize on one shared transaction-scoped lock before locking individual BOM headers, two concurrent requests (`A → B` and `B → A`) cannot interleave their cycle checks or acquire row locks in conflicting orders. Read, tree, explosion, and where-used endpoints do not acquire this lock and remain concurrent.

---

## 7. Quantity Calculations, Scrap & BOM Explosion (Approved)

- **Exact Precision Rules:**
  - Never use JavaScript `number` floating-point arithmetic for quantity/scrap calculations.
  - Perform recursive multi-level calculations using exact rational / high-precision scaled `BigInt` (minimum `10^8` intermediate scale, or PostgreSQL `numeric`) throughout all levels.
  - Apply scrap at each relevant component line:
    - $\text{Net Qty}_{\text{line}} = \text{Parent Required Qty} \times \text{quantity\_per\_parent}$
    - $\text{Gross Qty}_{\text{line}} = \text{Net Qty}_{\text{line}} \times \left(1 + \frac{\text{scrap\_pct}}{100}\right)$
    - $\text{Scrap Qty}_{\text{line}} = \text{Gross Qty}_{\text{line}} - \text{Net Qty}_{\text{line}}$
  - **Round only at the final output boundary** (half-up to 4 decimal places, matching `numeric(14,4)`).
- **BOM Explosion:**
  - **Hierarchical Tree (`GET /api/v1/boms/:bomId/tree`):** Full multi-level tree (`maxDepth = 20`) with `netQty`, `scrapPct`, `scrapQty`, `grossQty`, `uom`, `revisionNumber`, and `missingActiveBom` indicator for assemblies without an active BOM.
  - **Consolidated Requirements (`GET /api/v1/boms/:bomId/explosion`):** Aggregates compatible component quantities across duplicate lines and multiple levels by `(componentType, componentId, uom)` with `sourceBomReferences[]`. Rejects incompatible UOM aggregation for the same component with a `409 Conflict` / validation error.
- **Where-Used (`GET /api/v1/boms/where-used/parts/:partId` & `/raw-material-sizes/:sizeId`):**
  - Direct and multi-level upward traversal defaulting to `ACTIVE` revisions (`includeHistorical=true` optional for `SUPERSEDED`/`DRAFT`).

---

## 8. Item Master Deactivation & Sales Order Boundary (Approved)

- **Item Master Deactivation Protection:**
  - Deactivating a `Part`, `Raw Material`, or `Raw Material Size` referenced by an **`ACTIVE`** BOM is **blocked (`409 Conflict`)**.
  - **`DRAFT` BOMs** may retain references to subsequently deactivated items; however, **activating** that `DRAFT` revision is blocked until inactive components are replaced or reactivated.
  - **`SUPERSEDED` BOMs** preserve historical references and never block Item Master deactivation.
- **BOM Deactivation:** Soft-deactivation only (`bom_headers.is_active = false`), preserving `bom_number`, revision history, and audit logs.
- **Sales Order Boundary:** Sales Orders remain untouched; no automatic `customerPartNumber` matching. Future Production/MRP will add an explicit `part_id` / `bom_revision_id` bridge.

---

## 9. Permissions, Audit & API Surface (Approved)

- **Permissions (`rbac.catalog.ts`):** `bom.header.view`, `bom.header.create`, `bom.header.update`, `bom.header.deactivate`, `bom.revision.create`, `bom.revision.activate`, `bom.explosion.view`, `bom.where_used.view`. *(No `bom.header.delete`—soft-deactivation uses `bom.header.deactivate`.)*
- **Document Sequence:** Register `'BOM'` (`prefix: 'BOM'`, `padding: 6`, `resetCycle: 'CALENDAR_YEAR'`) in `documentSequence.service.ts`.
- **Endpoints (`/api/v1/boms`):**
  - `GET /api/v1/boms`, `GET /api/v1/boms/:bomId`, `POST /api/v1/boms`, `PATCH /api/v1/boms/:bomId` *(no `DELETE` endpoint)*
  - `GET /api/v1/boms/:bomId/revisions`, `POST /api/v1/boms/:bomId/revisions`
  - `POST /api/v1/boms/:bomId/revisions/:revisionId/lines`, `PATCH .../:lineId`, `DELETE .../:lineId` *(DRAFT lines only)*
  - `POST /api/v1/boms/:bomId/revisions/:revisionId/activate`
  - `GET /api/v1/boms/:bomId/tree`, `GET /api/v1/boms/:bomId/explosion`
  - `GET /api/v1/boms/where-used/parts/:partId`, `GET /api/v1/boms/where-used/raw-material-sizes/:sizeId`

---

## 10. Frontend Architecture (Approved)

- **Module:** `frontend/src/modules/bom/` (`BomListPage`, `BomDetailPage`, `BomCreateModal`, `BomLineModal`, `BomTreeView`, `BomExplosionTable`, `BomRevisionHistoryTab`, plus lazy Where-Used integration on `PartDetailPage` / `RawMaterialDetailPage`).
- **Performance:** Server-side pagination (`limit: 25`), debounced search, paginated Item Master lookups (never full-table fetches), and lazy tab loading.
