# Rollamo Engineering ERP — Complete Project Documentation

**Organization:** Rollamo Die & Tool Pvt. Ltd. (`ROLLAMO ENGINEERING`)  
**Operating Model:** Single-organization, single-operating-location architecture  
**Repository Architecture:** Dual TypeScript workspaces (`backend/` + `frontend/`) sharing one canonical PostgreSQL database schema & Drizzle migration history.

---

## 1. Executive Summary & Current Project Coverage

Rollamo Engineering ERP is an internal Manufacturing Resource Planning & Enterprise Resource Planning platform built for **Rollamo Die & Tool Pvt. Ltd.** operating from a single location.

### Implemented Modules Today

1. **Backend Core, Auth, RBAC & Database Infrastructure**
   - Express `5.3.0` + TypeScript API mounted under `/api/v1` (`backend/src/app.ts`).
   - Strict Zod environment validation (`backend/src/config/env.ts`) and separated runtime (`DATABASE_URL`) vs migration (`MIGRATION_DATABASE_URL`) PostgreSQL pools with TLS verification (`DB_SSL_MODE=verify-full`).
   - Argon2id password hashing, HS256 JWT access tokens (`900s`), rotating opaque SHA-256 refresh tokens with family reuse detection, session-bound HMAC-SHA256 CSRF protection, rate limiting, and Socket.IO handshake + per-event revocation.
   - CLI-only interactive initial Super Admin bootstrap (`npm run db:bootstrap-admin`).

2. **Phase 1 ERP Administration & Foundation (`admin`, `organization`, `document-sequences`, `audit`, `notifications`)**
   - Organization Profile (`/api/v1/admin/organization`)
   - User Administration (`/api/v1/admin/users`) and Employee Profiles (`/api/v1/admin/employees`)
   - RBAC Roles & Permissions (`/api/v1/admin/roles`, `/api/v1/admin/permissions`)
   - System Settings (`/api/v1/admin/settings`)
   - Concurrent-safe Document Numbering (`/api/v1/admin/document-sequences`)
   - Immutable Audit Logs (`/api/v1/admin/audit-logs`) and Persisted Notifications (`/api/v1/notifications`)

3. **Vendor Management (`vendors`)**
   - Vendor Master CRUD, categories, contacts, addresses, bank accounts, documents, and activation/deactivation (`/api/v1/vendors`).

4. **Commercial, Engineering & Order Pipeline (`customers`, `enquiries`, `documents`, `rfqs`, `engineering`, `costing`, `quotations`, `sales-orders`)**
   - **Customers (`/api/v1/customers`)**: Customer master, contacts, documents, and related commercial history.
   - **Enquiries (`/api/v1/enquiries`)**: Customer enquiries, activities, documents, and conversion guards to RFQs.
   - **Documents (`/api/v1/documents`)**: Shared document lifecycle, checksums, and attachments.
   - **RFQs (`/api/v1/rfqs`)**: RFQ management, line items, DFM queue, costing summary, and quotation links.
   - **Engineering & DFM (`/api/v1/engineering`)**: Engineering queue, item context, drawing revisions, DFM reviews, and observations.
   - **Costing (`/api/v1/costing`)**: Costing queue, item costing sheets, and RFQ costing summaries.
   - **Quotations (`/api/v1/quotations`)**: Quotation creation, revisions, item charges, immutability rules, and history.
   - **Sales Orders (`/api/v1/sales-orders`)**: Sales orders, line items, delivery schedules, amendments, revisions, and history.

5. **Item Master Management (`item-master`)**
   - **Raw Material Master (`/api/v1/item-master/raw-materials`)**: Canonical raw material grades (`raw_materials`), case-insensitive uniqueness, search, pagination, and deactivation protection when referenced by active parts.
   - **Raw Material Sizes (`/api/v1/item-master/raw-materials/:id/sizes`)**: Parent-child normalized sizes (`raw_material_sizes`) with single and bulk creation (up to 100 per batch), `Ø` and trailing-zero preservation, and active-part deactivation checks.
   - **Raw Material Supplier Associations (`/api/v1/item-master/raw-materials/:id/suppliers`)**: Material-level supplier links (`raw_material_suppliers`) supporting verified Vendor Master links (`VERIFIED`) and unmatched Excel text (`NEEDS_REVIEW`) without creating duplicate vendor records.
   - **Parts Master (`/api/v1/item-master/parts`)**: Part records (`parts`) referencing canonical raw materials and sizes via composite foreign keys, preserving leading zeroes in string identifiers, `YYYY-MM-DD` drawing revision dates, and `numeric(12,4)` decimal weights.
   - **Excel Import (`/api/v1/item-master/import`)**: `.xlsx` upload & preview (`/preview`), paginated section slices (`/preview/:token`), per-record `UPDATE` / `KEEP_EXISTING` decisions (`/preview/:token/decisions`), and atomic single-use commit with reconciliation report (`/commit`).

