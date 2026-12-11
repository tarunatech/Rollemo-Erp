# Rollamo Engineering ERP

Internal Manufacturing ERP for **Rollamo Die & Tool Pvt. Ltd.** (`ROLLAMO ENGINEERING`), organized as two independent TypeScript projects (`backend/` and `frontend/`) sharing one canonical PostgreSQL database schema and Drizzle migration history.

---

## Project Status (Phase 1 ERP Administration & Foundation Completed)

| Phase | Scope | Current State |
|---|---|---|
| **Foundation & Database Infra** | Express 5 API + health checks, Zod env validation, Pino log redaction, PG pool/TLS (`DATABASE_URL` vs `MIGRATION_DATABASE_URL`), React 19 + Vite + Axios + TanStack Query + Zustand shell | Completed |
| **Database Schema & RBAC** | 14 PostgreSQL tables, 7 enums, migrations `0000_slim_fallen_one.sql` & `0001_phase1_erp_admin.sql`, idempotent RBAC seed (`9` roles, `90` permissions), zero default users | Completed |
| **Auth, RBAC & Socket Security** | Argon2id password service, HS256 JWT service, SHA-256 rotated refresh tokens + reuse detection, fixed-lifetime sessions, CSRF (Origin + HMAC-SHA256 double-submit), rate limiting, `requireAuth` + `requirePermission` guards, CLI `SUPER_ADMIN` bootstrap, Socket.IO handshake + per-event revocation | Completed |
| **Frontend Auth & Cross-Tab Hardening** | Memory-only access/CSRF token storage, Zustand auth lifecycle state, `/login` & `/settings/sessions` UI, `ProtectedRoute` + `PublicOnlyRoute` + RBAC UI helpers, Axios single-flight refresh, cross-tab Web Locks + BroadcastChannel coordinator | Completed |
| **Phase 1 — ERP Administration & Foundation** | Single-organization profile, System Settings (`ORGANIZATION`/`OPERATIONAL`/`SECURITY`/`FINANCIAL`), User Admin (CRUD, role assignment, session revocation, password reset), Employee Profiles (with optional 1:1 user link), RBAC Admin, transaction-safe Document Numbering (`SELECT ... FOR UPDATE`), immutable Audit Logs, persisted Notifications + Socket.IO + Topbar badge, and all 10 Admin UI pages | Completed (`93/93` backend tests, `33/33` frontend tests passing) |
| **Business ERP Modules** | CRM, Enquiries, Quotations, Engineering/DFM, Costing, Sales Orders, Production, MRP, Purchase, Inventory, Quality, Dispatch, Finance/GST, Machines, Documents, Reports | Planned (RBAC permissions & document sequences ready) |

---

## Repository Structure

