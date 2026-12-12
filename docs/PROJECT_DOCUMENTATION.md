# Rollamo Engineering ERP — Complete Project Documentation (Phase 1 Administration & Foundation)

**Organization:** Rollamo Die & Tool Pvt. Ltd. (`ROLLAMO ENGINEERING`)  
**Current Milestone Completed:** **Phase 1 — ERP Administration & Foundation Completion**  
**Operating Model:** Single-organization, single-operating-location architecture  
**Repository Architecture:** Dual TypeScript workspaces (`backend/` + `frontend/`) sharing one canonical PostgreSQL database schema & Drizzle migration history.

---

## 1. Executive Summary & Current Project Coverage

Rollamo Engineering ERP is an internal Manufacturing Resource Planning & Enterprise Resource Planning platform built for **Rollamo Die & Tool Pvt. Ltd.** operating from a single location.

### What Is Implemented Today

1. **Backend Core & Database Infrastructure**
   - Express `5.3.0` + TypeScript API under `/api/v1`.
   - Strict Zod environment validation ([env.ts](../backend/src/config/env.ts)): fails production startup on missing secrets, wildcard CORS, unsafe TLS settings, or blind proxy trust (`TRUST_PROXY=true`).
   - Separated database connections:
     - Runtime app pool (`DATABASE_URL`, Transaction Pooler `6543` in dev / local PostgreSQL in prod).
     - Migration runner & Drizzle Kit (`MIGRATION_DATABASE_URL`, Session Pooler `5432` in dev / local PostgreSQL DDL role in prod, never falls back to `DATABASE_URL`).
   - TLS certificate verification (`DB_SSL_MODE=verify-full` + `DB_SSL_CA_PATH`).
   - Pino structured logging with automatic secret/cookie/credential redaction and `sanitizeDatabaseError`.
   - Safe health probes (`GET /api/v1/health`, `GET /api/v1/health/live`).

2. **Canonical PostgreSQL Schema & RBAC Seed**
   - Drizzle schema + migrations `0000_slim_fallen_one.sql` and `0001_phase1_erp_admin.sql`.
   - `14` application tables, `7` PostgreSQL enums, foreign keys, check constraints, and filtered indexes.
   - Idempotent RBAC seed (`9` roles, `90` `module.resource.action` permissions — `74` foundation/module permissions + `16` `admin.*` administration permissions, zero hardcoded users/passwords).

3. **Authentication, RBAC, CSRF, Rate Limiting & Socket.IO**
   - Argon2id password hashing (`64 MiB`, `t=3`, `p=1`) with transparent rehash policy and timing-safe dummy verification on unknown emails.
   - Short-lived HS256 JWT access tokens (`900s` default) + repository layer (`UserRepository`, `SessionRepository`, `RefreshTokenRepository`, `SecurityEventRepository`).
   - Fixed-lifetime browser sessions (`7` days default) + opaque 32-byte SHA-256 refresh token rotation with atomic family-wide replay/reuse detection.
   - CLI-only interactive initial Super Admin bootstrap (`npm run db:bootstrap-admin`, row-locked via `SELECT ... FOR UPDATE`).
   - Mounted `/api/v1/auth` router protected by `requireAuth`, `requirePermission` / `requireAnyPermission` / `requireAllPermissions`, `requireCsrf` / `requireCsrfForLogout` / `requireTrustedOriginForLogin`, `loginRateLimiter`, and `refreshRateLimiter`.
   - Socket.IO server ([sockets/index.ts](../backend/src/sockets/index.ts)): handshake JWT + DB verification, synchronous `user:<id>` and `session:<id>` room joins, per-event DB revalidation, and automatic socket disconnection on revocation/deactivation.