### Planned Future Modules
- Production, MRP, Purchase Orders, Inventory & Stores, Material Requests, Subcontracting, Quality Management, Dispatch, Finance & GST, Machines, and Reports.

---

## 2. Technology Stack & Versions

| Layer | Technology | Version (`package.json`) |
|---|---|---|
| Backend Runtime | Node.js, TypeScript | `typescript ^7.0.2`, `tsx ^4.23.15` |
| Backend Framework | Express | `^5.3.0` |
| Database / ORM | PostgreSQL (`pg ^8.23.1`), Drizzle ORM & Kit | `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11` |
| Security & Auth | `argon2`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit` | `argon2 ^0.45.2`, `jsonwebtoken ^9.0.3`, `express-rate-limit ^8.7.5` |
| Realtime, Parsing & Logging | `socket.io`, `busboy`, `pino`, `pino-http`, `zod` | `socket.io ^4.8.4`, `pino ^10.4.0`, `zod ^4.6.7` |
| Frontend Core | React, React DOM, TypeScript, Vite | `react ^19.3.1`, `typescript ^5.9.3`, `vite ^8.3.5` |
| State & Data Fetching | TanStack React Query, Zustand, Axios | `@tanstack/react-query ^5.105.3`, `zustand ^5.0.16`, `axios ^1.21.0` |
| Routing, Forms & UI | React Router DOM, React Hook Form, Zod, Tailwind CSS v4, Lucide, Sonner | `react-router-dom ^7.18.5`, `react-hook-form ^7.91.0`, `tailwindcss ^4.3.4` |
| Testing | Node native `node:test` (backend), Vitest + `jsdom` (frontend) | `vitest ^5.1.2`, `jsdom ^29.1.1` |

---

## 3. Repository & Module Structure

### 3.1 Backend (`backend/src/`)

- **Modules (`backend/src/modules/`):**
  - `admin/` — Users, employees, roles, permissions, settings, audit logs views
  - `audit/` — Transactional `auditLogService`
  - `auth/` — Login, refresh rotation, logout, logout-all, `/me`, `/sessions`
  - `costing/` — Costing queue & costing sheets
  - `customers/` — Customer Master & contacts/documents
  - `document-sequences/` — Concurrent-safe document sequence allocation
  - `documents/` — Shared document upload/storage/checksum validation
  - `engineering/` — Engineering queue, drawing revisions, DFM reviews
  - `enquiries/` — Customer enquiries & RFQ conversion
  - `health/` — `GET /health`, `GET /health/live`
  - `item-master/` — `raw-materials/` (materials, sizes, suppliers), `parts/`, `import/`
  - `notifications/` — Persisted notifications & Socket.IO dispatch
  - `organization/` — Single-organization profile
  - `quotations/` — Quotations, revisions, item charges, immutability
  - `rfqs/` — RFQ management & items
  - `sales-orders/` — Sales orders, schedules, amendments, revisions
  - `vendors/` — Vendor Master, categories, contacts, addresses, bank accounts, documents

- **Database Schema & Migrations (`backend/src/database/`):**
  - **Schema files (`schema/`):** `auditLogs.schema.ts`, `commercial.schema.ts`, `costing.schema.ts`, `customers.schema.ts`, `documents.schema.ts`, `documentSequences.schema.ts`, `engineering.schema.ts`, `enums.ts`, `index.ts`, `itemMaster.schema.ts`, `notifications.schema.ts`, `organization.schema.ts`, `organizationSettings.schema.ts`, `quotation.schema.ts`, `rbac.schema.ts`, `relations.ts`, `salesOrders.schema.ts`, `securityEvents.schema.ts`, `sessions.schema.ts`, `users.schema.ts`, `vendors.schema.ts`.
  - **Migrations (`migrations/`):**
    - `0000_slim_fallen_one.sql` — Core auth, RBAC, sessions, security events
    - `0001_phase1_erp_admin.sql` — Organization, settings, document sequences, audit logs, notifications
    - `0002_vendor_management.sql` — Vendor Master tables
    - `0003_phase2a_commercial_foundation.sql` — Customers, enquiries, RFQs
    - `0004_phase2c_document_lifecycle.sql` — Shared document lifecycle
    - `0005_phase2d_enquiry_rfq_conversion_guard.sql` — Enquiry-to-RFQ conversion guards
    - `0006_phase2e_engineering_dfm.sql` — Engineering & DFM tables
    - `0007_phase2f_costing_management.sql` — Costing sheets & breakdowns
    - `0008_phase2g_quotation_management.sql` — Quotations
    - `0009_phase2g_quotation_item_charges.sql` — Quotation item charges
    - `0010_phase2g_quotation_immutability.sql` — Quotation immutability constraints
    - `0011_exotic_tarantula.sql` — Item Master (`raw_materials`, `raw_material_sizes`, `raw_material_suppliers`, `parts`)
    - `0012_phase2p_sales_orders.sql` — Sales Orders & schedules

### 3.2 Frontend (`frontend/src/`)

- **Modules (`frontend/src/modules/`):**
  - `admin/` — Organization, Users, User Detail, Roles, Role Permissions, Employees, System Settings, Document Numbering, Audit Logs, Notifications
  - `auth/` — LoginPage, SessionsPage, authService, crossTabAuthCoordinator, RBAC/CSRF helpers
  - `costing/` — CostingQueuePage, CostingWorkspacePage, CostingSheetDetailPage
  - `customers/` — CustomersListPage, CustomerCreatePage, CustomerDetailPage, CustomerEditPage
  - `dashboard/` — DashboardPage & SystemStatusCard
  - `engineering/` — EngineeringQueuePage, EngineeringItemDetailPage
  - `enquiries/` — EnquiriesListPage, EnquiryCreatePage, EnquiryDetailPage, EnquiryEditPage
  - `item-master/` — RawMaterialsListPage, RawMaterialDetailPage (Overview, Sizes, Suppliers tabs), PartsListPage, PartDetailPage, ItemMasterImportPage
  - `quotations/` — QuotationsListPage, QuotationCreatePage, QuotationDetailPage
  - `rfqs/` — RfqsListPage, RfqCreatePage, RfqDetailPage, RfqEditPage
  - `sales-orders/` — SalesOrdersListPage, SalesOrderCreatePage, SalesOrderDetailPage
  - `vendors/` — VendorsListPage, VendorCreatePage, VendorDetailPage, VendorEditPage

---

## 4. Mounted API & Frontend Route Inventory

### 4.1 Backend `/api/v1` Routes (`backend/src/app.ts`)
- `/api/v1/health`, `/api/v1/auth`, `/api/v1/notifications`
- `/api/v1/admin/organization`, `/api/v1/admin/settings`, `/api/v1/admin/users`, `/api/v1/admin/employees`, `/api/v1/admin/document-sequences`, `/api/v1/admin/audit-logs`, `/api/v1/admin` (RBAC)
- `/api/v1/customers`, `/api/v1/documents`, `/api/v1/enquiries`, `/api/v1/rfqs`, `/api/v1/engineering`, `/api/v1/costing`, `/api/v1/quotations`, `/api/v1/sales-orders`
- `/api/v1/vendors`
- `/api/v1/item-master/raw-materials`, `/api/v1/item-master/parts`, `/api/v1/item-master/import`

### 4.2 Frontend Routes (`frontend/src/app/router/routes.ts`)
- **Auth & Core:** `/login`, `/`, `/settings/sessions`
- **Admin:** `/admin/notifications`, `/admin/organization`, `/admin/users`, `/admin/users/:userId`, `/admin/employees`, `/admin/roles`, `/admin/roles/:roleId/permissions`, `/admin/settings`, `/admin/document-sequences`, `/admin/audit-logs`
- **Commercial:** `/customers` (`new`, `:customerId`, `:customerId/edit`), `/enquiries` (`new`, `:enquiryId`, `:enquiryId/edit`), `/rfqs` (`new`, `:rfqId`, `:rfqId/edit`), `/quotations` (`new`, `:quotationId`), `/sales-orders` (`new`, `:salesOrderId`)
- **Engineering & Costing:** `/engineering`, `/engineering/items/:rfqItemId`, `/costing`, `/costing/items/:rfqItemId`, `/costing/sheets/:costingSheetId`
- **Supply Chain & Item Master:** `/vendors` (`new`, `:vendorId`, `:vendorId/edit`), `/item-master/raw-materials` (`:id`), `/item-master/parts` (`:id`), `/item-master/import`

---

## 5. Automated Verification Inventory

- **Backend (`cd backend`):** `npm run typecheck` (`tsc --noEmit`), `npm run build`, and `node:test` + `tsx` suites across auth, RBAC, Phase 1 Admin, Vendor Management, Commercial/Engineering/Costing/Quotation/Sales Order, and Item Master (`9` Item Master suites / `47` tests verified).
- **Frontend (`cd frontend`):** `npm run typecheck` (`tsc -b`), targeted ESLint, `npm run build` (`vite build`), and `npm test` (`13` Vitest suites / `59` tests passing across auth, admin, vendors, and Item Master).

---

## Related Documentation

- [API Documentation](API_DOCUMENTATION.md)
- [Architecture & Database Operations](ARCHITECTURE.md)
- [Initial Super Admin CLI Bootstrap](AUTH_BOOTSTRAP.md)
- [Vendor Management Module](VENDOR_MANAGEMENT.md)
- [Vendor Module Implementation Audit](VENDOR_MODULE_IMPLEMENTATION_AUDIT.md)