```text
Rollamo-ERP/
├── backend/                          # Express 5 + TypeScript + Drizzle ORM + Socket.IO API
│   ├── drizzle.config.ts             # Drizzle Kit config (uses MIGRATION_DATABASE_URL only)
│   ├── .env.example
│   └── src/
│       ├── app.ts                    # Express middleware chain & /api/v1 router
│       ├── server.ts                 # HTTP + Socket.IO server startup & graceful pool shutdown
│       ├── config/                   # Zod env validation (env.ts), appConfig, authConfig
│       ├── database/
│       │   ├── connection.ts         # Runtime PG pool & safe health probe
│       │   ├── pool.ts               # TLS config (verify-full/CA) & credential sanitization
│       │   ├── migrator.ts           # Programmatic production migration runner
│       │   ├── transaction.ts        # Transaction helper (withTransaction)
│       │   ├── rbac.utils.ts         # Email normalization, permission union/dedup, log sanitization
│       │   ├── schema/               # 9 canonical Drizzle schema tables, 3 enums, relations
│       │   ├── migrations/           # 0000_slim_fallen_one.sql + Drizzle snapshot/journal
│       │   └── seeds/                # rbac.catalog.ts, rbac.seed.ts, bootstrapAdmin.ts
│       ├── middleware/               # auth, rbac, csrf, rateLimit, validate, error, compression, logging
│       ├── modules/
│       │   ├── health/               # GET /health, GET /health/live
│       │   └── auth/                 # Login, refresh rotation, logout, logout-all, /me, /sessions
│       ├── sockets/                  # Socket.IO handshake auth, room joins, per-event guard, disconnect hooks
│       ├── tests/                    # Node native test runner + tsx (9 test files, 85 tests)
│       ├── types/                    # ApiSuccessResponse, ApiErrorResponse, AuthenticatedUser
│       └── utils/                    # ApiError, asyncHandler, Pino logger with secret redaction
├── frontend/                         # React 19 + TypeScript + Vite 8 + Tailwind v4 SPA
│   ├── .env.example
│   ├── vitest.config.ts
│   └── src/
│       ├── app/                      # App.tsx (AuthBootstrap), AppProviders, QueryProvider, router, navigation
│       ├── components/               # Reusable UI primitives, common & feedback components
│       ├── constants/                # CACHE_POLICIES & QUERY_KEYS factory
│       ├── layouts/                  # MainLayout, AuthLayout, Sidebar (RBAC filtered), Topbar (notifications, currency, sign out)
│       ├── modules/
│       │   ├── admin/                # 10 Admin pages (Org, Users, User Detail, Roles, Permissions, Employees, Settings, Sequences, Audit, Notifications)
│       │   ├── auth/                 # LoginPage, SessionsPage, authService, crossTabAuthCoordinator, hooks, RBAC/CSRF helpers
│       │   └── dashboard/            # DashboardPage & SystemStatusCard
│       ├── services/
│       │   ├── api/                  # apiClient, endpoints, normalized errors, auth/CSRF & refresh interceptors
│       │   └── storage/              # tokenStorage (memory-only access + CSRF tokens, no localStorage/sessionStorage)
│       ├── store/                    # auth.store.ts (auth lifecycle/user) & ui.store.ts (currency/sidebar)
│       ├── tests/                    # Vitest + jsdom suites (7 test files, 33 tests)
│       └── types/                    # Shared frontend API, Auth & Session types
├── docs/
│   ├── PROJECT_DOCUMENTATION.md      # Complete system documentation (architecture, schema, RBAC, UI, tests)
│   ├── API_DOCUMENTATION.md          # Complete HTTP & Socket.IO API specification
│   ├── ARCHITECTURE.md               # Database, Supabase vs VPS PostgreSQL, TLS & Drizzle guide
│   └── AUTH_BOOTSTRAP.md             # CLI-only initial SUPER_ADMIN bootstrap specification
└── README.md
```

---

## Database & RBAC Summary

- **Schema ([backend/src/database/schema/](backend/src/database/schema/)):**
  - **Tables (`14`):** `users`, `employee_profiles`, `roles`, `permissions`, `user_roles`, `role_permissions`, `sessions`, `refresh_tokens`, `security_events`, `organizations`, `organization_settings`, `document_sequences`, `audit_logs`, `notifications`
  - **Enums (`7`):** `user_status`, `session_status`, `security_event_type`, `employment_status`, `setting_category`, `document_reset_cycle`, `notification_category`
  - **Key Constraints:** Case-insensitive email & employee code uniqueness, single active token per family (`refresh_tokens_active_family_uq`), `refresh_tokens.token_hash` uniqueness, `CASCADE`/`RESTRICT`/`SET NULL` audit preservation rules.
- **Seeded RBAC Catalog ([rbac.catalog.ts](backend/src/database/seeds/rbac.catalog.ts)):**
  - `9` roles: `SUPER_ADMIN` (`isSystem: true`), `PRODUCTION_MANAGER`, `QUALITY_HEAD`, `SALES_DIRECTOR`, `FINANCE_MANAGER`, `PURCHASE_MANAGER`, `STORE_MANAGER`, `OPERATOR`, `EMPLOYEE`
  - `90` `module.resource.action` permissions (`0` users created automatically).

