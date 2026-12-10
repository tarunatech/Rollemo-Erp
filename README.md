# Rollamo Engineering ERP

Internal Manufacturing ERP for **Rollamo Die & Tool Pvt. Ltd.** (`ROLLAMO ENGINEERING`), organized as two independent TypeScript projects (`backend/` and `frontend/`) sharing one canonical PostgreSQL database schema and Drizzle migration history.

---

## Project Status (Implemented Through Phase 3D.1)

| Phase | Scope | Current State |
|---|---|---|
| **Phase 1 — Foundation & Database Infra** | Express 5 API + health checks, Zod env validation, Pino log redaction, PG pool/TLS (`DATABASE_URL` vs `MIGRATION_DATABASE_URL`), React 19 + Vite + Axios + TanStack Query + Zustand shell | Completed |
| **Phase 2B — Database Schema & Initial RBAC** | 9 PostgreSQL tables, 3 enums, indexes/constraints, initial migration `0000_slim_fallen_one.sql`, idempotent RBAC seed (`9` roles, `74` permissions, `181` role-permission mappings), zero default users | Applied to Supabase dev DB |
| **Phase 3A–3C.2 — Backend Auth, RBAC & Socket Security** | Argon2id password service, HS256 JWT service, SHA-256 rotated refresh tokens + reuse detection, fixed-lifetime sessions, CSRF (Origin + HMAC-SHA256 double-submit), IP + normalized-email rate limiting, `requireAuth` + `requirePermission` guards, CLI `SUPER_ADMIN` bootstrap, Socket.IO handshake + per-event active-connection revocation hardening | Completed (`85/85` backend tests passing) |
| **Phase 3D–3D.1 — Frontend Auth Integration & Hardening** | Memory-only access/CSRF token storage, Zustand auth lifecycle state, `/login` & `/settings/sessions` UI, `ProtectedRoute` + `PublicOnlyRoute` + RBAC UI helpers, Axios single-flight refresh, cross-tab Web Locks + BroadcastChannel coordinator (`LOGOUT` / `REFRESH_COMPLETED` / fail-closed fallbacks), CSRF deployment topology validation | Completed (`29/29` frontend tests passing) |
| **Phase 4+ — User Admin & ERP Business Modules** | User/Role Management CRUD + CRM, Enquiries, Quotations, Engineering/DFM, Costing, Sales Orders, Production, MRP, Purchase, Inventory, Quality, Dispatch, Finance/GST, Employees, Machines, Documents, Reports | Planned (RBAC permissions seeded; module routes & UI pending) |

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
│       ├── layouts/                  # MainLayout, AuthLayout, Sidebar (RBAC filtered), Topbar (user & logout)
│       ├── modules/
│       │   ├── auth/                 # LoginPage, SessionsPage, authService, crossTabAuthCoordinator, hooks, RBAC/CSRF helpers
│       │   └── dashboard/            # DashboardPage & SystemStatusCard
│       ├── services/
│       │   ├── api/                  # apiClient, endpoints, normalized errors, auth/CSRF & refresh interceptors
│       │   └── storage/              # tokenStorage (memory-only access + CSRF tokens, no localStorage/sessionStorage)
│       ├── store/                    # auth.store.ts (auth lifecycle/user) & ui.store.ts (plant/currency/sidebar)
│       ├── tests/                    # Vitest + jsdom suites (6 test files, 29 tests)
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
  - **Tables (`9`):** `users`, `employee_profiles`, `roles`, `permissions`, `user_roles`, `role_permissions`, `sessions`, `refresh_tokens`, `security_events`
  - **Enums (`3`):** `user_status` (`ACTIVE`, `DISABLED`, `LOCKED`), `session_status` (`ACTIVE`, `REVOKED`, `EXPIRED`), `security_event_type` (13 audit event types)
  - **Key Constraints:** Case-insensitive email uniqueness (`users_email_lower_uq`), single active token per family (`refresh_tokens_active_family_uq`), `refresh_tokens.token_hash` uniqueness, `CASCADE`/`RESTRICT`/`SET NULL` audit preservation rules.
- **Seeded RBAC Catalog ([rbac.catalog.ts](backend/src/database/seeds/rbac.catalog.ts)):**
  - `9` roles: `SUPER_ADMIN` (`isSystem: true`), `PRODUCTION_MANAGER`, `QUALITY_HEAD`, `SALES_DIRECTOR`, `FINANCE_MANAGER`, `PURCHASE_MANAGER`, `STORE_MANAGER`, `OPERATOR`, `EMPLOYEE`
  - `74` `module.resource.action` permissions and `181` role-permission mappings (`0` users created automatically).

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
