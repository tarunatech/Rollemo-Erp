# Rollamo-Eng ERP — Vendor Management Module Implementation Audit

**Date:** 2026-12-11  
**Baseline Verification:** Backend `93/93` tests passing (`node --import tsx --test`); Frontend `npm run typecheck` and `npm run build` verified (`vitest` worker pool hit OneDrive `UNKNOWN: read` on dehydrated `node_modules` — will restore before Phase 8 verification).

---

## 1. Existing Backend Architecture
- **Runtime & Framework:** Express `5.3.0`, TypeScript (ESM with `.js` import extensions), PostgreSQL (`pg` + Drizzle ORM `^0.45.4`), Zod `^4.6.7`, Pino logger with secret redaction, Socket.IO `^4.8.4`.
- **Entry & Routing:** `backend/src/app.ts` mounts versioned routes under `/api/v1`: `/health`, `/auth`, `/notifications`, `/admin/organization`, `/admin/settings`, `/admin/users`, `/admin/employees`, `/admin/document-sequences`, `/admin/audit-logs`, and `/admin` (RBAC).
- **Module Pattern:** Each domain under `backend/src/modules/<module>/` follows `*.repository.ts`, `*.service.ts`, `*.controller.ts`, `*.routes.ts`, `*.validation.ts`, and `index.ts`.
- **Middleware Order:** `requireAuth` -> `requireCsrf` (on mutations) -> `requireAnyPermission` / `requirePermission` -> `validateRequest` -> `asyncHandler` controller.