---

## Authentication & Security Summary

- **Backend:** Argon2id password verification, HS256 JWT access tokens (`900s` default) + authoritative PostgreSQL session/user verification (`requireAuth`, `requirePermission`), SHA-256 rotated opaque refresh tokens (`7` days fixed session lifetime) with replay/family revocation, session-bound HMAC-SHA256 CSRF protection, IP + normalized-email rate limiting (`express-rate-limit`), and Socket.IO handshake + per-event DB revalidation.
- **Frontend:** In-memory access & CSRF tokens only (`tokenStorage`), silent reload initialization (`/auth/refresh` -> `/auth/me`), Axios same-tab single-flight refresh, cross-tab Web Locks + secret-free BroadcastChannel coordination, and strict CSRF deployment topology checks (`same-origin` reverse proxy and `same-host-dev-port` supported; host-only cross-subdomain and cross-origin reloads fail safely closed).

---

## Prerequisites & Quick Start

- **Node.js:** `v22+` (verified on `v24.0.2`)
- **PostgreSQL:** Supabase PostgreSQL (Transaction Pooler `6543` for `DATABASE_URL`, Session/Direct `5432` for `MIGRATION_DATABASE_URL` with `DB_SSL_MODE=verify-full` + CA cert) for development; local PostgreSQL on VPS for production.

### 1. Backend Setup

```powershell
cd backend
npm install
cp .env.example .env
```

Configure `backend/.env` with `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `DB_SSL_MODE`, `JWT_ACCESS_SECRET` (`>=32` chars), and `COOKIE_SECRET` (`>=32` chars). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Apply schema migration, seed RBAC, and create the initial `SUPER_ADMIN` user (interactive terminal required):

```powershell
npm run db:migrate
npm run db:seed
npm run db:bootstrap-admin
```

Start backend (`http://localhost:5000`):

```powershell
npm run typecheck
npm run build
npm test
npm run dev
```

### 2. Frontend Setup

```powershell
cd frontend
npm install
cp .env.example .env
npm run typecheck
npm run lint
npm test
npm run build
npm run dev
```

Frontend routes currently available:
- `/login` — Sign in (`LoginPage`)
- `/` — Operations Dashboard & System Health (`DashboardPage`, protected)
- `/settings/sessions` — Active Sessions inspection & revocation (`SessionsPage`, protected)

---

## Verification Scripts Reference

| Package | Script | Purpose |
|---|---|---|
| `backend` | `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `backend` | `npm run build` | Compile to `backend/dist` |
| `backend` | `npm test` | Run all 9 backend suites (`85` tests) |
| `backend` | `npm run db:status` | Verify Drizzle schema/migration alignment (`drizzle-kit check`) |
| `backend` | `npm run db:migrate` / `db:seed` / `db:bootstrap-admin` | Migrate DB, seed roles/permissions, bootstrap initial Super Admin |
| `frontend` | `npm run typecheck` | TypeScript check (`tsc -b`) |
| `frontend` | `npm run lint` | ESLint across all TS/TSX files |
| `frontend` | `npm test` | Run all 6 Vitest suites (`29` tests) |
| `frontend` | `npm run build` | Typecheck + Vite production bundle |

---

## Further Reading

- [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md) — Complete project documentation (tech stack, DB schema & RBAC catalog, UI design system, deployment topologies, and verification inventory through Phase 3D.1).
- [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) — Endpoint specifications, JSON envelopes, cookies, CSRF headers, error codes, and Socket.IO auth contract.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — PostgreSQL connection topology, Drizzle migration workflow, and production VPS deployment checklist.
- [docs/AUTH_BOOTSTRAP.md](docs/AUTH_BOOTSTRAP.md) — Security guarantees and operator instructions for `npm run db:bootstrap-admin`.
