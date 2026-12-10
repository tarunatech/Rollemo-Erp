# Rollamo Engineering ERP — Complete Project Documentation (Through Phase 3D.1)

**Organization:** Rollamo Die & Tool Pvt. Ltd. (`ROLLAMO ENGINEERING`)  
**Current Milestone Completed:** **Phase 3D.1 — Cross-Tab Authentication & CSRF Deployment Hardening**  
**Repository Architecture:** Dual TypeScript workspaces (`backend/` + `frontend/`) sharing one canonical PostgreSQL database schema & Drizzle migration history.

---

## 1. Executive Summary & Current Project Coverage

Rollamo Engineering ERP is an internal Manufacturing Resource Planning & Enterprise Resource Planning platform designed for multi-plant precision tooling and manufacturing operations (`SAVLI-P1`, `SAVLI-P2`, `GIDC-TR`, `YPSILANTI-US`), tuned for low-bandwidth (~4 Mbps) plant connectivity.

### What Is Implemented Today (Phases 1 – 3D.1)

1. **Backend Core & Database Infrastructure (Phase 1)**
   - Express `5.3.0` + TypeScript API under `/api/v1`.
   - Strict Zod environment validation ([env.ts](../backend/src/config/env.ts)): fails production startup on missing secrets, wildcard CORS, unsafe TLS settings, or blind proxy trust (`TRUST_PROXY=true`).
   - Separated database connections:
     - Runtime app pool (`DATABASE_URL`, Supabase Transaction Pooler `6543` in dev / local PostgreSQL in prod).
     - Migration runner & Drizzle Kit (`MIGRATION_DATABASE_URL`, Supabase Session Pooler `5432` in dev / local PostgreSQL DDL role in prod, never falls back to `DATABASE_URL`).
   - TLS certificate verification (`DB_SSL_MODE=verify-full` + `DB_SSL_CA_PATH` for Supabase CA).
   - Pino structured logging with automatic secret/cookie/credential redaction and `sanitizeDatabaseError`.
   - Safe health probes (`GET /api/v1/health`, `GET /api/v1/health/live`).

2. **Canonical PostgreSQL Schema & Initial RBAC Seed (Phase 2B / 2B.7)**
   - Drizzle schema + migration `0000_slim_fallen_one.sql` applied to Supabase dev database.
   - `9` application tables, `3` PostgreSQL enums, `11` foreign keys, `21` indexes (including expression case-insensitive unique indexes and partial unique family index `refresh_tokens_active_family_uq`).
   - Idempotent RBAC seed (`9` roles, `74` `module.resource.action` permissions, `181` role-permission mappings, zero hardcoded users/passwords).

3. **Backend Authentication, RBAC, CSRF, Rate Limiting & Socket.IO (Phases 3A – 3C.2)**
   - Argon2id password hashing (`64 MiB`, `t=3`, `p=1`) with transparent rehash policy and timing-safe dummy verification on unknown emails.
   - Short-lived HS256 JWT access tokens (`900s` default) + repository layer (`UserRepository`, `SessionRepository`, `RefreshTokenRepository`, `SecurityEventRepository`).
   - Fixed-lifetime browser sessions (`7` days default) + opaque 32-byte SHA-256 refresh token rotation with atomic family-wide replay/reuse detection.
   - CLI-only interactive initial Super Admin bootstrap (`npm run db:bootstrap-admin`, row-locked via `SELECT ... FOR UPDATE`).
   - Mounted `/api/v1/auth` router protected by:
     - `requireAuth` (authoritative PostgreSQL user/session reload on every request)
     - `requirePermission` / `requireAnyPermission` / `requireAllPermissions` (`ACCESS_DENIED` audit trail)
     - `requireCsrf` / `requireCsrfForLogout` / `requireTrustedOriginForLogin` (Origin/Referer validation + session-bound HMAC-SHA256 double-submit token)
     - `loginRateLimiter` (`login_ip` + `login_account` normalized email) & `refreshRateLimiter` (`refresh_ip`)
   - Socket.IO server ([sockets/index.ts](../backend/src/sockets/index.ts)):
     - Handshake JWT + authoritative DB verification.
     - Synchronous `user:<id>` and `session:<id>` room joins inside middleware before `connection`.
     - Per-event `socket.use` DB revalidation + `createSocketPermissionGuard` RBAC helper.
     - Best-effort `try/catch` disconnection on logout, logout-all, individual session revocation, refresh-token reuse detection, and inactive-user refresh attempts.

