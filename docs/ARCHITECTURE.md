# Rollamo Engineering ERP — Phase 1 Architecture & Infrastructure Guide

## 1. Project Architecture

Rollamo Engineering ERP uses two independent TypeScript applications:

- **`backend/`**: Express 5 REST API (`/api/v1`), Socket.IO server, Zod-validated configuration, Pino structured logging with secret redaction, and Drizzle ORM + `pg` PostgreSQL layer.
- **`frontend/`**: React 19 + Vite 8 + Tailwind CSS v4 SPA using Axios, TanStack React Query for server state, and Zustand for client-only UI state.

Backend and frontend share **no** runtime imports and **no** database credentials; only HTTP JSON contracts (`ApiSuccessResponse<T>`, `ApiErrorResponse`, `PaginationMeta`) cross the boundary.

---

## 2. Backend Environment Setup

Environment validation is implemented with Zod in `backend/src/config/env.ts` (`parseEnv` for runtime, `parseMigrationEnv` for migrations).

### Key Variables (`backend/.env.example`)

| Variable | Required In | Description |
|---|---|---|
| `NODE_ENV` | All | `development`, `production`, or `test` |
| `PORT` | All (default `5000`) | HTTP listen port (`1–65535`) |
| `API_PREFIX` | All (default `/api/v1`) | Versioned API path prefix |
| `DATABASE_URL` | Runtime | PostgreSQL runtime connection URI |
| `MIGRATION_DATABASE_URL` | Migrations | Dedicated PostgreSQL migration URI (never falls back to `DATABASE_URL`) |
| `DB_SSL_MODE` | Optional (auto by host) | `disable` (loopback only in prod) or `verify-full` (TLS with certificate verification) |
| `DB_SSL_CA_PATH` | Optional | Path to custom CA certificate (`.crt`/`.pem`) when `DB_SSL_MODE=verify-full` |
| `DB_POOL_MAX` | Optional (default `10`) | Max PG pool clients (`1–100`) |
| `CORS_ORIGINS` | **Required in Prod** | Comma-separated exact HTTP/HTTPS origins (wildcards `*` rejected) |
| `TRUST_PROXY` | All (default `false`) | `false`, hop count (`1`–`10`), `loopback`, `linklocal`, `uniquelocal`, or proxy IP list (`true` rejected) |
| `COOKIE_SECRET` | **Required in Prod** | Min 32 chars in production; placeholder strings rejected; no hardcoded fallback |
| `COOKIE_SECURE` | Prod defaults `true` | Must be `true` in production and whenever `COOKIE_SAME_SITE=none` |

### Logging & Public Health Safety

- `backend/src/utils/logger.ts` redacts `authorization`, `cookie`, `set-cookie`, passwords, tokens, secrets, and connection strings.
- `backend/src/database/pool.ts` (`sanitizeDatabaseError`) strips credentials from `postgres://` / `postgresql://` URIs before logging.
- `GET /api/v1/health` returns only `status`, `service`, `timestamp`, `uptimeSeconds`, and `database: { status, latencyMs }` — never raw exceptions, credentials, or `NODE_ENV`.

---

## 3. Database Architecture: Supabase (Dev) vs. Local PostgreSQL (Prod)

### Runtime vs. Migration Connection URLs

| Concern | Environment Variable | Purpose |
|---|---|---|
| Application runtime | `DATABASE_URL` | Used by `backend/src/database/connection.ts` for normal application queries |
| Schema migrations | `MIGRATION_DATABASE_URL` | Used exclusively by `backend/drizzle.config.ts` and `backend/src/database/migrator.ts` |

`MIGRATION_DATABASE_URL` **never** falls back to `DATABASE_URL`. This enforces least-privilege separation (app runtime roles do not need DDL rights) and prevents accidentally running migrations through an incompatible transaction pooler.

### Supabase Connection Types (Development)

Supabase provides three PostgreSQL endpoints:
1. **Transaction Pooler (Supavisor, port `6543`)**: Multiplexes clients per transaction. Suitable for **runtime (`DATABASE_URL`)** queries, **NOT suitable for Drizzle migrations** (DDL statements, session locks, and migration table locking can fail or behave unpredictably under transaction pooling).
2. **Session Pooler (Supavisor, port `5432`)**: Maintains a backend session for the duration of a client connection. Suitable for IPv4 clients running **migrations (`MIGRATION_DATABASE_URL`)** when direct IPv6 access is unavailable.
3. **Direct Connection (`db.<project-ref>.supabase.co:5432`)**: Direct PostgreSQL session. Suitable for **migrations (`MIGRATION_DATABASE_URL`)** when the host supports IPv6 (or Supabase IPv4 add-on is enabled).

For Supabase development:
- Set `DB_SSL_MODE=verify-full` (also auto-selected for non-loopback hosts).
- Certificate verification (`rejectUnauthorized: true`) is **never** disabled. If your environment requires Supabase's root/intermediate CA file, provide `DB_SSL_CA_PATH=/path/to/ca.crt`.

### Local PostgreSQL on VPS (Production)