4. **Phase 1 ERP Administration & Foundation Modules**
   - **Organization Profile (`/api/v1/admin/organization`)**: Single-organization profile management (`organizations`) with audit logging and admin notifications.
   - **User Administration (`/api/v1/admin/users`)**: User listing/search/filtering, creation, status activation/deactivation (auto-revoking active sessions & sockets), role assignment with `SUPER_ADMIN` escalation guard, effective permission inspection, session listing/revocation, and secure password reset.
   - **Employee Profile Administration (`/api/v1/admin/employees`)**: Workforce directory (`employee_profiles` extended with `department`, `email`, `employment_status`) with optional 1:1 linking to `users` while keeping authentication identity separate from HR records.
   - **RBAC Administration (`/api/v1/admin/roles`, `/api/v1/admin/permissions`)**: Role listing, creation, editing, activation/deactivation, and permission assignment with safeguards preventing deactivation of `SUPER_ADMIN` or removal of critical system permissions.
   - **System Settings (`/api/v1/admin/settings`)**: Database-backed configuration (`organization_settings`) across `ORGANIZATION`, `OPERATIONAL`, `SECURITY`, and `FINANCIAL` categories with allowlisted key validation and audit history.
   - **Document Numbering Service (`/api/v1/admin/document-sequences`)**: Transaction-safe (`SELECT ... FOR UPDATE`) sequence allocation (`document_sequences`) for `ENQUIRY`, `QUOTATION`, `SALES_ORDER`, `MATERIAL_REQUEST`, `PURCHASE_ORDER`, `WORK_ORDER`, `QUALITY_REPORT`, `DELIVERY_CHALLAN`, and `INVOICE`, supporting `CALENDAR_YEAR`, `FINANCIAL_YEAR`, and `NONE` reset cycles.
   - **General ERP Audit Logs (`/api/v1/admin/audit-logs`)**: Immutable `audit_logs` table recording actor, action, module, entity, previous/updated values (with automatic secret/token/password redaction), and filtering/pagination.
   - **Notification Infrastructure (`/api/v1/notifications`)**: Persisted `notifications` table integrated with Socket.IO `user:<id>` rooms (`notification:new` event) and Topbar unread badge.

5. **Frontend Application & Administration UI**
   - React `19.3.1` + Vite `8.3.5` + Tailwind CSS `v4` + TanStack Query `v5` + Zustand `v5` + Axios + React Hook Form + Zod.
   - Memory-only token & CSRF store (`tokenStorage.ts`), Axios single-flight refresh, cross-tab Web Locks + `BroadcastChannel` coordination, and CSRF topology validation.
   - Single-location Topbar (plant selector removed) with live Notification Centre link & unread count badge, Sign Out, and Active Sessions shortcut.
   - All 10 Administration pages lazy-loaded and permission-gated in `router/index.tsx` and `navigation.ts`.

### What Is Planned Next (Business Modules)

- **ERP Business Modules** (RBAC permissions already seeded in `permissions` table; document numbering ready):
  CRM & Customers, Enquiries, Quotations, Engineering & DFM, Costing, Sales Orders, Production, MRP, Purchase & Vendors, Inventory & Stores, Material Requests, Subcontracting, Quality Management, Dispatch, Finance & GST, Machines, Documents, and Reports.

---

## 2. Technology Stack & Versions