4. **Frontend Auth, Cross-Tab Coordination & RBAC UI (Phases 3D – 3D.1)**
   - React `19.3.1` + Vite `8.3.5` + Tailwind CSS `v4` + TanStack Query `v5` + Zustand `v5` + Axios.
   - Memory-only token & CSRF store ([tokenStorage.ts](../frontend/src/services/storage/tokenStorage.ts)) — zero `localStorage`/`sessionStorage` token storage, zero reading of `HttpOnly` refresh cookie (`rollamo_rt`).
   - Axios request/response interceptors with origin-scoped headers, same-tab single-flight refresh, retry cap (`_retry`), and automatic query/store invalidation.
   - Cross-tab refresh coordination ([crossTabAuthCoordinator.ts](../frontend/src/modules/auth/services/crossTabAuthCoordinator.ts)) using Web Locks (`navigator.locks`) + secret-free `BroadcastChannel` (`REFRESH_COMPLETED`, `AUTH_INVALIDATED`, `LOGOUT`) + CSRF topology validation ([csrfTopology.ts](../frontend/src/modules/auth/utils/csrfTopology.ts)), failing closed when coordination or CSRF topology is unsupported.
   - Login UI (`/login`), Active Sessions Management UI (`/settings/sessions`), Topbar user & sign-out controls, `ProtectedRoute` / `PublicOnlyRoute` + UI RBAC permission helpers (`hasPermission`, `hasAnyPermission`, `hasAllPermissions`, `Sidebar` UX filtering).

### What Is Planned Next (Phase 4+)

- **Admin User & Role Management Module:** Protected HTTP endpoints & UI (`settings.users.*`, `settings.roles.*`, `settings.security_events.read`) allowing `SUPER_ADMIN` to create/manage user accounts, assign/revoke roles, and lock/disable users (which automatically disconnects active sessions/sockets).
- **Planned Manufacturing & Business ERP Modules** (permissions already seeded in `permissions` table):
  CRM & Customers, Enquiries, Quotations, Engineering & DFM, Costing, Sales Orders, Production, MRP, Purchase & Vendors, Inventory & Stores, Material Requests, Subcontracting, Quality Management, Dispatch, Finance & GST, Employees & Profiles, Machines, Documents, Reports, and System Settings.

---

## 2. Technology Stack & Versions

| Layer | Technology | Version (`package.json`) |
|---|---|---|
| Backend Runtime | Node.js (verified `v24.0.2`), TypeScript | `typescript ^7.0.2`, `tsx ^4.23.15` |
| Backend Framework | Express | `^5.3.0` |
| Database / ORM | PostgreSQL (`pg ^8.23.1`), Drizzle ORM & Kit | `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11` |
| Security & Auth | `argon2`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit` | `argon2 ^0.45.2`, `jsonwebtoken ^9.0.3`, `express-rate-limit ^8.7.5` |
| Realtime & Logging | `socket.io`, `pino`, `pino-http`, `zod` | `socket.io ^4.8.4`, `pino ^10.4.0`, `zod ^4.6.7` |
| Frontend Core | React, React DOM, TypeScript, Vite | `react ^19.3.1`, `typescript ^5.9.3`, `vite ^8.3.5` |
| State & Data Fetching | TanStack React Query, Zustand, Axios | `@tanstack/react-query ^5.105.3`, `zustand ^5.0.16`, `axios ^1.21.0` |
| Routing, Forms & UI | React Router DOM, React Hook Form, Zod, Tailwind CSS v4, Lucide, Sonner | `react-router-dom ^7.18.5`, `react-hook-form ^7.91.0`, `tailwindcss ^4.3.4` |
| Testing | Node native `node:test` (backend), Vitest + `jsdom` (frontend) | `vitest ^5.1.2`, `jsdom ^29.1.1` |

---

## 3. Database Schema & RBAC Reference

### 3.1 PostgreSQL Enums (`enums.ts`)
- `user_status`: `'ACTIVE' | 'DISABLED' | 'LOCKED'`
- `session_status`: `'ACTIVE' | 'REVOKED' | 'EXPIRED'`
- `security_event_type`: `'LOGIN_SUCCESS' | 'LOGIN_FAILED' | 'LOGOUT' | 'LOGOUT_ALL' | 'TOKEN_REFRESH' | 'TOKEN_REUSE_DETECTED' | 'SESSION_REVOKED' | 'ACCOUNT_LOCKED' | 'ACCOUNT_STATUS_CHANGED' | 'ROLE_ASSIGNED' | 'ROLE_REVOKED' | 'PERMISSION_CHANGED' | 'ACCESS_DENIED'`

### 3.2 Canonical Tables (`backend/src/database/schema/`)

| Table | Purpose & Key Design Rules |
|---|---|
| `users` | Auth credentials only (`email`, `password_hash`, `status`, `last_login_at`, `password_changed_at`). Case-insensitive uniqueness via `users_email_lower_uq`. |
| `employee_profiles` | Optional 1:1 HR identity (`user_id` nullable `ON DELETE SET NULL`, `employee_code` case-insensitive unique). Separated from auth. |
| `roles` | Configurable RBAC roles (`code` uppercase check constraint + unique, `name`, `description`, `is_system`, `is_active`). |
| `permissions` | Data-driven `module.resource.action` permission keys (`permissions_module_resource_action_uq`, `permissions_key_uq`, `permissions_key_format_chk`). |
| `user_roles` | Many-to-many user-to-role join (`user_roles_pk` composite PK, `assigned_by` audit column). |
| `role_permissions` | Many-to-many role-to-permission join (`role_permissions_pk` composite PK). Effective user permissions are the deduplicated union of active permissions on active roles. |
| `sessions` | Browser/device session state (`status`, `ip_address`, `user_agent`, `created_at`, `last_used_at`, fixed `expires_at`, `revoked_at`, `revocation_reason`). |
| `refresh_tokens` | SHA-256 `token_hash` (unique), `family_id`, `consumed_at`, `revoked_at`, `replaced_by_token_id`. Enforces max 1 unconsumed+unrevoked token per family via partial unique index `refresh_tokens_active_family_uq`. |
| `security_events` | Immutable sanitized security audit log (`user_id`/`session_id` preserved with `ON DELETE SET NULL`, `event_type`, `ip_address`, `user_agent`, sanitized JSONB `metadata`). |

### 3.3 Seeded Initial Roles (`rbac.catalog.ts` — 9 Roles, 74 Permissions, 181 Mappings)

- `SUPER_ADMIN` (`isSystem: true`, all `74` permissions)
- `PRODUCTION_MANAGER` (`23` permissions)
- `QUALITY_HEAD` (`13` permissions)
- `SALES_DIRECTOR` (`20` permissions)
- `FINANCE_MANAGER` (`14` permissions)
- `PURCHASE_MANAGER` (`16` permissions)
- `STORE_MANAGER` (`11` permissions)
- `OPERATOR` (`8` permissions)
- `EMPLOYEE` (`2` permissions)

---

## 4. Frontend Design System, Navigation & Plant Context

- **Visual Tokens ([tokens.css](../frontend/src/styles/tokens.css)):** Charcoal (`#1E1F22` / `#2A2C30`), Warm Canvas (`#FAF9F5`), Rollamo Gold accent (`#F5B800` / `#E0A800`), Surface (`#FFFFFF` / `#F5F4F0`), Border (`#E5E2DA`).
- **Configured Plant Locations ([app.config.ts](../frontend/src/app/config/app.config.ts)):** `SAVLI-P1`, `SAVLI-P2`, `GIDC-TR`, `YPSILANTI-US` (display/UI context in Zustand `ui.store.ts` only — plant-wise authorization is intentionally excluded).
- **Registered Routes ([routes.ts](../frontend/src/app/router/routes.ts)):**
  - `/login` (`PublicOnlyRoute` -> `AuthLayout` -> `LoginPage`)
  - `/` (`ProtectedRoute` -> `MainLayout` -> `DashboardPage`)
  - `/settings/sessions` (`ProtectedRoute` -> `MainLayout` -> `SessionsPage`)
