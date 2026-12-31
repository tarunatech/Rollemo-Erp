# Rollamo Engineering ERP — Comprehensive Developer Knowledge Transfer (KT) Guide

**Organization:** Rollamo Die & Tool Pvt. Ltd. (`ROLLAMO ENGINEERING`)  
**Repository:** `E:/Codes/Rollamo-ERP` (`backend/` + `frontend/` TypeScript workspaces)  
**Database:** PostgreSQL with Drizzle ORM & Drizzle Kit (`167` tables across migrations `0000`–`0041`, `526` API endpoints across `37` route files)  
**Operating Model:** Single organization, single operating plant location (`Asia/Kolkata` default operational timezone)

---

## Table of Contents

1. [System Architecture & Core Conventions](#1-system-architecture--core-conventions)
2. [Local Development Setup & Commands](#2-local-development-setup--commands)
3. [End-to-End Business Flow & Module Linkage Map](#3-end-to-end-business-flow--module-linkage-map)
4. [Auth, Security, RBAC, Documents & Notifications Foundation](#4-auth-security-rbac-documents--notifications-foundation)
5. [Commercial Pipeline Modules](#5-commercial-pipeline-modules)
   - [5.1 Customer Master (`/customers`)](#51-customer-master-customers)
   - [5.2 Enquiries (`/enquiries`)](#52-enquiries-enquiries)
   - [5.3 RFQs (`/rfqs`)](#53-rfqs-rfqs)
   - [5.4 Engineering & DFM (`/engineering`)](#54-engineering--dfm-engineering)
   - [5.5 Costing & Estimation (`/costing`)](#55-costing--estimation-costing)
   - [5.6 Quotations (`/quotations`)](#56-quotations-quotations)
   - [5.7 Sales Orders (`/sales-orders`)](#57-sales-orders-sales-orders)
6. [Engineering Master Data, BOM & Routing Modules](#6-engineering-master-data-bom--routing-modules)
   - [6.1 Item Master & Excel Import (`/item-master/*`)](#61-item-master--excel-import-item-master)
   - [6.2 Bills of Materials (`/boms`)](#62-bills-of-materials-boms)
   - [6.3 Manufacturing Routing Plans (`/routing`)](#63-manufacturing-routing-plans-routing)
7. [Production Operations, Machines, Quality & People Modules](#7-production-operations-machines-quality--people-modules)
   - [7.1 Machine Master & Preventive/Corrective Maintenance (`/machines`)](#71-machine-master--preventivecorrective-maintenance-machines)
   - [7.2 People, Shifts, Calendars & Skill Matrix (`/people`)](#72-people-shifts-calendars--skill-matrix-people)
   - [7.3 Quality Management & Phase-by-Phase Production Quality Gates (`/quality`)](#73-quality-management--phase-by-phase-production-quality-gates-quality)
   - [7.4 Vendor Management (`/vendors`)](#74-vendor-management-vendors)
   - [7.5 Material Requirements Planning — MRP (`/mrp`)](#75-material-requirements-planning--mrp-mrp)
   - [7.6 Material Requests (`/material-requests`)](#76-material-requests-material-requests)
   - [7.7 Procurement & GRN (`/procurement`)](#77-procurement--grn-procurement)
   - [7.8 Inventory & FIFO Traceability Control (`/inventory`)](#78-inventory--fifo-traceability-control-inventory)
   - [7.9 Work Orders & Shop Floor (`/production`)](#79-work-orders--shop-floor-production)
   - [7.10 Dispatch & Delivery Challan (`/dispatch`)](#710-dispatch--delivery-challan-dispatch)
   - [7.11 Finance, GST, Sales & Purchase Invoicing (`/finance`)](#711-finance-gst-sales--purchase-invoicing-finance)
8. [Executive Cockpit, BI Reports & Governance Modules](#8-executive-cockpit-bi-reports--governance-modules)
   - [8.1 Dashboard & Executive Cockpit (`/`)](#81-dashboard--executive-cockpit-)
   - [8.2 Reports & Business Intelligence (`/reports`)](#82-reports--business-intelligence-reports)
   - [8.3 Settings, RBAC Governance & Audit Ledger (`/settings`, `/admin/*`)](#83-settings-rbac-governance--audit-ledger-settings-admin)
9. [Document Numbering Sequences & Seeded Roles Matrix](#9-document-numbering-sequences--seeded-roles-matrix)
10. [Developer Gotchas & Architectural Rules](#10-developer-gotchas--architectural-rules)

---

## 1. System Architecture & Core Conventions

### 1.1 Tech Stack

| Layer | Technologies (`package.json`) |
|---|---|
| **Backend** | Node.js ESM (`tsx`), Express `^5.3.0`, TypeScript `^7.0.2`, Zod `^4.6.7`, `pino` + `pino-http` |
| **Database** | PostgreSQL (`pg ^8.23.1`), Drizzle ORM `^0.45.4`, Drizzle Kit `^0.31.11` |
| **Auth & Security** | `argon2` (`argon2id`), `jsonwebtoken` (HS256 access tokens), `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, HMAC-SHA256 CSRF |
| **Files & PDFs** | `busboy` streaming multipart uploads, SHA-256 checksum verification, `LocalStorageProvider`, `pdfkit`, `pdfjs-dist` |
| **Realtime** | `socket.io ^4.8.4` |
| **Frontend** | React `^19.3.1`, TypeScript `~5.9.3`, Vite `^8.3.5`, Tailwind CSS v4, TanStack React Query `^5.105.3`, Zustand `^5.0.16`, Axios `^1.21.0`, React Hook Form + Zod, React Router DOM `^7.18.5` |
| **Testing** | Backend: `node --test` + `tsx` against disposable local `initdb`/`pg_ctl` PostgreSQL clusters. Frontend: `vitest ^5.1.2` + `jsdom` |

### 1.2 Standard Backend Module Pattern

Every module under `backend/src/modules/<module>/` follows a clean layered architecture:

1. **`*.routes.ts`** — Express router applying `requireAuth`, `requireCsrf` (on state-changing methods), `requirePermission` / `requireAnyPermission`, and `validateRequest(zodSchema)`. Mounted under `/api/v1/...` in `backend/src/app.ts`.
2. **`*.validation.ts`** — Zod schemas validating `params`, `query`, and `body`. Returns `400 Bad Request` via `validateRequest` on invalid payloads.
3. **`*.controller.ts`** — Wrapped in `asyncHandler`, extracts typed actor context (`req.user.id`, `req.ip`, `req.headers['user-agent']`, `authenticatedUser`), calls service, returns `{ success: true, data, meta? }`.
4. **`*.service.ts`** — Owns business rules, multi-step database transactions (`withTransaction`), segregation-of-duties checks, PostgreSQL advisory locks (`pg_try_advisory_xact_lock`), document sequence allocation, `auditLogService.record(..., tx)`, and `notificationService` events.
5. **`*.repository.ts`** — Drizzle ORM & raw SQL queries supporting an optional `tx?: DbExecutor` so services can share one atomic transaction.
6. **Database Guarantees** — Critical integrity invariants live **inside PostgreSQL** (CHECK constraints, partial unique indexes, `DEFERRABLE INITIALLY DEFERRED` constraint triggers, `btree_gist` exclusion constraints, and `BEFORE UPDATE/DELETE` immutability triggers), not just application code.

### 1.3 Standard Frontend Module Pattern

Every module under `frontend/src/modules/<module>/` follows:

- `types/*.types.ts` — API DTOs matching backend responses.
- `services/*.service.ts` — Thin Axios wrappers using `apiGet`, `apiGetPaginated`, `apiPost`, `apiPatch`, `apiPut`, `apiDelete` (`@/services/api/apiClient`) and centralized paths (`@/services/api/endpoints`).
- `hooks/use*.ts` — TanStack React Query queries and mutations using `QUERY_KEYS` (`@/constants/queryKeys`) and invalidating related cross-module keys (`dashboard`, `quality`, etc.) on mutations.
- `components/` & `pages/` — Rollamo design tokens (`#F5B800` gold primary actions, `#1E1F22` charcoal contrast, `#004B57` link accents, `#E5E2DA` warm borders, `#FAF9F5` muted surfaces).
- Routing & RBAC hints: Registered in `frontend/src/app/router/routes.ts`, lazy-loaded via `lazyPages.ts`, guarded by `<ProtectedRoute requiredPermissions={[...]} />` in `router/index.tsx`, and surfaced in `frontend/src/app/config/navigation.ts`. *(UI permission checks are UX hints only; backend routes enforce RBAC authoritatively.)*

---

## 2. Local Development Setup & Commands

### Backend (`e:\Codes\Rollamo-ERP\backend`)

```powershell
npm run typecheck       # tsc --noEmit
npm run build           # Compile TypeScript to dist/
npm run db:status       # npx drizzle-kit check (schema vs snapshots)
npm run db:generate     # Generate next migration from schema changes
npm run db:migrate      # Apply migrations to configured DATABASE_URL / MIGRATION_DATABASE_URL
npm run db:seed         # Seed INITIAL_PERMISSIONS and INITIAL_ROLES from rbac.catalog.ts
npm run db:bootstrap-admin # CLI interactive creation of initial SUPER_ADMIN user
npm run dev             # Hot-reload backend server via tsx watch
npm test                # Run all backend tests sequentially/standard (use --test-concurrency=1 for full suite)
```

### Frontend (`e:\Codes\Rollamo-ERP\frontend`)

```powershell
npm run typecheck       # tsc -b
npm run lint            # eslint .
npm test                # vitest run
npm run build           # tsc -b && vite build
npm run dev             # Vite dev server (default http://localhost:5173)
```

> **Important Note on Testing:** Backend PostgreSQL runtime tests (`*PostgresRuntime.test.ts`) automatically spin up a temporary `initdb` + `pg_ctl` PostgreSQL instance in `os.tmpdir()` and run migrations `0000` through `0041`. They **never touch your dev or Supabase database**. Make sure PostgreSQL binaries (`initdb`, `pg_ctl`) are on `PATH`.

---

## 3. End-to-End Business Flow & Module Linkage Map

```mermaid
flowchart TD
    C["2. Customers (/customers)"] --> ENQ["3. Enquiries (/enquiries)"]
    ENQ -->|"Convert to RFQ (ENQ -> WON / RFQ Created)"| RFQ["4. RFQs (/rfqs)"]
    RFQ -->|"UNDER_REVIEW / FEASIBILITY_PENDING unlocks item"| DFM["9. Engineering & DFM (/engineering)"]
    DFM -->|"Approve DFM -> item DFM_APPROVED"| COST["5. Costing & Estimation (/costing)"]
    DFM -.->|"Reopen DFM -> records Invalidation & Notification"| COST
    COST -->|"Approve Sheet -> locks snapshot for commercial quoting"| QT["10. Quotations (/quotations)"]
    QT -->|"Issue (SHA-256 PDF Lock) -> Send -> Customer Accept"| SO["17. Sales Orders (/sales-orders)"]

    V["16. Vendors (/vendors)"] -->|"Verified supplier links & POs"| IM["6. Item Master (/item-master/*)"]
    IM -->|"Composite FK Raw Material+Size -> Manufactured Parts"| BOM["7. Bills of Materials (/boms)"]
    IM -->|"Part + Active BOM Link"| RTG["8. Manufacturing Routing Plans (/routing)"]
    BOM -->|"bomRevisionId link"| RTG

    SO -->|"Confirmed Demand"| MRP["10. MRP (/mrp)"]
    BOM -->|"Multi-level Explosion"| MRP
    MRP -->|"Shortages"| MR["14. Material Requests (/material-requests)"]
    MR -->|"Purchase Requisition"| PROC["15. Procurement & GRN (/procurement)"]
    V -->|"Vendor Master"| PROC
    PROC -->|"GRN Post (RAW_MATERIAL lots)"| INV["13. Inventory & FIFO (/inventory)"]
    MR -->|"FIFO Issue to Production"| INV

    M["12. Machines & Maintenance (/machines)"] -->|"Active non-held machines"| RTG
    P["21. People, Shifts & Skills (/people)"] -->|"Skill & Proficiency requirements"| RTG
    M -->|"Breakdown / PM blockingHoldActive locks allocation"| WO["11. Work Orders & Shop Floor (/production)"]
    P -->|"Shift snapshot stamped on QC inspections & skill checks"| Q["18. Quality Control (/quality)"]
    RTG -->|"Instantiate Work Order (Frozen Snapshot)"| WO
    WO <-->|"Mandatory Per-Phase QC Gate & Handover"| Q
    Q -->|"Final QC Pass + COC -> qc_finished_goods_eligibility"| INV
    INV -->|"FINISHED_GOOD FIFO Lots + QC Eligibility"| DISP["20. Dispatch & Delivery Challan (/dispatch)"]
    DISP -->|"Updates dispatched_quantity / fulfilled_quantity"| SO
    DISP -->|"Dispatched Qty Cap"| FIN["22. Finance & GST Invoicing (/finance)"]
    PROC -->|"GRN Qty Cap (Purchase Invoice)"| FIN

    DASH["1. Dashboard Cockpit (/)"] -->|"Aggregates live RBAC-scoped KPIs & Alerts across all active modules"| ALL["All Modules"]
    REP["25. Reports & BI (/reports)"] -->|"20+ Live SQL Register & Analytics Reports"| ALL
    SET["26. Settings, RBAC & Audit Ledger (/settings)"] -->|"Sequences, Permissions, Users, Immutable Audit Logs"| ALL
```

### Currently Implemented vs Deferred Modules (v3.0 Architecture Scope)

- **Implemented End-to-End:** Auth & Sessions, Module 1 Dashboard (`/`), Module 2 Customers (`/customers`), Module 3 Enquiries (`/enquiries`), Module 4 RFQs (`/rfqs`), Module 5 Costing (`/costing`), Module 6 Item Master & Excel Import (`/item-master/*`), Module 7 BOM (`/boms`), Module 8 Manufacturing Routing Plans (`/routing`, including 9 `DRAFT` plans seeded from Excel `PARTS_SETUP`), Module 9 Engineering & DFM (`/engineering`), Module 10 MRP (`/mrp`), Module 11 Work Orders & Shop Floor (`/production`), Module 12 Machine Master & Preventive/Corrective Maintenance (`/machines`), Module 13 Inventory & FIFO Traceability (`/inventory`), Module 14 Material Requests (`/material-requests`), Module 15 Procurement & GRN (`/procurement`), Module 16 Vendor Management (`/vendors`), Module 17 Sales Orders + Fulfillment Remediation (`/sales-orders`), Module 18 Quality Management + Phase-by-Phase Production Quality Gates (`/quality`), Module 20 Dispatch & Delivery Challan (`/dispatch`), Module 21 Employees, Shifts, Calendars & Skill Matrix (`/people`), Module 22 Finance, GST, Sales & Purchase Invoicing (`/finance`), Module 25 Reports & BI (`/reports`), Module 26 System Settings, Roles & Audit Ledger (`/settings`), Documents & Notifications.
- **Intentionally Deferred / Remaining Modules:** **Module 19 — Subcontracting** and **Module 24 — Customer Portal**.

---

## 4. Auth, Security, RBAC, Documents & Notifications Foundation

### How Every Request Works (Frontend -> Backend -> UI)

1. **Login (`POST /api/v1/auth/login`)**:
   - Validates credentials against Argon2id `users.password_hash`.
   - Inserts `sessions` + hashed `refresh_tokens`, sets HttpOnly cookies `rollamo_rt` and `rollamo_csrf`.
   - Returns short-lived HS256 `accessToken` (`900s`) + user roles & flattened permission keys stored in Zustand `useAuthStore`.
2. **Axios Interceptors (`frontend/src/services/api/interceptors.ts`)**:
   - Every outgoing API call attaches `Authorization: Bearer <token>` and reads `rollamo_csrf` cookie into `X-CSRF-Token` header on non-GET requests.
   - Concurrent `401` responses trigger a single shared refresh (`POST /api/v1/auth/refresh` rotated via token family detection) and cross-tab coordination (`crossTabAuthCoordinator.ts`).
3. **Document Vault (`backend/src/modules/documents/`)**:
   - Multipart uploads stream via `busboy` to temp files, compute `sha256` checksum and exact byte size, verify MIME + magic extensions, write to `LocalStorageProvider`, and insert `documents` + `commercial_document_links` atomically.
   - Downloads acquire shared PostgreSQL advisory locks (`pg_try_advisory_xact_lock`), verify file SHA-256 + byte count before streaming, and handle client `abort` cleanly to avoid file descriptor leaks.
4. **Notifications & Socket.IO (`backend/src/modules/notifications/`)**:
   - Business events insert rows into `notifications` and push over authenticated Socket.IO user/session rooms.
   - Revoking a session (`DELETE /sessions/:id`, role permission edit, or password reset) immediately disconnects active Socket.IO sockets for that session/user.

---

## 5. Commercial Pipeline Modules

### 5.1 Customer Master (`/customers`)

- **Purpose:** Canonical customer registry, multiple contacts (with single `isPrimary` constraint), customer addresses/GST/tax context, and customer documents.
- **Frontend Pages:** `CustomersListPage`, `CustomerCreatePage`, `CustomerDetailPage`, `CustomerEditPage` (`/customers`, `/customers/new`, `/customers/:customerId`, `/customers/:customerId/edit`).
- **API Base:** `/api/v1/customers` (and `/:customerId/contacts`, `/:customerId/documents`).
- **Key Workflows & Reflects:**
  - **Create Customer (`Save`) -> `POST /api/v1/customers`:** Auto-allocates code (or uses validated unique code), writes `customers`, optional primary contact into `customer_contacts`, logs `CUSTOMER_CREATED` to `audit_logs`. Reflects immediately in Enquiry & RFQ customer dropdowns.
  - **Set Primary Contact -> `PATCH /:customerId/contacts/:contactId/primary`:** Transactionally unsets previous primary contact and sets selected contact as primary using a unique partial index.

### 5.2 Enquiries (`/enquiries`)

- **Purpose:** Tracks pre-RFQ inbound commercial leads, follow-ups, attachments, and conversion into formal RFQs.
- **Frontend Pages:** `EnquiriesListPage`, `EnquiryCreatePage`, `EnquiryDetailPage`, `EnquiryEditPage` (`/enquiries/*`).
- **API Base:** `/api/v1/enquiries`
- **Statuses:** `NEW` -> `IN_REVIEW` -> `CONVERTED` / `WON` / `LOST` / `CLOSED` (with terminal guard).
- **Button-by-Button Behavior:**
  - **Create Enquiry -> `POST /api/v1/enquiries`:** Allocates `ENQ-YYYY-NNNNNN` (`ENQUIRY` sequence), validates active `customerId` & optional `contactId` belongs to that customer, records initial entry in `commercial_activities` & `audit_logs`.
  - **Mark In Review / Update Status -> `PATCH /api/v1/enquiries/:id/status`:** Appends `commercial_activities` entry and updates status.
  - **Assign Owner -> `PATCH /api/v1/enquiries/:id/assignee`:** Updates `assignedToUserId`, logs activity, notifies assignee via `notifications`.
  - **Convert to RFQ (`Convert to RFQ` modal) -> `POST /api/v1/enquiries/:id/convert-to-rfq`:**
    1. Locks the enquiry row (`FOR UPDATE`) and checks DB guard (migration `0005` partial unique index prevents creating two active non-cancelled RFQs from one enquiry).
    2. Allocates `RFQ-YYYY-NNNNNN` (`RFQ` document sequence — **must be configured/seeded**).
    3. Creates `rfqs` + `rfq_items` linked via `enquiryId`, transitions enquiry status, logs `ENQUIRY_CONVERTED_TO_RFQ` audit event, and redirects user to `/rfqs/:rfqId`.

### 5.3 RFQs (`/rfqs`)

- **Purpose:** Request for Quotation header and line items (`rfq_items`) carrying quantities, target price, requested tooling/material spec, and parent lifecycle state that governs downstream Engineering DFM, Costing, and Quotations.
- **Frontend Pages:** `RfqsListPage`, `RfqCreatePage`, `RfqDetailPage`, `RfqEditPage` (`/rfqs/*`).
- **API Base:** `/api/v1/rfqs`
- **Button-by-Button Behavior:**
  - **Create / Edit RFQ Header -> `POST /api/v1/rfqs`, `PATCH /api/v1/rfqs/:id`:** Allocates `RFQ-YYYY-NNNNNN`.
  - **Add / Update / Cancel Line Item -> `POST / PATCH /:rfqId/items`, `POST /:rfqId/items/:itemId/cancel`:** Each non-cancelled line item automatically appears in **Engineering DFM Queue (`/engineering`)**. Cancelling an item blocks new DFM/Costing/Quotation creation against that item.
  - **Change RFQ Status (`UNDER_REVIEW` / `FEASIBILITY_PENDING` / `QUOTED` / `CANCELLED` / `CLOSED`) -> `PATCH /:rfqId/status`:**
    - Moving RFQ from `RECEIVED` to **`UNDER_REVIEW`** or **`FEASIBILITY_PENDING`** **unlocks DFM Review initiation** in Module 9 (`/engineering/items/:rfqItemId`). Notice `EngineeringItemDetailPage` shows a warning banner when parent RFQ is still `RECEIVED`.
    - Setting RFQ to `CANCELLED` or `CLOSED` locks drawing revisions, DFM reviews, costing sheets, and quotations for that RFQ.

### 5.4 Engineering & DFM (`/engineering`)

- **Purpose:** Design For Manufacturability review workflow, controlled engineering drawing revisions, and feasibility sign-off gating Costing.
- **Frontend Pages:** `EngineeringQueuePage` (`/engineering`), `EngineeringItemDetailPage` (`/engineering/items/:rfqItemId`).
- **API Base:** `/api/v1/engineering`
- **Tabs inside Item Workspace:** `Overview & Readiness`, `DFM Assessment`, `Drawing Revisions`, `Observations`, `Review Cycles`.
- **Key Rules & Button-by-Button Behavior:**
  - **Upload / Register Drawing Revision -> `POST /items/:rfqItemId/drawing-revisions/upload` (or register existing doc):** Stores file via Document Vault (`documents` + `engineering_drawing_revisions`) with active revision tracking. **Void Drawing Revision (`POST .../void`)** marks a revision void and can invalidate dependent baselines.
  - **Start DFM Review Cycle -> `POST /items/:rfqItemId/dfm-reviews`:** Allowed only when parent RFQ is `UNDER_REVIEW` or `FEASIBILITY_PENDING` and item has no active review. Allocates `DFM-YYYY-NNNNNN`, creates `dfm_reviews` in `DRAFT`.
  - **Start Assessment Execution -> `POST /dfm-reviews/:reviewId/start-review`:** Transitions `DRAFT` -> `IN_REVIEW` (unlocks editable DFM fields: target drawing revision or No-Drawing Waiver rationale, feasibility outcome `FEASIBLE` / `FEASIBLE_WITH_CONDITIONS` / `NOT_FEASIBLE`, risk level, recommended material, manufacturing process, press tonnage/machine parameters, cycle assumptions).
  - **Observations -> `POST /dfm-reviews/:reviewId/observations` & `.../resolve`:** Tracks technical blockers/clarifications (`dfm_observations`).
  - **Request Clarification / Resume -> `POST .../request-clarification`, `.../resume-review`:** Moves review into/out of clarification state.
  - **Save Assessment -> `PATCH /dfm-reviews/:reviewId/assessment`**.
  - **Submit for Approval -> `POST /dfm-reviews/:reviewId/submit`:**
    - Validates required technical baseline fields (`recommendedMaterial`, `manufacturingProcess`, `feasibilityOutcome`, `riskLevel`, and either an active drawing revision OR >=5-char no-drawing waiver rationale). Frontend validates and scrolls/focuses missing fields before submitting!
    - Transitions `dfm_reviews.status` -> `SUBMITTED`.
  - **Approve / Reject DFM Review -> `POST /dfm-reviews/:reviewId/approve` | `.../reject`:**
    - **Segregation of Duties:** Non-`SUPER_ADMIN` submitters **cannot self-approve** (`403 Forbidden`). `SUPER_ADMIN` self-approval is explicitly permitted (`200`).
    - On Approve (`FEASIBLE` / `FEASIBLE_WITH_CONDITIONS`): sets `rfq_items.status = 'DFM_APPROVED'`, sets `rfqs` engineering readiness, logs audit + notifications, and **immediately unlocks Costing Sheet creation in Module 5 (`/costing`)**!
  - **Reopen Approved DFM (`POST /dfm-reviews/:reviewId/reopen`) — CRITICAL CROSS-MODULE TRIGGER:**
    - Reopens the DFM review to a new revision/cycle AND **automatically scans dependent costing sheets (`costing_sheets`)**, inserting records into **`costing_engineering_invalidations`** (`COSTING_ENGINEERING_INVALIDATED`), flagging those costing sheets as Engineering Invalidated, blocking unacknowledged costing/quotation progression, and sending a notification `"Costing Invalidated by Engineering DFM Reopen"` + Dashboard Alert!

### 5.5 Costing & Estimation (`/costing`)

- **Purpose:** Item-level technical & commercial cost estimation anchored to an approved DFM baseline (materials, process operations, tooling/NRE charges, overheads, margin, and multi-quantity price breaks).
- **Frontend Pages:** `CostingQueuePage` (`/costing`), `CostingWorkspacePage` (`/costing/items/:rfqItemId` and `/costing/sheets/:costingSheetId`).
- **API Base:** `/api/v1/costing`
- **Button-by-Button Behavior:**
  - **Create Costing Sheet / Revise -> `POST /rfq-items/:rfqItemId/sheets` or `POST /sheets/:id/revise`:**
    - Requires RFQ item to have an approved `FEASIBLE` / `FEASIBLE_WITH_CONDITIONS` DFM review (unless `DFM_APPROVED` / `COSTED`).
    - Captures DFM + active Drawing Revision snapshot inside `costing_sheets` (allocating `COST-YYYY-NNNNNN`).
  - **Manage Breakdown Tabs (`Materials`, `Operations`, `Tooling & Charges`, `Qty Breaks`):** Calls `POST/PATCH/DELETE` on `/sheets/:id/materials|operations|charges|quantity-breaks`.
  - **Calculate -> `POST /sheets/:id/calculate`:** Runs deterministic server calculator (`costing.calculator.ts`), recomputing unit material, process, setup amortized, tooling, overhead, profit, and unit selling price per quantity tier.
  - **Acknowledge Engineering Invalidation -> `POST /sheets/:id/invalidations/:invalidationId/acknowledge`:** Required if Engineering reopened a DFM review after this costing sheet was started (`costingEngineeringInvalidations`).
  - **Submit -> `POST /sheets/:id/submit` & Approve / Reject -> `POST /sheets/:id/approve` | `.../reject`:**
    - On Approve: marks sheet `APPROVED`, updates `rfq_items.status = 'COSTED'` (when appropriate), notifies sales/quotations team, and **unlocks quotation line creation in Module 10 (`/quotations`)**. Clicking **View Quotations** or **Create Quotation** passes `rfqId` & `costingSheetId` into `/quotations/new`.

### 5.6 Quotations (`/quotations`)

- **Purpose:** Commercial quote builder pulling immutable snapshots from Approved Costing + Approved DFM baselines, managing GST/VAT/Export tax rules, one-time tooling charges, PDF generation, formal issuance, revisioning, and customer acceptance.
- **Frontend Pages:** `QuotationsRegisterPage`, `QuotationCreatePage`, `QuotationWorkspacePage` (`/quotations/*`).
- **API Base:** `/api/v1/quotations`
- **Lifecycle:** `DRAFT` -> `SUBMITTED_FOR_APPROVAL` -> `APPROVED` (or `REJECTED` / returned to `DRAFT`) -> `ISSUED` -> `SENT` -> `ACCEPTED` (or `EXPIRED` / `CANCELLED` / `SUPERSEDED`).
- **Button-by-Button Behavior & Database Guards:**
  - **Create / Update Draft -> `POST /api/v1/quotations`, `PATCH /api/v1/quotations/:id`:** Calls `lockAndSnapshotApprovedCostingForItems` in sorted UUID order (`FOR SHARE` / `FOR UPDATE`), verifying DFM is `APPROVED` (and not `NOT_FEASIBLE`), no unacknowledged engineering invalidations exist on the costing sheet, and parent RFQ/item are not `CANCELLED`/`CLOSED`. Snapshots pricing, BOM/part context, and GST HSN/SAC fields into `quotation_items` & `quotation_item_charges`.
  - **Submit -> `POST /:id/submit`, Approve -> `POST /:id/approve`:** Enforces segregation of duties (non-`SUPER_ADMIN` cannot approve own submission).
  - **Preview PDF -> `GET /:id/pdf/preview`:** Renders non-persisted draft PDF via `quotationPdf.service.ts`.
  - **Issue Quotation -> `POST /:id/issue`:**
    - Acquires PostgreSQL exclusive advisory lock (`pg_try_advisory_xact_lock`) preventing concurrent double issuance.
    - Generates official immutable PDF written to Document Vault with SHA-256 checksum & `quotation_documents` link.
    - Transitions status to `ISSUED` — **PostgreSQL immutability triggers (`0010_phase2g_quotation_immutability.sql`) permanently block mutating header/line pricing/charges** (`BEFORE UPDATE/DELETE` triggers)!
  - **Record Sent -> `POST /:id/send`:** Records recipient email & sent timestamp -> status `SENT`.
  - **Customer Accept -> `POST /:id/accept`:** Captures `customerPoReference`, `customerAcceptanceDate` -> status `ACCEPTED`. **Reflects in `/quotations/:id` enabling "Create Sales Order" (`/sales-orders/new?quotationId=...`).**
  - **Revise Quotation -> `POST /:id/revise`:** Clones into `Rev N+1` `DRAFT` and marks prior active revision `SUPERSEDED`.

### 5.7 Sales Orders (`/sales-orders`)

- **Purpose:** Formal customer order commitment created from an `ACCEPTED` Quotation, tracking line items, committed delivery schedules, PO document uploads, order confirmation, holds, and post-confirmation formal amendments.
- **Frontend Pages:** `SalesOrdersRegisterPage`, `SalesOrderCreatePage`, `SalesOrderWorkspacePage` (`/sales-orders/*`).
- **API Base:** `/api/v1/sales-orders`
- **Statuses:** `DRAFT` -> `PENDING_APPROVAL` -> `CONFIRMED` <-> `ON_HOLD` / `PARTIALLY_COMPLETED` -> `COMPLETED` / `CANCELLED`.
- **Button-by-Button Behavior:**
  - **Create from Quotation -> `POST /api/v1/sales-orders`:** Allocates `SO-YYYY-NNNNNN`, locks `quotation_headers`, snapshots customer details, lines (`sales_order_items`), one-time charges, terms, and customer PO ref.
  - **Manage Delivery Schedules (`Delivery Schedules` modal) -> `PUT /:id/items/:itemId/delivery-schedules`:** Splits committed quantities across requested/promised delivery dates (`sales_order_delivery_schedules`), ensuring schedule totals reconcile with ordered qty.
  - **Submit -> `POST /:id/submit`, Approve -> `POST /:id/approve`, Confirm -> `POST /:id/confirm`:** Approves and moves to `CONFIRMED`, recording `sales_order_revisions` + `sales_order_status_history` + audit log.
  - **Hold / Resume -> `POST /:id/hold`, `POST /:id/resume`:** Saves `preHoldStatus` (`CONFIRMED` or `PARTIALLY_COMPLETED`) when putting `ON_HOLD`, and restores exact prior status on Resume.
  - **Request Amendment -> `POST /:id/amendments`, Approve/Reject Amendment -> `POST .../approve|reject`:** Because confirmed Sales Orders are amendment-governed, post-confirmation changes create `sales_order_amendments` records and apply approved deltas into a new `sales_order_revisions` snapshot.

---

## 6. Engineering Master Data, BOM & Routing Modules

### 6.1 Item Master & Excel Import (`/item-master/*`)

- **Purpose:** Canonical master catalog of Raw Material Grades, Normalized Material Sizes, Material Suppliers, and Parts (Manufactured / Purchased / Sub-Assembly), plus safe 2-phase `.xlsx` master import.
- **Frontend Pages:** `RawMaterialsListPage`, `RawMaterialDetailPage`, `PartsListPage`, `PartDetailPage`, `ItemMasterImportPage` (`/item-master/raw-materials`, `/item-master/parts`, `/item-master/import`).
- **API Base:** `/api/v1/item-master/raw-materials`, `/api/v1/item-master/parts`, `/api/v1/item-master/import`
- **Key Architecture Details & UI Links:**
  - **Raw Material Sizes (`/:id/sizes`):** Preserves `Ø` symbols and trailing decimals in `sizeLabel`, normalizing `normalizedSize` for duplicate prevention (`0011_exotic_tarantula.sql`). Deactivation is blocked if referenced by active `parts`.
  - **Raw Material Suppliers (`/:id/suppliers`):** Supports verified links to **Vendors Master (`/vendors`)** (`matchStatus='VERIFIED'`) OR raw Excel text (`NEEDS_REVIEW`) without creating duplicate phantom vendors.
  - **Parts Master (`/parts`):** Composite foreign key `(rawMaterialSizeId, rawMaterialId) -> (raw_material_sizes.id, raw_material_sizes.rawMaterialId)` guarantees a part's size always belongs to its raw material! Constraint `parts_manufactured_fields_chk` requires `MANUFACTURED` parts to carry `rawMaterialId`, `rawMaterialSizeId`, and `weightPerPieceKg > 0`. Preserves leading zeroes on `partNumber`, `codeNumber`, `serialNumber`.
  - **Excel Import (`/import`):**
    1. **Upload & Parse (`POST /import/preview`)** parses `.xlsx` and returns a temporary preview token.
    2. **Review Slices (`GET /import/preview/:token`) & Choose Decisions (`PATCH .../decisions`)** lets admins toggle `UPDATE` vs `KEEP_EXISTING` per conflict.
    3. **Commit (`POST /import/commit`)** executes a single atomic single-use import transaction and returns a reconciliation summary.

### 6.2 Bills of Materials (`/boms`)

- **Purpose:** Multi-revision engineering BOM structures per parent part, enforcing a single `ACTIVE` revision, DAG/anti-cycle checks, multi-level BOM tree, flat material explosion, and reverse Where-Used analysis.
- **Frontend Pages:** `BomsListPage`, `BomCreatePage`, `BomDetailPage`, `BomWhereUsedPage` (`/boms`, `/boms/new`, `/boms/:bomId`, `/boms/where-used`).
- **API Base:** `/api/v1/boms`
- **Button-by-Button & Database Behavior:**
  - **Create BOM -> `POST /api/v1/boms`:** Allocates `BOM-YYYY-NNNNNN`, creates `bom_headers` + Revision 1 (`DRAFT`), enforces unique active BOM per `parentPartId`.
  - **Add / Edit / Remove BOM Lines (`PATCH/POST/DELETE /:bomId/revisions/:revId/lines`)**: Only allowed when revision is `DRAFT`. Lines link component parts (`parts`) or raw material sizes (`raw_material_sizes`), quantities, scrap factor %, make/buy flag. Prevents self-reference cycles.
  - **Activate Revision (`Activate` button) -> `POST /:bomId/revisions/:revId/activate`:**
    - Supersedes prior `ACTIVE` revision -> sets `bom_headers.activeRevisionId` + new revision `status = 'ACTIVE'` atomically.
    - Protected at PostgreSQL level by `0014_bom_active_revision_deferred.sql` (`CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED` `fn_check_bom_active_revision_consistency`), ensuring `bom_headers.active_revision_id` and `bom_revisions (status = 'ACTIVE')` never drift!
  - **Tree & Explosion Tabs (`GET /:bomId/revisions/:revId/tree` & `/explosion`)**: Recursively resolves sub-assembly BOM active revisions for any requested quantity (`quantity` param).
  - **Where-Used Lookup (`/boms/where-used`) -> `GET /where-used/parts/:partId` & `/raw-material-sizes/:sizeId`:** Shows every parent BOM & revision consuming a component part or material size.

### 6.3 Manufacturing Routing Plans (`/routing`)

- **Purpose:** Defines **how** a manufactured part is produced step by step — ordered operations, setup/cycle timing, output basis (`PER_PIECE` / `PER_CYCLE` / `PER_BATCH`), Module 12 machine category & explicit eligible machines, Module 21 operator skill requirements, controlled work instructions/drawings, mandatory Module 18 QC checkpoints, and immutable production snapshot launch.
- **Frontend Pages:** `RoutingRegisterPage` (`/routing`), `RoutingWorkspacePage` (`/routing/:routingId`).
- **API Base:** `/api/v1/routings`
- **Revision Lifecycle:** `DRAFT` -> `PENDING_APPROVAL` -> `APPROVED` -> `ACTIVE` -> `SUPERSEDED` (or `INACTIVE`).
- **Button-by-Button & Cross-Module Mechanics:**
  - **New Routing Plan -> `POST /api/v1/routings`:** Allocates `RTG-YYYY-NNNNNN` (if code omitted), validates active `partId`, optional matching `bomId` (`bom.parentPartId === part.id`), allows **multiple alternative routings per part**, and enforces at most **one active `isDefaultForPart = true` routing per part** (`routing_headers_one_active_default_per_part_uq` -> `409 Conflict` if another default exists unless cleared first). Creates Revision 1 in `DRAFT`.
  - **Add / Edit / Delete / Reorder Operations (`DRAFT` only) -> `POST/PUT/DELETE .../operations` & `POST .../operations/reorder`:**
    - Sequence reorder runs a 2-phase deferred offset inside one transaction so swapping sequences (e.g., `10 <-> 20`) never collides on `(routing_revision_id, operation_sequence)`.
    - **Strict Domain Separation (No Inferred Machine Authorization):** Selecting `requiredSkills` validates proficiency level scale (`lvl.scaleId === skillDef.proficiencyScaleId`) but **never grants or infers machine eligibility**. Eligible machines are explicitly chosen (`routing_operation_eligible_machines`), must be active non-`RETIRED`, and must belong to the operation's `machineCategoryId` if set.
    - **Mandatory QC Configuration (`isQcRequired`):** Links `checkpointType`, `qualityGateId`, and `inspectionPlanId` (Module 18).
  - **Submit (`POST .../submit`) -> Approve / Activate (`POST .../approve` | `.../activate`) | Reject (`POST .../reject`) | Deactivate (`POST .../deactivate`):**
    - Non-`SUPER_ADMIN` submitters cannot self-approve (`403`).
    - Activating a new revision automatically transitions any prior `ACTIVE` revision on that routing to `SUPERSEDED` and updates `routing_headers.activeRevisionId`.
    - PostgreSQL triggers `fn_guard_routing_revision_immutability` & `fn_guard_routing_operation_mutation` (migration `0024`) reject raw SQL mutations on non-`DRAFT` revisions/operations!
  - **Compare Revisions (`Compare Revisions` button) -> `GET /:routingId/revisions/compare`:** Computes `added`, `removed`, and `modified` operations (sequence, category, timing, QC gate diff) between any two revisions.
  - **Instantiate Production Work Order (`Instantiate Production Work Order` button) -> `POST /api/v1/routings/:routingId/instantiate-production`:**
    1. Validates header active, selected/active revision is `APPROVED` or `ACTIVE`, today's date in org timezone falls within `[effectiveFrom, effectiveTo]`, and linked BOM revision (if set) is `ACTIVE`.
    2. Validates chosen/preferred machines are NOT under an active **Machine Maintenance Blocking Hold** (`blockingHoldActive = true` -> `409 Conflict`).
    3. Captures an immutable snapshot (`routing_production_snapshots`, protected by trigger `fn_guard_routing_snapshot_immutable`) containing exact operation sequence, timings, eligible machines, skills, documents, and QC gates so **later Revision 2 activation never affects in-flight work orders**.
    4. Calls Module 18 `qualityProductionBridgeService.createWorkOrder(...)` linking `authoritativeRoutingId` + `authoritativeRoutingOperationId` + `isQcRequired` into `qc_production_work_orders` & `qc_production_phases`.
  - **Visual Flow Reflection:** `RoutingSequenceVisualizer` renders `Operation -> Production Completion -> [QC Gate Lock / Inspection Pending] -> QC Approved Release -> Next Operation` (or `[Direct Passthrough]` when `isQcRequired = false` on non-final intermediate steps), plus Dashboard KPIs & `engineering_routing_register` report.

---

## 7. Production Operations, Machines, Quality & People Modules

### 7.1 Machine Master & Preventive/Corrective Maintenance (`/machines`)

- **Purpose:** Master inventory of Rollamo's engineering equipment across 8 fixed categories (`CNC_TURNING`, `CNC_MILLING`, `LASER_BANDSAW`, `INJECTION_MOULDING`, `CENTRELESS_GRINDING`, `CNC_PRESS_BRAKE`, `SPARK_EROSION_EDM`, `CONVENTIONAL_MACHINES`), operational status history, calendar-based Preventive Maintenance (PM), breakdown reporting, and safety maintenance holds.
- **Frontend Pages:** `MachinesRegisterPage`, `MachineCreatePage`, `MachineDetailPage` (`MachineWorkspacePage`), `MachineEditPage`, `MaintenanceConsolePage`, `MaintenanceOrderWorkspacePage`, `MaintenancePlanDetailPage` (`/machines/*`).
- **API Base:** `/api/v1/machines` (plus `/maintenance-plans`, `/maintenance-orders`).
- **Operational Statuses:** `IDLE`, `RUNNING`, `MAINTENANCE`, `BREAKDOWN`, `RETIRED` (no transitions out of `RETIRED`).
- **Maintenance Order Lifecycle:** `SCHEDULED` / `DUE` / `OVERDUE` / `REPORTED` -> `ASSIGNED` -> `IN_PROGRESS` -> `WORK_COMPLETED` -> `VERIFIED` -> `RELEASED` -> `CLOSED` (or `CANCELLED`).
- **Critical Cross-Module Controls:**
  - **Report Breakdown (`POST /maintenance-orders`, `maintenanceType='CORRECTIVE'`):** Atomically creates ticket (`MNT-YYYY-NNNNNN`), sets **`blockingHoldActive = true`**, transitions machine to `BREAKDOWN`, writes `machine_status_history` + audit log. **Immediately blocks Module 8 Routing Work Order instantiation and Module 18 Work Order phase creation on that machine (`409 Conflict`).**
  - **Assign Technician (`POST /maintenance-orders/:id/assign`):** Uses Module 21's PII-free `/api/v1/people/operational-employees` lookup so maintenance supervisors pick technicians cleanly without needing HR permissions.
  - **Complete (`complete`) -> Verify (`verify`) -> Authorized Release (`release`):** Technicians (`MAINTENANCE_TECHNICIAN`) have `maintain.manage` but **do NOT have `machines.maintenance.release`**. Only authorized Production Managers / Super Admins can execute `POST .../release` (`machines.maintenance.release`), clearing `blockingHoldActive` and returning the machine to service!
  - **PM Schedule Generation (`POST /maintenance-plans/generate-schedules`) & Postpone (`POST /maintenance-plans/:id/postpone`):** Uses strict organization timezone calendar math (errors loudly if org timezone is missing/invalid rather than silently falling back).

### 7.2 People, Shifts, Calendars & Skill Matrix (`/people`)

- **Purpose:** Canonical Employee Directory (`employee_profiles`), PII-free operational lookup, versioned Shift Definitions with Break Intervals, Plant Calendar with Weekly Offs/Holidays/Exceptions, Shift Assignments, and Employee Skill Matrix + Certification Evidence.
- **Frontend Pages:** `PeopleDirectoryPage`, `EmployeeProfileDetailPage`, `ShiftDefinitionsPage`, `ShiftDetailPage`, `ShiftCalendarsPage`, `ShiftAssignmentsPage`, `SkillMatrixPage` (`/people/*`, backwards-compatible `/admin/employees`).
- **API Base:** `/api/v1/people`
- **Key Workflows & Safeguards:**
  - **Operational Employee Lookup (`GET /people/operational-employees`):** Returns only `id`, `employeeCode`, full name, active/department display without leaking phone/email/salary PII, gated strictly on `people.operational_directory.read`.
  - **Shift Definitions (`POST/PATCH/POST activate|deactivate /people/shifts`):**
    - `shift_definition_revisions` + `shift_break_intervals` are **append-only immutable via PostgreSQL triggers (migration `0018`)** plus `btree_gist` exclusion constraints preventing overlapping effective date ranges. New timing/break edits create a new future revision cleanly. Supports overnight shifts anchored by **`SHIFT_START_DATE`**.
  - **Shift Calendars (`/people/shift-calendars`):** Resolves any date strictly by precedence:
    `Shift-Specific Exception > Calendar-Wide Exception > Holiday > Weekly Off > Normal Working Day`.
  - **Shift Assignments (`/people/shift-assignments`, `/bulk`, `/supersede`, `/close`, `/cancel`):** PostgreSQL overlap exclusion constraints prevent concurrent conflicting active assignments for the same employee; checks employee employment eligibility.
  - **Skill Matrix (`/people/skills/*`):**
    - Flow: `PENDING_SUBMISSION` / draft -> `Submit` (`POST .../submit`) -> `Verify` (`POST .../verify`) / `Renew` / `Revoke` (`employee_skills`).
    - **No Self-Verification:** Submitter/employee cannot verify their own skill record. Evidence documents stored safely in Document Vault (`employee_skill_documents`).
    - Expiring & Missing skill reports drive training compliance and **Module 1 Dashboard KPIs** (`verified_skills`, `expired_or_pending`).

### 7.3 Quality Management & Phase-by-Phase Production Quality Gates (`/quality`)

- **Purpose:** ISO 9001:2015 manufacturing QC governance ensuring **every completed production phase passes mandatory QC before the next production phase can start** (`Production Operation -> Mandatory QC Handover -> Calibrated Measurement -> Supervisor Disposition -> Released Eligible Quantity -> Next Operation -> COC Dispatch Gate`).
- **Frontend Pages (12 specialized pages under `QualityWorkspaceNav`):**
  - `/quality` (`QualityDashboardPage`), `/quality/handovers`, `/quality/inspections`, `/quality/inspections/:inspectionId`, `/quality/gates`, `/quality/rework`, `/quality/ncrs`, `/quality/ncrs/:ncrId`, `/quality/capa`, `/quality/calibration`, `/quality/certificates`, `/quality/reports`.
- **API Base:** `/api/v1/quality`
- **Button-by-Button End-to-End Mechanics:**
  1. **Setup Plans, Gates & Calibrated Equipment (`/plans`, `/gates`, `/equipment`):**
     - `quality_inspection_plans` snapshot characteristics (Nominal, LSL, USL, Criticality, Sample Count) into each created inspection so later plan revisions (`Rev 2`) **never alter active work-order tolerances**.
     - Register measuring equipment (`BRIDGE_CMM`, `FARO_ARM`, `AIR_GAUGE`, `BORE_GAUGE`, `MICROMETER`) with `lastCalibrationDate` & `nextDueDate`.
  2. **Create Production Work Order / Launch from Routing (`POST /work-orders` or Module 8 `instantiate-production`):**
     - Checks machine maintenance holds; initializes Phase 10 as `RELEASED_TO_PRODUCTION` (`eligibleInputQty = plannedQty`) and Phase 20+ as `LOCKED` (`eligibleInputQty = 0`).
  3. **Operator Production Stage Execution (`POST /work-orders/:woId/phases/:phaseId/stages/:stageId/start` & `.../complete`):**
     - **Hard DB + API Sequence Gate:** Trying to `start` Phase 20 before Phase 10 QC releases quantity fails with `409 Conflict` at API AND **`fn_guard_qc_phase_sequence_gate`** trigger rejects raw SQL `INSERT` into `qc_production_stage_logs`!
     - On `complete` of a phase's `isFinalStage`:
       - If **`isQcRequired === false`** (non-final passthrough phase defined in Module 8): automatically releases `outputGoodQty` directly to next phase without creating a handover/inspection!
       - If **`isQcRequired === true`**: locks phase (`AWAITING_QC`), creates `qc_phase_handovers` (`QCH-YYYY-NNNNNN`) + pending `quality_inspections` (`QIN-YYYY-NNNNNN`), and **notifies Quality Inspectors**.
  4. **Inspector Measurement & Submission (`POST /inspections/:id/measurements` -> `.../submit`):**
     - **Calibration Gate:** Using `OVERDUE` or `OUT_OF_TOLERANCE` equipment returns `409 Conflict`!
     - Records per-sample numeric/pass-fail measurements against the **frozen** tolerance snapshot, stamps the employee's active Module 21 **shift code & production date** (`shiftCodeSnapshot`), and auto-evaluates `PASS` / `FAIL`. Missing mandatory sample counts block submission (`400`).
  5. **QA Approver Disposition (`POST /inspections/:id/disposition`) — Concurrent Lock Safe:**
     - **No Self-Approval:** Inspector/submitter cannot approve their own inspection (`403`). Full `PASS` is blocked (`409`) if auto-evaluation was `FAIL`.
     - Quantity conservation validated (`acceptedQty + reworkQty + rejectedQty === inspectedQty`).
     - Atomically under transaction locking:
       - Releases **only `acceptedQty`** to next phase (`eligibleInputQty`), OR marks final phase eligible for COC/Finished Goods.
       - **Held Qty Rule:** If accepted rework units return when downstream phases are already underway/partial, excess goes into `qcHeldQty` and must be explicitly released/reallocated via **`POST /work-orders/:woId/phases/:phaseId/resolve-held`** (`QHR-YYYY-NNNNNN`), preventing double-release!
       - Auto-creates `quality_rework_orders` (`RWK-YYYY-NNNNNN`) for `reworkQty`, immutable `quality_rejections` ledger entries for `rejectedQty` (scrap never re-enters production), and auto-raises **`quality_ncrs`** (`NCR-YYYY-NNNNNN`) if rework or rejection > 0.
  6. **Rework & Child Reinspection (`POST /rework-orders/:id/start` -> `.../complete`):**
     - Completing rework creates a **brand-new child `REINSPECTION` inspection** (`parentInspectionId`) without mutating historical failed records. Passing reinspection releases recovered units cleanly!
  7. **Out-of-Tolerance Calibration Impact Review (`POST /equipment/:id/flag-status` -> `/calibration/impact-reviews/:id/resolve`):**
     - Flagging a gauge `OUT_OF_TOLERANCE` auto-scans recent inspections using that gauge and opens impact reviews (`quality_calibration_impact_reviews`).
  8. **NCR 5-Why & CAPA Governance (`POST /ncrs/:id/containment`, `/5why`, `/root-cause` -> `/close`):**
     - NCR cannot be closed until Containment, 5-Why steps, Fishbone Root Cause, AND **verified effective CAPA (`CAPA` -> `complete` -> `verify`)** exist!
  9. **Certificate of Conformance & Dispatch Gate (`POST /certificates`, `GET /certificates/:id/pdf`, `POST /dispatch-authorize`):**
     - Generates ISO 9001 COC PDF (`COC-YYYY-NNNNNN`) for **accepted final-phase quantity only**. Rework/rejected units can never earn dispatch eligibility, and concurrent COC issuance never duplicates release balances.

### 7.4 Vendor Management (`/vendors`)

- **Purpose:** Approved supplier registry across vendor categories (`vendors`, `vendor_categories`, `vendor_contacts`, `vendor_addresses`, `vendor_bank_accounts`, `stored_documents`).
- **Frontend Pages:** `VendorsListPage`, `VendorCreatePage`, `VendorDetailPage`, `VendorEditPage` (`/vendors/*`).
- **API Base:** `/api/v1/vendors`
- **Security & Cross-Module Reflection:** Bank account details are masked unless user has Finance/privileged bank read/manage permissions (`vendors.bank_details.*`). Feeds **Module 6 Raw Material Suppliers (`VERIFIED` link)**, **Module 15 Procurement & GRN (`/procurement`)**, **Module 22 Vendor Purchase Invoicing (`/finance/purchase-invoices`)**, and **Module 18 Quality Vendor Scorecards (`/quality/vendor-scorecards`)**.

### 7.5 Material Requirements Planning — MRP (`/mrp`)

- **Purpose:** Explodes confirmed Sales Order demand against active multi-level BOMs and live Inventory balances to compute gross-to-net material requirements and procurement/production shortages.
- **Frontend Pages:** `MrpDashboardPage`, `MrpPlansListPage`, `MrpPlanCreatePage`, `MrpPlanDetailPage`, `MrpShortagesPage` (`/mrp/*`).
- **API Base:** `/api/v1/mrp`
- **Workflow:** Create Plan (`DRAFT`) -> **Run MRP** (captures supply snapshot, BOM explosion lines, gross/net requirements, and shortages) -> **Confirm** -> Create Material Requests directly from shortages.

### 7.6 Material Requests (`/material-requests`)

- **Purpose:** Internal material requisition workflow linking MRP shortages or Work Order demands to Inventory fulfilment (FIFO issue/reservation) or Procurement.
- **Frontend Pages:** `MaterialRequestsListPage`, `MaterialRequestCreatePage`, `MaterialRequestDetailPage` (`/material-requests/*`).
- **API Base:** `/api/v1/material-requests`
- **Lifecycle:** `DRAFT` -> `SUBMITTED` -> `APPROVED` -> `PARTIALLY_FULFILLED` / `FULFILLED` (or `REJECTED` / `CANCELLED`), with append-only `material_request_history`.

### 7.7 Procurement & GRN (`/procurement`)

- **Purpose:** Purchase Order lifecycle (`PO-YYYY-NNNNNN`) and Goods Receipt Note (`GRN-YYYY-NNNNNN`) intake into Module 13 Inventory with incoming QC support.
- **Frontend Pages:** `ProcurementOverviewPage`, `PurchaseOrderCreatePage`, `PurchaseOrderDetailPage`, `GrnsListPage`, `GrnDetailPage` (`/procurement/*`).
- **API Base:** `/api/v1/procurement`
- **Workflow:** Create PO (optionally from approved Material Request lines) -> Submit -> Approve -> Issue -> Record GRN -> Post GRN (creates `RAW_MATERIAL` / `BOUGHT_OUT` FIFO lots in `/inventory/lots`).

### 7.8 Inventory & FIFO Traceability Control (`/inventory`)

- **Purpose:** Single authoritative lot-level stock ledger (`inventory_lots`, `inventory_stock_ledger`) across `RAW_MATERIAL`, `BOUGHT_OUT`, `WIP_COMPONENT`, `FINISHED_GOOD`, and `TOOLING_SPARE` stages, using BigInt 4-decimal arithmetic and `HALF_UP` cost rounding.
- **Frontend Pages:** `InventoryDashboardPage`, `InventoryItemsPage`, `InventoryItemDetailPage`, `InventoryLotsPage`, `InventoryLotDetailPage`, `InventoryReceiptsPage`, `InventoryReservationsPage`, `InventoryIssuesPage`, `InventoryReturnsAdjustmentsPage`, `InventoryLedgerPage`, `InventoryReportsPage` (`/inventory/*`).
- **API Base:** `/api/v1/inventory`
- **Key Safeguards:** Strict FIFO allocation (`receivedAt` / lot order), QC & expiry holds (`hasQcHold`, `hasExpiryHold`), optional `allowedStockStages` filter on `createIssue` (used by Module 20 to restrict dispatch to `FINISHED_GOOD`), and atomic issue/receipt reversals.

### 7.9 Work Orders & Shop Floor (`/production`)

- **Purpose:** Authoritative production execution owner (`production_work_orders`, `work_order_operations`, `work_order_production_entries`), consuming frozen Module 8 Routing snapshots and enforcing Module 18 per-phase QC gates.
- **Frontend Pages:** `ProductionWorkOrdersPage`, `ProductionWorkOrderDetailPage` (`/production`, `/production/:workOrderId`).
- **API Base:** `/api/v1/production`

### 7.10 Dispatch & Delivery Challan (`/dispatch`)

- **Purpose:** Customer dispatch execution (`DC-YYYY-NNNNNN`) from confirmed Sales Orders (`CONFIRMED` / `PARTIALLY_COMPLETED`), enforcing `FINISHED_GOOD` FIFO lot deduction, exact QC eligibility lot binding (`qc_finished_goods_eligibility.inventory_lot_id`), Sales Order fulfillment updates (`rollamo.so_fulfillment_ctx = 'FULFILLMENT_UPDATE'`), and printable Delivery Challan PDFs.
- **Frontend Page:** `DispatchChallansPage` (`/dispatch`).
- **API Base:** `/api/v1/dispatch`
- **Button-by-Button Behavior:**
  - **Save Draft Challan (`POST /api/v1/dispatch/challans`):** Validates SO remaining ordered quantity and `FINISHED_GOOD` lot stage; does **not** deduct inventory or mutate SO quantities.
  - **Dispatch (`POST /api/v1/dispatch/challans/:id/dispatch`):** Inside one transaction, locks `qc_finished_goods_eligibility` (if linked, verifying `status = 'ELIGIBLE'` and lot match, transitioning to `'DISPATCHED'` when exhausted), issues `FINISHED_GOOD` FIFO stock via `inventoryMovementsService.createIssue(..., { allowedStockStages: ['FINISHED_GOOD'] })`, records `delivery_challan_lot_allocations`, and updates `sales_order_items.dispatched_quantity`.
  - **Mark Delivered (`POST /api/v1/dispatch/challans/:id/deliver`):** Updates `delivery_challan_lines.delivered_qty` and `sales_order_items.fulfilled_quantity` (transitioning SO to `COMPLETED` when 100% delivered).
  - **Cancel (`POST /api/v1/dispatch/challans/:id/cancel`):** Blocked if an active Sales Invoice is linked; otherwise reverses inventory issue, reverses SO `dispatched_quantity`, and restores QC eligibility (`DISPATCHED -> ELIGIBLE`, while preserving `HOLD` if QC held/revoked it post-dispatch).

### 7.11 Finance, GST, Sales & Purchase Invoicing (`/finance`)

- **Purpose:** Domestic GST Tax Invoices (`CGST+SGST` / `IGST`), Export Commercial Invoices (`LUT_ZERO_RATED` / `IGST_PAID` with 6-decimal FX), Vendor Purchase Invoices (capped by GRN accepted qty), Customer/Vendor Payments, Payment Allocations, Outstanding Receivables/Payables, and Printable Invoice PDFs.
- **Frontend Pages:** `FinanceDashboardPage`, `SalesInvoicesPage`, `PurchaseInvoicesPage`, `FinancePaymentsPage` (`/finance/*`).
- **API Base:** `/api/v1/finance`
- **Integration:** `defaultDispatchEligibilityAdapter` caps Sales Invoice line quantities by dispatched Delivery Challan quantities whenever dispatched challans exist on the Sales Order.

---

## 8. Executive Cockpit, BI Reports & Governance Modules

### 8.1 Dashboard & Executive Cockpit (`/`)

- **Purpose:** Role-tailored live operational KPIs, commercial conversion telemetry, engineering readiness alerts, machine/maintenance status, quality gates, and people skill/shift compliance.
- **Frontend Page:** `DashboardPage` (`/`) | **API:** `GET /api/v1/dashboard/cockpit`
- **How It Works:**
  - `dashboard.repository.ts` checks table existence cleanly via `to_regclass` and executes role-gated queries in parallel:
    - **Commercial KPIs:** Customers, Enquiries, RFQs, Quotations, Confirmed Sales Orders & INR Value, Conversion Rate.
    - **Engineering KPIs (Module 9 + 5 + 8):** DFM Pending, DFM Workload, Costing Pending/Approved, Costing Engineering Invalidations, **Active Routing Plans, Routing Revisions Pending Approval, Parts Without Active Routing, Routing Ops Requiring QC**.
    - **Machines & Maintenance (Module 12):** Operational status counts, active holds, overdue PMs, open breakdown orders.
    - **People (Module 21):** Active employees, active shift assignments, verified skills vs expiring/pending compliance (scoped `SELF_SERVICE` for operators vs plant-wide for managers).
    - **Quality (Module 18):** Pending handovers, open inspections, FPY, scrap %, open NCRs, calibration alerts.
    - **Alerts Engine:** Generates clickable action alerts (e.g., `dfm-pending`, `costing-invalidated`, `routing-pending-approval`, `routing-blocked-qc`, `supplier-review`, `qc-handover-pending`).

### 8.2 Reports & Business Intelligence (`/reports`)

- **Purpose:** Unified catalog-driven reporting engine with category summaries, dynamic search/date/status filters, tabular drilldown, and authenticated CSV/JSON export.
- **Frontend Pages:** `ReportsLandingPage` (`/reports`), `ReportCategoryPage` (`/reports/category/:category`), `ReportViewerPage` (`/reports/view/:reportKey`).
- **API Base:** `/api/v1/reports` (`/catalog`, `/filter-options`, `/executive`, `/categories/:cat`, `/views/:reportKey`, `/views/:reportKey/export`)
- **Report Categories & Registered Reports (`reports.catalog.ts`):**
  - `sales`: Customer summary, Enquiry pipeline, RFQ register, Quotation register, Sales Order register, Sales item summary.
  - `costing`: Costing sheet register, Breakdown comparison, Engineering invalidations log.
  - `engineering`: DFM register, Drawing revisions register, Engineering-to-Costing conversion, **Manufacturing Routing Register (`engineering_routing_register`)**.
  - `machines`: Machine master register, Maintenance orders, PM compliance.
  - `people`: Employee directory, Shift coverage, Skill matrix.
  - `procurement`: Vendor register, Parts/BOM coverage, Raw material suppliers.
  - `quality`: Inspection register, NCR register, Rejection/Scrap register, Rework register.

### 8.3 Settings, RBAC Governance & Audit Ledger (`/settings`, `/admin/*`)

- **Purpose:** Centralized ERP governance hub for organization details, system security/runtime flags, document sequences, user/role lifecycle, database RBAC catalog synchronization, and immutable audit ledger inspection.
- **Frontend Pages:** `SettingsHubPage` (`/settings`), `OrganizationProfilePage`, `SystemSettingsPage`, `DocumentNumberingPage`, `UsersListPage`, `UserDetailPage`, `RolesListPage`, `RolePermissionsPage`, `RbacSyncPage` (`/settings/rbac-sync`), `AuditLedgerPage` (`/settings/audit-ledger`) + compatible `/admin/*` routes.
- **API Base:** `/api/v1/settings` & `/api/v1/admin/*`
- **Key Features:**
  - **RBAC Catalog Sync (`/settings/rbac-sync`):** Previews (`GET /admin/permissions/sync/preview`) and safely syncs code-defined `INITIAL_PERMISSIONS` + `INITIAL_ROLES` (`POST /admin/permissions/sync`) into live DB without wiping custom role tweaks.
  - **Immutable Audit Ledger (`/settings/audit-ledger`):** Filterable by module, action, actor, entity type, and date range (`audit_logs` + `security_events`), sensitive fields sanitized prior to persistence.

---

## 9. Document Numbering Sequences & Seeded Roles Matrix

### Configured Default Document Sequences (`documentSequence.service.ts`)

| `documentType` | Prefix | Cycle | Sample Output | Used By |
|---|---|---|---|---|
| `ENQUIRY` | `ENQ` | `CALENDAR_YEAR` | `ENQ-2026-000001` | Enquiries |
| `RFQ` | `RFQ` | `CALENDAR_YEAR` | `RFQ-2026-000001` | RFQs & Enquiry->RFQ Conversion |
| `DFM_REVIEW` | `DFM` | `CALENDAR_YEAR` | `DFM-2026-000001` | Engineering DFM |
| `COSTING_SHEET` | `COST` | `CALENDAR_YEAR` | `COST-2026-000001` | Costing |
| `QUOTATION` | `QT` | `CALENDAR_YEAR` | `QT-2026-000001` | Quotations |
| `SALES_ORDER` | `SO` | `CALENDAR_YEAR` | `SO-2026-000001` | Sales Orders |
| `VENDOR` | `VND` | `NONE` (`GLOBAL`) | `VND-00001` | Vendor Master |
| `BOM` | `BOM` | `CALENDAR_YEAR` | `BOM-2026-000001` | Bill of Materials |
| `ROUTING` | `RTG` | `CALENDAR_YEAR` | `RTG-2026-000001` | Manufacturing Routing Plans |
| `MAINTENANCE_ORDER` | `MNT` | `CALENDAR_YEAR` | `MNT-2026-000001` | Machine Maintenance |
| `WORK_ORDER` | `WO` | `CALENDAR_YEAR` | `WO-2026-000001` | Module 18 Production Work Orders |
| `QUALITY_HANDOVER` | `QCH` | `CALENDAR_YEAR` | `QCH-2026-000001` | QC Phase Handovers |
| `QUALITY_INSPECTION` | `QIN` | `CALENDAR_YEAR` | `QIN-2026-000001` | QC Inspections |
| `QUALITY_REWORK` | `RWK` | `CALENDAR_YEAR` | `RWK-2026-000001` | QC Rework Orders |
| `QUALITY_NCR` | `NCR` | `CALENDAR_YEAR` | `NCR-2026-000001` | Non-Conformance Reports |
| `QUALITY_CAPA` | `CAPA` | `CALENDAR_YEAR` | `CAPA-2026-000001` | Corrective & Preventive Actions |
| `QUALITY_COC` | `COC` | `CALENDAR_YEAR` | `COC-2026-000001` | Certificate of Conformance |
| `QUALITY_HELD_RESOLUTION` | `QHR` | `CALENDAR_YEAR` | `QHR-2026-000001` | QC Held Qty Resolutions |
| `MATERIAL_REQUEST` | `MR` | `CALENDAR_YEAR` | `MR-2026-000001` | Material Requests |
| `PURCHASE_ORDER` | `PO` | `CALENDAR_YEAR` | `PO-2026-000001` | Procurement Purchase Orders |
| `GRN` | `GRN` | `CALENDAR_YEAR` | `GRN-2026-000001` | Goods Receipt Notes |
| `DELIVERY_CHALLAN` | `DC` | `CALENDAR_YEAR` | `DC-2026-000001` | Dispatch & Delivery Challans |
| `SALES_INVOICE` | `INV` | `CALENDAR_YEAR` | `INV-2026-000001` | Finance Sales Invoices |
| `PURCHASE_INVOICE` | `PINV` | `CALENDAR_YEAR` | `PINV-2026-000001` | Finance Purchase Invoices |

*(If any tenant DB ever lacks a sequence row, admins can configure/seed it via Settings -> Document Numbering or `PUT /api/v1/admin/document-sequences`.)*

### Seeded System Roles (`backend/src/database/seeds/rbac.catalog.ts`)

1. **`SUPER_ADMIN`**: `*` wildcard across all permissions; uniquely allowed to self-approve DFM reviews.
2. **`PRODUCTION_MANAGER`**: Full BOM, Routing, Production Order bridging, Machine Master + Maintenance Plans/Verify/Release/Postpone, People Shifts/Calendars/Assignments/Skills (`operational_directory`), Quality Read/Rework/NCR Create, Engineering/Machine/People/Production/Quality Reports.
3. **`QUALITY_HEAD`**: Quality Dashboard, Plans, Gates, Calibration, Inspections (create/submit/approve), Rework, NCR (create/update/close), CAPA, COC issuance, DFM Read/Approve, BOM/Routing Read, Maintenance Verify, Skills Verify.
4. **`MAINTENANCE_TECHNICIAN`**: Machine Master Read, Maintenance Report & Execution (`manage`, **no `release` authority**), Routing Read, Self Shift/Skills Read.
5. **`SALES_DIRECTOR`**: Customers, Enquiries (including convert), RFQs, Quotations (through approve), Sales Orders (through approve), Costing Read, Executive & Commercial Reports.
6. **`FINANCE_MANAGER`**: Customers/RFQs/Quotations/Sales Orders Read, Costing Approve, Finance/GST & Vendor Bank Details Manage, Finance & Executive Reports.
7. **`PURCHASE_MANAGER`**: Full Vendors Manage, MRP/Purchase/Inventory/Material Requests/Subcontracting scopes, Procurement Reports.
8. **`STORE_MANAGER`**: Inventory Adjust, Material Requests Approve, Purchase Orders Read, Sales Orders/Delivery Schedules Read, Dispatch Create/Update.
9. **`OPERATOR`**: Production Orders Read/Update, Material Requests Read/Create, Machines Read + Maintenance Report, Routing Read + Controlled Work Instruction Download, Quality Dashboard/Inspections Read, Self Shift & Self Skills Read.
10. **`EMPLOYEE`**: Baseline Dashboard Read + Document Read.

---

## 10. Developer Gotchas & Architectural Rules

1. **Always Send `X-CSRF-Token` + Origin on Mutations:** When testing endpoints manually via `curl`/Postman outside the React Axios client, login returns `rollamo_csrf` cookie + `X-CSRF-Token` response header; mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) MUST include both the cookies and matching `X-CSRF-Token` header + allowed `Origin`.
2. **Forward `tx` Inside Multi-Step Service Operations:** Never run queries via global `db` inside a `withTransaction(async (tx) => ...)` block — pass `tx` cleanly into repositories (`auditLogService.record(..., tx)`, `documentSequenceService.allocateNextNumber(..., tx)`) so deadlocks don't happen and failures roll back atomically.
3. **Never Bypass PostgreSQL Triggers/Constraints in App Code:**
   - **Quotations (`0010`), Shift Revisions (`0018`), Routing Revisions/Operations/Snapshots (`0024`), Quality Phase Sequence Gates (`0022`/`0023`), Sales Order Fulfillment (`0040`), and Delivery Challan History (`0040`)** are hardened with PostgreSQL triggers. Create a new Revision / Amendment / Reinspection rather than attempting SQL `UPDATE`/`DELETE` on locked historical records.
   - Sales Order fulfillment updates must run via `salesOrderService.applyFulfillmentProgressTx` (which sets `rollamo.so_fulfillment_ctx = 'FULFILLMENT_UPDATE'` inside the transaction); commercial columns remain strictly immutable.
4. **BOM Deferred Constraint (`0014`):** Updating `bom_headers.activeRevisionId` and setting `bom_revisions.status = 'ACTIVE'` must happen inside the same database transaction because `fn_check_bom_active_revision_consistency` evaluates at `COMMIT`.
5. **Maintain Canonical Lock Order:** Multi-item locking (e.g., Quotations locking Costing/DFM items) always sorts UUIDs ascending before acquiring row locks to prevent deadlocks under concurrent HTTP requests.
6. **Never Use `Asia/Kolkata` as a Silent Fallback for Multi-Timezone Entities:** Follow the Maintenance timezone rule (`getOrganizationTimezone`): throw an explicit domain error if an organization timezone is missing or invalid rather than silently assuming IST or UTC.
7. **Schema & Migration Discipline:** Whenever modifying `backend/src/database/schema/*.ts`, run `npx drizzle-kit generate` and verify `npx drizzle-kit check` (`0000`–`latest` continuous snapshot `id` -> `prevId` chain with zero drift) before writing runtime tests.