- Run PostgreSQL locally on the VPS (e.g., `127.0.0.1:5432`).
- Use a dedicated non-superuser runtime role in `DATABASE_URL` (`SELECT/INSERT/UPDATE/DELETE`) and a separate migration role in `MIGRATION_DATABASE_URL` for controlled deployments.
- Set `DB_SSL_MODE=disable` for local loopback/Unix-socket connections (or `DB_SSL_MODE=verify-full` with `DB_SSL_CA_PATH` if local TLS is configured).

---

## 4. Drizzle Migration Workflow & Production Safeguards

- **Canonical Schema:** `backend/src/database/schema/index.ts`
- **Canonical Migration Folder:** `backend/src/database/migrations/`
- Both Supabase development and VPS production execute the exact same SQL files generated into `backend/src/database/migrations/`. Never maintain separate schema files or migration histories per environment.

### Commands (`backend/`)

- `npm run db:generate` — Generate SQL migrations from `src/database/schema/index.ts`
- `npm run db:status` — Validate local migration snapshot consistency (`drizzle-kit check`)
- `npm run db:migrate` — Apply pending migrations using `drizzle-kit migrate` (dev/CI with devDependencies)
- `npm run db:migrate:prod` — Run compiled programmatic migrator (`node dist/database/migrator.js`) on VPS where `drizzle-kit` (`devDependencies`) is not installed
- `npm run db:studio` — Open Drizzle Studio (requires `MIGRATION_DATABASE_URL`)

### Production Migration Safeguards

1. **Never** run `drizzle-kit push` in production.
2. **Never** auto-run migrations inside `server.ts` on HTTP server boot.
3. Always take a PostgreSQL backup (`pg_dump`) before running `npm run db:migrate:prod` during a maintenance/deploy step.
4. Review every generated `.sql` file in `src/database/migrations/` before committing.

---

## 5. Frontend API & State-Management Conventions

### API Calling (`frontend/src/services/api/`)

- Configure backend base URL via `VITE_API_BASE_URL` in `frontend/.env`.
- Use `apiGet`, `apiGetPaginated`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete` from `src/services/api/apiClient.ts`.
- All HTTP errors are normalized into `NormalizedApiError` (`statusCode`, `code`, `message`, `details`).
- Keep API functions in `src/modules/<module>/services/<module>.service.ts` and TanStack Query hooks in `src/modules/<module>/hooks/`. Never call `apiClient` directly inside UI components.
- Note: Authentication token injection and refresh-retry interceptors are intentionally deferred to the Authentication phase (and tokens must remain in-memory, never `localStorage`).

### State Management Boundaries

| State Category | Tool | Examples |
|---|---|---|
| **Server state** | TanStack React Query (`QueryClient` + `createModuleQueryKeys`) | API records, lists, detail views, mutations, cache invalidation |
| **Shared client UI state** | Zustand (`src/store/ui.store.ts`) | Sidebar collapsed/mobile state, display currency |
| **Local component state** | React `useState` / `useReducer` | Modal/drawer open flags, local form inputs, transient UI toggles |
| **Shareable view state** | React Router `useSearchParams` | Table pagination, search queries, list filters, active tab |

**Rules:**
- Never store backend API responses in Zustand.
- Rollamo operates on a single-organization, single-location model; no plant-level scoping or plant selector is used.

---

## 6. Testing Commands

### Backend (Node native test runner + `tsx`, mocked DB/env)
```bash
cd backend
npm test
```

### Frontend (Vitest + `jsdom`, mocked Axios adapter)
```bash
cd frontend
npm test
```

All Phase 1 tests mock database pools and HTTP transport—they never connect to Supabase, staging, or production databases.

---

## 7. Phase 1 ERP Administration & Foundation Modules

- **Organization Profile (`/api/v1/admin/organization`)**: Single-organization profile (`organizations` table) for Rollamo Die & Tool Pvt. Ltd.
- **System Settings (`/api/v1/admin/settings`)**: Database-backed settings (`organization_settings`) across `ORGANIZATION`, `OPERATIONAL`, `SECURITY`, and `FINANCIAL` categories.
- **User, Employee & RBAC Administration (`/api/v1/admin/users`, `/api/v1/admin/employees`, `/api/v1/admin/roles`, `/api/v1/admin/permissions`)**: Preserves `users` and `auth` module; extends `employee_profiles` with `department`, `email`, and `employment_status` while keeping auth identity separate from workforce records.
- **Document Numbering Service (`/api/v1/admin/document-sequences`)**: Transaction-safe (`SELECT ... FOR UPDATE`) sequence allocation (`document_sequences`) supporting `CALENDAR_YEAR`, `FINANCIAL_YEAR`, and `NONE` reset cycles.
- **Business Audit Logs (`/api/v1/admin/audit-logs`)**: Immutable `audit_logs` table with automatic secret redaction and filtering.
- **Notification Centre (`/api/v1/notifications`)**: Persisted `notifications` table integrated with Socket.IO `user:<id>` rooms and Topbar unread badge.