| Layer | Technology | Version (`package.json`) |
|---|---|---|
| Backend Runtime | Node.js, TypeScript | `typescript ^7.0.2`, `tsx ^4.23.15` |
| Backend Framework | Express | `^5.3.0` |
| Database / ORM | PostgreSQL (`pg ^8.23.1`), Drizzle ORM & Kit | `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11` |
| Security & Auth | `argon2`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit` | `argon2 ^0.45.2`, `jsonwebtoken ^9.0.3`, `express-rate-limit ^8.7.5` |
| Realtime & Logging | `socket.io`, `pino`, `pino-http`, `zod` | `socket.io ^4.8.4`, `pino ^10.4.0`, `zod ^4.6.7` |
| Frontend Core | React, React DOM, TypeScript, Vite | `react ^19.3.1`, `typescript ^5.9.3`, `vite ^8.3.5` |
| State & Data Fetching | TanStack React Query, Zustand, Axios | `@tanstack/react-query ^5.105.3`, `zustand ^5.0.16`, `axios ^1.21.0` |
| Routing, Forms & UI | React Router DOM, React Hook Form, Zod, Tailwind CSS v4, Lucide, Sonner | `react-router-dom ^7.18.5`, `react-hook-form ^7.91.0`, `tailwindcss ^4.3.4` |
| Testing | Node native `node:test` (backend), Vitest + `jsdom` (frontend) | `vitest ^5.1.2`, `jsdom ^29.1.1` |

---

## 3. Core Architecture & End-to-End Flows

### 3.1 Authentication, Session & Cross-Tab Flow
1. **Login**: `POST /api/v1/auth/login` verifies credentials with Argon2id (and dummy hash on unknown emails), creates a fixed-lifetime `sessions` row + initial `refresh_tokens` family, issues an HS256 JWT (`900s`) + HMAC-SHA256 `rollamo_csrf` cookie + `HttpOnly` `rollamo_rt` cookie.
2. **Request Authorization**: Every protected endpoint runs `requireAuth` (reloads user + session from PostgreSQL) followed by `requireAnyPermission` / `requirePermission` (checks deduplicated union of active permissions on active roles) and `requireCsrf` on state-changing routes.
3. **Token Refresh & Replay Protection**: On `401` or reload, frontend `crossTabAuthCoordinator` acquires a Web Lock (`navigator.locks`), executes single-flight `POST /api/v1/auth/refresh`, rotates the opaque refresh token inside a transaction, and broadcasts `REFRESH_COMPLETED` (or `AUTH_INVALIDATED` / `LOGOUT`) to sibling tabs. Reuse of a consumed token revokes the entire family and disconnects Socket.IO sessions.

### 3.2 Administration & Audit/Notification Flow
1. **Transactional Mutation**: Admin services (`organization`, `settings`, `userAdmin`, `employee`, `rbacAdmin`, `documentSequence`) execute updates inside `withTransaction(async (tx) => ...)`.
2. **Immutable Audit Trail**: Within the same transaction `tx`, `auditLogService.record(..., tx)` persists `previousValues`, `updatedValues`, `actorUserId`, `action`, `module`, and `entityId`, automatically redacting sensitive keys (`password`, `token`, `secret`, `cookie`, `authorization`, connection strings).
3. **Security Events & Session Revocation**: Role/permission changes and account status changes also record `security_events`. Deactivating a user or resetting their password calls `sessionService.logoutAll` to revoke DB sessions and sever active Socket.IO connections immediately.
4. **Notifications**: `notificationService.createNotification` / `notifyAdmins` persists notifications in `notifications` and emits `notification:new` to `user:<recipientUserId>` via Socket.IO.

### 3.3 Document Numbering Flow
- Business modules call `documentSequenceService.allocateNextNumber(documentType, { tx })` inside their creation transaction.
- The repository executes `SELECT ... FOR UPDATE` on `document_sequences` for `document_type`, computes the target period (`CALENDAR_YEAR` e.g. `2026`, `FINANCIAL_YEAR` e.g. `2026-27`, or `GLOBAL`), resets `nextNumber` to `1` if the period rolled over, formats `<PREFIX>-<PERIOD>-<ZERO_PADDED_NUM>`, and increments `next_number`.

---

## 4. Database Schema & RBAC Reference

### 4.1 PostgreSQL Enums (`enums.ts`)
- `user_status`: `'ACTIVE' | 'DISABLED' | 'LOCKED'`
- `session_status`: `'ACTIVE' | 'REVOKED' | 'EXPIRED'`
- `security_event_type`: `13` security event types (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `LOGOUT_ALL`, `TOKEN_REFRESH`, `TOKEN_REUSE_DETECTED`, `SESSION_REVOKED`, `ACCOUNT_LOCKED`, `ACCOUNT_STATUS_CHANGED`, `ROLE_ASSIGNED`, `ROLE_REVOKED`, `PERMISSION_CHANGED`, `ACCESS_DENIED`)
- `employment_status`: `'ACTIVE' | 'INACTIVE' | 'ON_LEAVE' | 'TERMINATED'`
- `setting_category`: `'ORGANIZATION' | 'OPERATIONAL' | 'SECURITY' | 'FINANCIAL'`
- `document_reset_cycle`: `'FINANCIAL_YEAR' | 'CALENDAR_YEAR' | 'NONE'`
- `notification_category`: `'ADMIN' | 'SECURITY' | 'SYSTEM'`

### 4.2 Canonical Tables (`backend/src/database/schema/`)

| Table | Purpose & Key Design Rules |
|---|---|
| `users` | Auth credentials only (`email`, `password_hash`, `status`, `last_login_at`, `password_changed_at`). Case-insensitive uniqueness via `users_email_lower_uq`. |
| `employee_profiles` | Optional 1:1 HR identity (`user_id` nullable `ON DELETE SET NULL`, `employee_code` case-insensitive unique, `first_name`, `last_name`, `department`, `designation`, `phone`, `email`, `employment_status`, `is_active`, `joined_at`). |
| `roles` | Configurable RBAC roles (`code` uppercase check constraint + unique, `name`, `description`, `is_system`, `is_active`). |
| `permissions` | Data-driven `module.resource.action` permission keys (`permissions_module_resource_action_uq`, `permissions_key_uq`, `permissions_key_format_chk`). |
| `user_roles` | Many-to-many user-to-role join (`user_roles_pk` composite PK, `assigned_by` audit column). |
| `role_permissions` | Many-to-many role-to-permission join (`role_permissions_pk` composite PK). |
| `sessions` | Browser/device session state (`status`, `ip_address`, `user_agent`, `created_at`, `last_used_at`, fixed `expires_at`, `revoked_at`, `revocation_reason`). |
| `refresh_tokens` | SHA-256 `token_hash` (unique), `family_id`, `consumed_at`, `revoked_at`, `replaced_by_token_id`, partial unique index `refresh_tokens_active_family_uq`. |
| `security_events` | Immutable sanitized security audit log (`user_id`/`session_id` preserved with `ON DELETE SET NULL`). |
| `organizations` | Single primary organization profile (`name`, `legal_name`, `code`, `gstin`, `registered_address`, `country`, `state`, `city`, `contact_email`, `contact_number`, `website`, `default_currency`, `timezone`, `is_active`). |
| `organization_settings` | Key-value JSONB system settings grouped by `category` (`ORGANIZATION`, `OPERATIONAL`, `SECURITY`, `FINANCIAL`), `is_public`, `updated_by`. |
| `document_sequences` | Concurrent-safe sequence counters per `document_type` (`prefix`, `padding`, `reset_cycle`, `current_period`, `next_number`, `is_active`). |
| `audit_logs` | Immutable business audit log (`actor_user_id`, `action`, `module`, `entity_type`, `entity_id`, `previous_values`, `updated_values`, `metadata`, `ip_address`, `user_agent`). |
| `notifications` | Persisted user notifications (`recipient_user_id`, `category`, `title`, `message`, `entity_type`, `entity_id`, `is_read`, `read_at`). |

### 4.3 Seeded Roles & Permissions (`rbac.catalog.ts` — 9 Roles, 90 Permissions)

- `SUPER_ADMIN` (`isSystem: true`, all `90` permissions including `admin.*`)
- `PRODUCTION_MANAGER`, `QUALITY_HEAD`, `SALES_DIRECTOR`, `FINANCE_MANAGER`, `PURCHASE_MANAGER`, `STORE_MANAGER`, `OPERATOR`, `EMPLOYEE`

---

## 5. Frontend Design System, Navigation & Routes

- **Visual Tokens ([tokens.css](../frontend/src/styles/tokens.css)):** Charcoal (`#1E1F22` / `#2A2C30`), Warm Canvas (`#FAF9F5`), Rollamo Gold accent (`#F5B800` / `#E0A800`), Surface (`#FFFFFF` / `#F5F4F0`), Border (`#E5E2DA`).
- **Single-Location UI Context:** No multi-plant selector in `Topbar` or `ui.store.ts`; `Topbar` includes sidebar toggle, currency selector (`INR`/`USD`), Notification Centre bell with unread badge, Active Sessions link, and Sign Out.
- **Registered Routes ([routes.ts](../frontend/src/app/router/routes.ts)):**
  - `/login` (`PublicOnlyRoute` -> `AuthLayout` -> `LoginPage`)
  - `/` (`ProtectedRoute` -> `MainLayout` -> `DashboardPage`)
  - `/settings/sessions` (`ProtectedRoute` -> `SessionsPage`)
  - `/admin/notifications` (`ProtectedRoute` -> `NotificationsPage`)
  - `/admin/organization` (`OrganizationProfilePage`)
  - `/admin/users` (`UsersListPage`) & `/admin/users/:userId` (`UserDetailPage`)
  - `/admin/employees` (`EmployeesListPage`)
  - `/admin/roles` (`RolesListPage`) & `/admin/roles/:roleId/permissions` (`RolePermissionsPage`)
  - `/admin/settings` (`SystemSettingsPage`)
  - `/admin/document-sequences` (`DocumentNumberingPage`)
  - `/admin/audit-logs` (`AuditLogsPage`)

---

## 6. Automated Verification Inventory

- **Backend (`cd backend && npm test`):** `93/93` tests passing across `33` suites (`env`, `database`, `schemaAndRbac`, `authFoundation`, `authRepositories`, `authWorkflows`, `securityMiddleware`, `securityClosure`, `socketRevocationHardening`, `phase1Admin`), plus `npm run typecheck` and `npm run build`.
- **Frontend (`cd frontend && npm test`):** `33/33` tests passing across `7` test files (`apiClient`, `queryAndState`, `authLifecycle`, `authAxiosInterceptors`, `authRoutingUi`, `crossTabAuth`, `phase1Admin`), plus `npm run typecheck` and `npm run build`.

---

## Related Documentation

- [API Documentation](API_DOCUMENTATION.md)
- [Architecture & Database Operations](ARCHITECTURE.md)
- [Initial Super Admin CLI Bootstrap](AUTH_BOOTSTRAP.md)
- [Vendor Management Module](VENDOR_MANAGEMENT.md)
- [Vendor Module Implementation Audit](VENDOR_MODULE_IMPLEMENTATION_AUDIT.md)