## 2. Existing Frontend Architecture
- **Runtime & Framework:** React `19.3.1`, TypeScript strict mode, Vite `8.3.5`, Tailwind CSS `v4`, React Router `v7`, TanStack React Query `v5`, Zustand `v5`, Axios, React Hook Form + Zod, Sonner toasts, Lucide icons.
- **Layout & Navigation:** `MainLayout` with `Sidebar` (`frontend/src/app/config/navigation.ts`) and `Topbar` (single-location, no plant selector, notification bell + unread badge).
- **Routing:** `frontend/src/app/router/routes.ts`, `lazyPages.ts`, `index.tsx` with `ProtectedRoute` (`requiredPermissions` + `requireAll={false}`).
- **Data Layer:** `apiClient.ts` (`apiGet`, `apiGetPaginated`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`), `endpoints.ts`, `queryKeys.ts` (`createModuleQueryKeys`), and `src/modules/<module>/` (Note: existing modules live under `src/modules/auth/`, `src/modules/dashboard/`, `src/modules/admin/`; Vendor Management will follow `src/modules/vendors/` to stay consistent with the existing codebase).

## 3. Existing Database Tables Relevant to Vendor Management
- `users`: Referenced for `created_by`, `updated_by`, `uploaded_by` foreign keys (`ON DELETE SET NULL`).
- `organizations`: Single-location organization record (`defaultCurrency: 'INR'`).
- `organization_settings`: Stores `finance.default_currency`, `finance.supported_currencies`, `finance.tax_regime`.
- `document_sequences`: Stores sequence counters per `document_type`.
- `audit_logs`: Immutable business audit trail (`actor_user_id`, `action`, `module`, `entity_type`, `entity_id`, `previous_values`, `updated_values`, `metadata`).
- `notifications`: Persisted user notifications + Socket.IO `user:<id>` delivery.
- **Gap:** No `vendors`, `vendor_categories`, `vendor_contacts`, `vendor_addresses`, `vendor_bank_accounts`, or shared `documents` / `attachments` tables exist yet.

## 4. Existing Reusable Services and Utilities
- **Transactions:** `withTransaction` & `DbExecutor` (`backend/src/database/transaction.ts`).
- **RBAC:** `requireAuth` (`auth.middleware.ts`) and `requirePermission` / `requireAnyPermission` (`rbac.middleware.ts`).
- **Validation:** `validateRequest` (`validate.middleware.ts`).
- **Errors & Async:** `ApiError` (`utils/ApiError.ts`), `asyncHandler` (`utils/asyncHandler.ts`).
- **Audit:** `auditLogService.record(input, tx)` (`modules/audit/auditLog.service.ts`) — automatically redacts sensitive keys (`password`, `token`, `secret`, etc.).
- **Notifications:** `notificationService.notifyAdmins(...)` (`modules/notifications/notification.service.ts`).
- **Document Numbering:** `documentSequenceService.allocateNextNumber('VENDOR', { tx })` (`modules/document-sequences/documentSequence.service.ts`).
- **Document/Attachment Infrastructure:** None exists yet. A reusable `documents` module (`backend/src/modules/documents/`) will be created so Vendor Management (and future Purchase, Quality, and Engineering modules) can store files safely on disk outside public web roots with metadata in PostgreSQL (`stored_documents` table), file type/size validation, safe UUID filenames, and RBAC-protected download streaming.

## 5. Existing RBAC Permissions That Can Be Reused
- `rbac.catalog.ts` already seeds:
  - `purchase.vendors.read` ("View vendor master records")
  - `purchase.vendors.create` ("Create vendor master records")
  - `purchase.vendors.update` ("Update vendor master records")
  - `documents.files.read`, `documents.files.upload`, `documents.files.delete`
- **Extension:** Add granular `vendors.*` permissions (`vendors.vendor.view`, `vendors.vendor.create`, `vendors.vendor.update`, `vendors.vendor.activate`, `vendors.vendor.deactivate`, `vendors.contact.manage`, `vendors.address.manage`, `vendors.document.view`, `vendors.document.upload`, `vendors.document.delete`, `vendors.category.manage`, `vendors.bank_details.view`, `vendors.bank_details.manage`) and assign them to `SUPER_ADMIN`, `PURCHASE_MANAGER`, and `FINANCE_MANAGER` idempotently. Route guards will accept `requireAnyPermission` combining `vendors.*` and legacy `purchase.vendors.*` where appropriate.

## 6. Existing Document Numbering Capabilities
- `documentSequenceService` uses PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) inside a transaction and supports configurable `prefix`, `padding`, and `resetCycle` (`CALENDAR_YEAR`, `FINANCIAL_YEAR`, `NONE`).
- Adding `{ documentType: 'VENDOR', prefix: 'VND', padding: 5, resetCycle: 'NONE' }` (e.g. `VND-00001`) to `DEFAULT_DOCUMENT_SEQUENCES` reuses the exact existing numbering engine without creating a second mechanism.

## 7. Existing Audit and Notification Integration
- All vendor mutations (create, update, activate/deactivate, contact/address/bank changes, document upload/delete, category management) will call `auditLogService.record(..., tx)` inside the same database transaction.
- Bank account numbers will be masked (`****1234`) in API responses for users without `vendors.bank_details.view`, and full account numbers will NEVER be written to `audit_logs` (masked before auditing).
- Vendor activation/deactivation will notify administrators via `notificationService.notifyAdmins(...)`.

## 8. Files and Modules That Will Need Modification
- `backend/src/database/schema/enums.ts`, `index.ts`, `relations.ts`
- `backend/src/database/seeds/rbac.catalog.ts`
- `backend/src/modules/document-sequences/documentSequence.service.ts` (add `VENDOR` default sequence)
- `backend/src/app.ts` (mount `/api/v1/vendors` and `/api/v1/documents`)
- `frontend/src/services/api/endpoints.ts`, `frontend/src/constants/queryKeys.ts`
- `frontend/src/app/router/routes.ts`, `lazyPages.ts`, `index.tsx`
- `frontend/src/app/config/navigation.ts`
- `docs/API_DOCUMENTATION.md`, `docs/PROJECT_DOCUMENTATION.md`

## 9. New Files and Modules That Will Be Created
- **Database Migration:** `backend/src/database/migrations/0002_vendor_management.sql` (+ `_journal.json` update)
- **Schemas:** `backend/src/database/schema/documents.schema.ts`, `backend/src/database/schema/vendors.schema.ts`
- **Backend Modules:**
  - `backend/src/modules/documents/` (reusable file upload/download/metadata service using native Node/Express streaming or raw/multipart handling without unnecessary dependencies)
  - `backend/src/modules/vendors/` (`vendors.repository.ts`, `vendors.service.ts`, `vendors.controller.ts`, `vendors.routes.ts`, `vendors.validation.ts`, `vendors.constants.ts`, `index.ts`)
- **Frontend Module:** `frontend/src/modules/vendors/` (`types/`, `services/`, `hooks/`, `pages/VendorsListPage.tsx`, `pages/VendorCreatePage.tsx`, `pages/VendorDetailPage.tsx`, `pages/VendorEditPage.tsx`, `components/VendorForm.tsx`)
- **Tests:** `backend/src/tests/vendors.test.ts`, `frontend/src/tests/vendors.test.tsx`
- **Docs:** `docs/VENDOR_MANAGEMENT.md`

## 10. Potential Conflicts or Architectural Risks
- **No `multer` package installed:** `backend/package.json` does not include `multer`, and the project rules discourage unnecessary dependencies. We can implement a clean, size-bounded base64/binary upload endpoint (or `express.raw` / JSON-wrapped validated file payload with strict MIME magic-byte/extension + size verification, up to e.g. 5 MB) in `documents` so zero new npm dependencies are required, and also support `GET /api/v1/documents/:documentId/download` with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
- **Single-Location Constraint:** No `plant_id` or branch scoping will be added to `vendors` or `vendor_addresses`.
- **No Assumed Product Master Data:** No material grades, item codes, or UOM links will be added to vendors.

## 11. Confirmation of No Duplication
- Reuses `users`, `organization_settings`, `document_sequences`, `audit_logs`, `notifications`, `withTransaction`, `requireAuth`, `requireAnyPermission`, `requireCsrf`, `validateRequest`, and `ApiError`.
- Does not duplicate employee profiles, currency management, or authentication/RBAC engines.
