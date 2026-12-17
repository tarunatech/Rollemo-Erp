# Rollamo Engineering ERP

Internal Manufacturing ERP for **Rollamo Die & Tool Pvt. Ltd.** (`ROLLAMO ENGINEERING`), organized as two independent TypeScript projects (`backend/` and `frontend/`) sharing one canonical PostgreSQL database schema and Drizzle migration history.

---

## Project Status

| Module / Area | Scope | Current State |
|---|---|---|
| **Foundation, Auth & RBAC** | Express 5 API + health checks, Zod env validation, Pino log redaction, PG pool/TLS (`DATABASE_URL` vs `MIGRATION_DATABASE_URL`), Argon2id + HS256 JWT + rotating SHA-256 refresh tokens, CSRF, Socket.IO, React 19 + Vite 8 + Axios + TanStack Query + Zustand + cross-tab auth | Completed |
| **Phase 1 — ERP Administration** | Organization profile, System Settings, User & Employee Admin, RBAC Admin, transaction-safe Document Numbering (`SELECT ... FOR UPDATE`), Audit Logs, persisted Notifications + Socket.IO, and Admin UI pages | Completed |
| **Vendor Management** | Vendor Master CRUD, categories, contacts, addresses, bank accounts, documents, and status management | Completed |
| **Commercial & Engineering Pipeline** | Customers, Enquiries, Documents, RFQs, Engineering & DFM, Costing, Quotations (revisions, charges, immutability), and Sales Orders (schedules, amendments) | Completed |
| **Item Master Management** | Raw Material Master, Raw Material Sizes (single & bulk), Raw Material Supplier Associations (`VERIFIED` Vendor link & `NEEDS_REVIEW`), Parts Master, and `.xlsx` Excel Import (preview, per-record decisions, atomic commit & reconciliation) | Completed |
| **Downstream Manufacturing Modules** | Production, MRP, Purchase Orders, Inventory & Stores, Material Requests, Subcontracting, Quality Management, Dispatch, Finance & GST, Machines, Reports | Planned |

---

## Repository Structure