- **State Separation Boundaries:**
  - **In-memory closures (`tokenStorage`):** `accessToken` + `csrfToken`.
  - **Zustand (`auth.store.ts` & `ui.store.ts`):** auth initialization lifecycle + current user summary; client UI preferences (sidebar state, active plant selector, display currency).
  - **TanStack Query (`queryClient.ts`):** server API responses with bandwidth-tuned `CACHE_POLICIES` (`REALTIME` 10s, `STANDARD` 60s, `STATIC` 5m), cleared automatically on logout/session invalidation.

---

## 5. Deployment Topologies & Operational Workflow

1. **Supported Production Topology (Recommended):** Single origin via reverse proxy (e.g. Nginx/Caddy serving the Vite static bundle at `https://erp.rollamo.com` and proxying `/api/v1` and `/socket.io` to Express) with `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`, `TRUST_PROXY=1`, `DB_SSL_MODE` configured for local VPS PostgreSQL, and explicit `CORS_ORIGINS`.
2. **Supported Local Development Topology:** Frontend (`http://localhost:5173`) + Backend (`http://localhost:5000/api/v1`) sharing host cookies on `localhost` per RFC 6265 with Supabase PostgreSQL (`verify-full` + CA cert).
3. **Unsupported Reload Topologies:** Host-only separate subdomains (`app.rollamo.com` + `api.rollamo.com` without backend `COOKIE_DOMAIN`) and unrelated cross-origin domains fail closed cleanly after reload (`CSRF_TOPOLOGY_UNSUPPORTED`) rather than weakening CSRF verification.

---

## 6. Automated Verification Inventory

- **Backend (`npm test`):** `85/85` tests passing across `9` test files (`env`, `database`, `schemaAndRbac`, `authFoundation`, `authRepositories`, `authWorkflows`, `securityMiddleware`, `securityClosure`, `socketRevocationHardening`), plus `npm run typecheck`, `npm run build`, and `npm run db:status`.
- **Frontend (`npm test`):** `29/29` tests passing across `6` test files (`apiClient`, `queryAndState`, `authLifecycle`, `authAxiosInterceptors`, `authRoutingUi`, `crossTabAuth`), plus `npm run typecheck`, `npm run lint`, and `npm run build`.

---

## Related Documentation

- [API Documentation](API_DOCUMENTATION.md)
- [Architecture & Database Operations](ARCHITECTURE.md)
- [Initial Super Admin CLI Bootstrap](AUTH_BOOTSTRAP.md)