```text
Rollamo-Eng/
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
│       │   ├── schema/               # 19 Drizzle schema files + enums, index, relations
│       │   ├── migrations/           # 0000_slim_fallen_one.sql .. 0012_phase2p_sales_orders.sql
│       │   └── seeds/                # rbac.catalog.ts, rbac.seed.ts, bootstrapAdmin.ts
│       ├── middleware/               # auth, rbac, csrf, rateLimit, validate, error, compression, logging
│       ├── modules/                  # 17 backend modules:
│       │   ├── admin/                # Users, employees, roles, permissions, settings, audit logs
│       │   ├── audit/                # Transactional auditLogService
│       │   ├── auth/                 # Login, refresh rotation, logout, logout-all, /me, /sessions
│       │   ├── costing/              # Costing queue & costing sheets
│       │   ├── customers/            # Customer Master & contacts/documents
│       │   ├── document-sequences/   # Concurrent-safe document sequence allocation
│       │   ├── documents/            # Shared document lifecycle & validation
│       │   ├── engineering/          # Engineering queue, drawing revisions & DFM
│       │   ├── enquiries/            # Customer enquiries & RFQ conversion
│       │   ├── health/               # GET /health, GET /health/live
│       │   ├── item-master/          # Raw materials, sizes, suppliers, parts & Excel import
│       │   ├── notifications/        # Persisted notifications & Socket.IO dispatch
│       │   ├── organization/         # Single-organization profile
│       │   ├── quotations/           # Quotations, revisions & item charges
│       │   ├── rfqs/                 # RFQs & line items
│       │   ├── sales-orders/         # Sales orders, schedules & amendments
│       │   └── vendors/              # Vendor Master & sub-resources
│       ├── sockets/                  # Socket.IO handshake auth, room joins, per-event guard, disconnect hooks
│       ├── tests/                    # Node native test runner + tsx suites
│       ├── types/                    # ApiSuccessResponse, ApiErrorResponse, AuthenticatedUser
│       └── utils/                    # ApiError, asyncHandler, Pino logger with secret redaction
├── frontend/                         # React 19 + TypeScript + Vite 8 + Tailwind v4 SPA
│   ├── .env.example
│   ├── vitest.config.ts
│   └── src/
│       ├── app/                      # App.tsx (AuthBootstrap), AppProviders, QueryProvider, router, navigation
│       ├── components/               # Reusable UI primitives, common & feedback components
│       ├── constants/                # CACHE_POLICIES & QUERY_KEYS factory
│       ├── layouts/                  # MainLayout, AuthLayout, Sidebar (RBAC filtered), Topbar
│       ├── modules/                  # 12 frontend modules:
│       │   ├── admin/                # Organization, Users, Roles, Permissions, Employees, Settings, Sequences, Audit, Notifications
│       │   ├── auth/                 # LoginPage, SessionsPage, authService, crossTabAuthCoordinator
│       │   ├── costing/              # CostingQueuePage, CostingWorkspacePage, CostingSheetDetailPage
│       │   ├── customers/            # Customers list, create, detail, edit
│       │   ├── dashboard/            # DashboardPage & SystemStatusCard
│       │   ├── engineering/          # EngineeringQueuePage, EngineeringItemDetailPage
│       │   ├── enquiries/            # Enquiries list, create, detail, edit
│       │   ├── item-master/          # Raw Materials (Overview/Sizes/Suppliers), Parts & Excel Import
│       │   ├── quotations/           # Quotations list, create, detail
│       │   ├── rfqs/                 # RFQs list, create, detail, edit
│       │   ├── sales-orders/         # Sales Orders list, create, detail
│       │   └── vendors/              # Vendors list, create, detail, edit
│       ├── services/
│       │   ├── api/                  # apiClient, endpoints, normalized errors, auth/CSRF & refresh interceptors
│       │   └── storage/              # tokenStorage (memory-only access + CSRF tokens)
│       ├── store/                    # auth.store.ts & ui.store.ts
│       ├── tests/                    # Vitest + jsdom suites (13 test files, 59 tests)
│       └── types/                    # Shared frontend API, Auth & Session types
├── docs/
│   ├── PROJECT_DOCUMENTATION.md      # Complete system documentation (architecture, modules, schema, routes)
│   ├── API_DOCUMENTATION.md          # HTTP & Socket.IO API specification
│   ├── ARCHITECTURE.md               # Database, Supabase vs VPS PostgreSQL, TLS & Drizzle guide
│   ├── AUTH_BOOTSTRAP.md             # CLI-only initial SUPER_ADMIN bootstrap specification
│   ├── VENDOR_MANAGEMENT.md          # Vendor Management module guide
│   └── VENDOR_MODULE_IMPLEMENTATION_AUDIT.md
└── README.md
```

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

Apply schema migrations, seed RBAC, and create the initial `SUPER_ADMIN` user (interactive terminal required):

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

---

## Verification Scripts Reference

| Package | Script | Purpose |
|---|---|---|
| `backend` | `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `backend` | `npm run build` | Compile to `backend/dist` |
| `backend` | `npm test` | Run backend `node:test` + `tsx` suites |
| `backend` | `npm run db:status` | Verify Drizzle schema/migration alignment (`drizzle-kit check`) |
| `backend` | `npm run db:migrate` / `db:seed` / `db:bootstrap-admin` | Migrate DB, seed roles/permissions, bootstrap initial Super Admin |
| `frontend` | `npm run typecheck` | TypeScript check (`tsc -b`) |
| `frontend` | `npm run lint` | ESLint across all TS/TSX files |
| `frontend` | `npm test` | Run Vitest + jsdom suites (`13` files, `59` tests) |
| `frontend` | `npm run build` | Typecheck + Vite production bundle |

---

## Further Reading

- [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md) — Complete project documentation (modules, schema, migrations, routes, and verification inventory).
- [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) — Endpoint specifications, JSON envelopes, cookies, CSRF headers, error codes, and Socket.IO auth contract.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — PostgreSQL connection topology, Drizzle migration workflow, and production VPS deployment checklist.
- [docs/AUTH_BOOTSTRAP.md](docs/AUTH_BOOTSTRAP.md) — Security guarantees and operator instructions for `npm run db:bootstrap-admin`.
- [docs/VENDOR_MANAGEMENT.md](docs/VENDOR_MANAGEMENT.md) — Vendor Management module documentation.
