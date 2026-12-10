# Rollamo Engineering ERP — API Documentation

**API Version:** `v1`  
**Default Base URL (Development):** `http://localhost:5000/api/v1`  
**Protocol Format:** JSON (`application/json`) over HTTP/HTTPS + Socket.IO (`websocket`, `polling`)

This document describes all API endpoints, security controls, cookies, headers, error contracts, and Socket.IO authentication contracts currently implemented in Rollamo Engineering ERP (Phases 1 through 3D.1).

---

## 1. Common Conventions

### 1.1 Standard Response Envelopes

All HTTP responses use a consistent JSON envelope (`ApiSuccessResponse<T>` or `ApiErrorResponse`).

**Success Response:**
```json
{
  "success": true,
  "data": {}
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "details": {}
  }
}
```
> `details` is included only when validation or structured details apply (e.g. `400 VALIDATION_ERROR`). Raw database exceptions, stack traces, passwords, tokens, and connection strings are never returned.

### 1.2 Standard Error Codes

| HTTP Status | `error.code` | Cause |
|---|---|---|
| `400` | `BAD_REQUEST` / `VALIDATION_ERROR` | Invalid request body, params, or query schema |
| `401` | `UNAUTHORIZED` | Missing, malformed, or expired JWT; revoked/expired session; disabled/locked user; invalid login credentials; invalid/reused refresh token |
| `403` | `FORBIDDEN` | Untrusted `Origin`/`Referer`, missing/invalid/mismatched `X-CSRF-Token`, or missing RBAC permission |
| `404` | `NOT_FOUND` | Unknown route or non-owned resource (e.g. another user's `sessionId`) |
| `409` | `CONFLICT` | Uniqueness or state conflict |
| `429` | `RATE_LIMITED` | Rate limit threshold exceeded (includes `Retry-After` and `RateLimit` draft-8 headers) |
| `500` | `INTERNAL_SERVER_ERROR` | Sanitized unexpected server error |

### 1.3 Cookies, Credentials & CORS

- **Credentials:** Frontend clients must enable `withCredentials: true` (`credentials: 'include'`).
- **CORS Allowed Origins:** Strictly configured via backend `CORS_ORIGINS` (default `http://localhost:5173`). Wildcards (`*`) are rejected.
- **CORS Headers:** Allowed `Content-Type`, `Authorization`, `X-CSRF-Token`; Exposed `X-CSRF-Token`.
- **Cookies Issued on Login & Refresh:**
  - `rollamo_rt` (`REFRESH_COOKIE_NAME`): `HttpOnly: true`, `Path: /api/v1/auth`, `SameSite: COOKIE_SAME_SITE` (`lax` default), `Secure: COOKIE_SECURE` (`true` in production). Stores opaque 32-byte refresh token; never readable by JavaScript.
  - `rollamo_csrf` (`CSRF_COOKIE_NAME`): `HttpOnly: false`, `Path: /`, `SameSite: COOKIE_SAME_SITE`, `Secure: COOKIE_SECURE`. Stores session-bound HMAC-SHA256 CSRF token (`<nonce>.<hmacHex>`).

### 1.4 CSRF & Origin Protection Rules

Endpoints authenticated via the refresh cookie (`POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `DELETE /auth/sessions/:sessionId`) enforce:
1. Trusted `Origin` (or `Referer` origin fallback) matching `CORS_ORIGINS`.
2. Double-submit cookie (`rollamo_csrf`) matching the `X-CSRF-Token` request header in constant time.
3. Server-side HMAC-SHA256 verification binding the token to the target `sessionId` (`COOKIE_SECRET`).

> **Postman Testing Note:** Because Postman does not send an `Origin` header automatically, include `Origin: http://localhost:5173` (or a configured `CORS_ORIGINS` value) plus `X-CSRF-Token: <latest csrfToken>` when testing `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, or `DELETE /auth/sessions/:sessionId`.

### 1.5 Rate Limits

| Endpoint | Limiter Key | Default Window & Max | Headers |
|---|---|---|---|
| `POST /auth/login` | 1) Trusted client IP (`LOGIN_IP_RATE_LIMIT_MAX`)<br>2) Trusted IP + normalized email (`LOGIN_RATE_LIMIT_MAX`) | `15 min`, `30` per IP / `10` per IP+email | `RateLimit`, `RateLimit-Policy`, `Retry-After` on `429` |
| `POST /auth/refresh` | Trusted client IP (`REFRESH_RATE_LIMIT_MAX`) | `15 min`, `30` per IP | `RateLimit`, `RateLimit-Policy`, `Retry-After` on `429` |

Client IP resolution honors Express `TRUST_PROXY` (`false` by default; `X-Forwarded-For` spoofing is ignored unless trusted proxies are explicitly configured) and normalizes IPv6 addresses using `/56` prefix grouping.

---

## 2. Health & Liveness Endpoints

Mounted at `/api/v1/health`.

### 2.1 `GET /api/v1/health`

Checks Express API readiness and PostgreSQL connectivity using a safe `SELECT 1` probe (`Cache-Control: no-store`).

- **Auth required:** No
- **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "service": "Rollamo Engineering ERP API",
    "timestamp": "2026-12-10T05:15:00.000Z",
    "uptimeSeconds": 42,
    "database": {
      "status": "connected",
      "latencyMs": 12
    }
  }
}
```
When PostgreSQL cannot be reached, returns `200 OK` with `"status": "degraded"` and `"database.status": "disconnected"` without leaking raw exceptions or credentials.

### 2.2 `GET /api/v1/health/live`

Lightweight process liveness probe (`Cache-Control: no-store`).

- **Auth required:** No
- **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "ok"
  }
}
```

---

## 3. Authentication & Session Endpoints

Mounted at `/api/v1/auth`.

> **Account Provisioning Policy:** There is no public `/register` or `/signup` endpoint. Initial administrator setup uses the CLI-only command `npm run db:bootstrap-admin` (see [docs/AUTH_BOOTSTRAP.md](AUTH_BOOTSTRAP.md)). Administrative user-management HTTP endpoints (`/users`, `/roles`) are scheduled for Phase 4+.

---

### 3.1 `POST /api/v1/auth/login`

Authenticates an `ACTIVE` internal user with email and Argon2id password verification, creates a fixed-lifetime session (`REFRESH_TOKEN_TTL_DAYS`, default 7 days), creates an initial refresh-token family, and issues short-lived HS256 JWT + session-bound CSRF token.

- **Middleware:** `loginRateLimiter` -> `requireTrustedOriginForLogin` -> `validateRequest(loginValidation)` -> `controller.login`
- **Auth required:** No
- **Headers:** `Content-Type: application/json`, optional/trusted `Origin`
- **Request Body:**
  ```json
  {
    "email": "admin@rollamo.com",
    "password": "YourStrongPassword123"
  }
  ```
  - `email`: valid email string, trimmed and lowercased, max `255` chars
  - `password`: non-empty string, max `128` chars
- **Success Response (`200 OK`):**
  - Response header `X-CSRF-Token: <csrfToken>`, `Cache-Control: no-store`
  - Sets `rollamo_rt` (`HttpOnly`) and `rollamo_csrf` cookies
  ```json
  {
    "success": true,
    "data": {
      "accessToken": "<hs256-jwt>",
      "expiresInSeconds": 900,
      "csrfToken": "<nonce>.<hmacHex>",
      "user": {
        "id": "uuid",
        "email": "admin@rollamo.com",
        "status": "ACTIVE",
        "employeeProfileId": null,
        "roles": [
          {
            "id": "uuid",
            "code": "SUPER_ADMIN",
            "name": "Super Admin"
          }
        ],
        "permissions": [
          "dashboard.overview.read",
          "settings.users.create"
        ]
      }
    }
  }
  ```
- **Failure Responses:**
  - `400 VALIDATION_ERROR`: Missing/invalid email or password format
  - `401 UNAUTHORIZED`: Generic `"Invalid email or password"` for nonexistent email, wrong password, `DISABLED` account, or `LOCKED` account (uses dummy Argon2 verification to prevent account enumeration)
  - `403 FORBIDDEN`: Untrusted `Origin`
  - `429 RATE_LIMITED`: Login rate limit exceeded

---

### 3.2 `POST /api/v1/auth/refresh`

Rotates the opaque refresh token inside a serializable transaction (`refresh_tokens_active_family_uq`), updates `sessions.lastUsedAt` without extending fixed session expiry, reloads authoritative user status & permissions from PostgreSQL, and issues fresh access + CSRF tokens.

- **Middleware:** `refreshRateLimiter` -> `requireCsrf` -> `controller.refresh`
- **Auth required:** `HttpOnly` cookie `rollamo_rt` + matching `rollamo_csrf` cookie
- **Required Headers:**
  - `Origin: <trusted-origin>` (or valid `Referer`)
  - `X-CSRF-Token: <latest csrfToken>`
- **Request Body:** None
- **Success Response (`200 OK`):**
  - Rotates `rollamo_rt` and `rollamo_csrf` cookies, sets `X-CSRF-Token`, `Cache-Control: no-store`
  ```json
  {
    "success": true,
    "data": {
      "accessToken": "<new-hs256-jwt>",
      "expiresInSeconds": 900,
      "csrfToken": "<new-nonce>.<hmacHex>",
      "user": { "...": "Authoritative AuthenticatedUser object" }
    }
  }
  ```
- **Security & Replay Behavior:**
  - Presenting an already-consumed refresh token triggers `TOKEN_REUSE_DETECTED`, immediately revoking the entire refresh-token family and session in PostgreSQL, disconnecting associated Socket.IO connections, clearing cookies, and returning `401 UNAUTHORIZED`.
  - If the user became `DISABLED` or `LOCKED`, revokes the family/session, disconnects user sockets, clears cookies, and returns `401 UNAUTHORIZED`.

---

### 3.3 `POST /api/v1/auth/logout`

Revokes the current session and its refresh tokens, disconnects targeted Socket.IO session sockets, records `LOGOUT`, and clears `rollamo_rt` and `rollamo_csrf` cookies.

- **Middleware:** `requireCsrfForLogout` -> `controller.logout`
- **Required Headers:** `Origin: <trusted-origin>`; if a refresh cookie or CSRF value is sent, `X-CSRF-Token` must match `rollamo_csrf` (and verify against session HMAC if bound). Bare idempotent logout with no cookies and trusted `Origin` also clears cookies safely.
- **Request Body:** None
- **Success Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "loggedOut": true
    }
  }
  ```

---

### 3.4 `POST /api/v1/auth/logout-all`

Revokes **all** active sessions and refresh tokens belonging to the authenticated user, disconnects all user Socket.IO connections, records `LOGOUT_ALL`, and clears cookies.

- **Middleware:** `requireAuth` -> `requireCsrf` -> `controller.logoutAll`
- **Required Headers:**
  - `Authorization: Bearer <accessToken>`
  - `Origin: <trusted-origin>`
  - `X-CSRF-Token: <latest csrfToken>` (+ cookies)
- **Request Body:** None
- **Success Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "revokedSessions": 2
    }
  }
  ```

---

### 3.5 `GET /api/v1/auth/me`

Verifies the Bearer JWT and returns the authoritative PostgreSQL user identity, assigned roles, and deduplicated union of active permissions (`Cache-Control: no-store`).

- **Middleware:** `requireAuth` -> `controller.me`
- **Required Headers:** `Authorization: Bearer <accessToken>`
- **Success Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "uuid",
        "email": "admin@rollamo.com",
        "status": "ACTIVE",
        "employeeProfileId": null,
        "roles": [{ "id": "uuid", "code": "SUPER_ADMIN", "name": "Super Admin" }],
        "permissions": ["dashboard.overview.read", "..."]
      }
    }
  }
  ```

---

### 3.6 `GET /api/v1/auth/sessions`

Lists active (non-revoked, non-expired) sessions for the authenticated user (`Cache-Control: no-store`). Never returns refresh-token values or hashes.

- **Middleware:** `requireAuth` -> `controller.listSessions`
- **Required Headers:** `Authorization: Bearer <accessToken>`
- **Success Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "sessions": [
        {
          "id": "uuid",
          "status": "ACTIVE",
          "ipAddress": "127.0.0.1",
          "userAgent": "Mozilla/5.0 ...",
          "createdAt": "2026-12-10T05:00:00.000Z",
          "lastUsedAt": "2026-12-10T05:10:00.000Z",
          "expiresAt": "2026-12-17T05:00:00.000Z",
          "isCurrent": true
        }
      ]
    }
  }
  ```

---

### 3.7 `DELETE /api/v1/auth/sessions/:sessionId`

Revokes an individual active session owned by the authenticated user, revokes its refresh tokens, and disconnects any Socket.IO sockets in `session:<sessionId>`. If `sessionId` matches the caller's current session, cookies are also cleared.

- **Middleware:** `requireAuth` -> `requireCsrf` -> `validateRequest(sessionIdParamValidation)` -> `controller.revokeSession`
- **Path Parameters:** `sessionId` (UUID v4)
- **Required Headers:**
  - `Authorization: Bearer <accessToken>`
  - `Origin: <trusted-origin>`
  - `X-CSRF-Token: <latest csrfToken>` (+ cookies)
- **Success Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "revoked": true
    }
  }
  ```
- **Failure Responses:**
  - `400 VALIDATION_ERROR`: Non-UUID `sessionId`
  - `404 NOT_FOUND`: Session does not exist or belongs to a different user

---

## 4. Middleware Contracts for Upcoming Module Routes

Backend middleware already implemented under [backend/src/middleware/](../backend/src/middleware/):

- **`requireAuth` ([auth.middleware.ts](../backend/src/middleware/auth.middleware.ts)):** Extracts Bearer JWT, verifies HS256 signature + `iss`/`aud`/`exp`/`sub`/`sid`, reloads PostgreSQL session (`status === 'ACTIVE'`, not expired) and user (`status === 'ACTIVE'`), populates `req.user` (`AuthenticatedUser`) and `req.authSessionId`. Never trusts JWT/request-body role or permission claims.
- **`requirePermission(key)` / `requireAnyPermission(keys)` / `requireAllPermissions(keys)` ([rbac.middleware.ts](../backend/src/middleware/rbac.middleware.ts)):** Validates `module.resource.action` permission syntax at startup, enforces `ACTIVE` authenticated context (`401`), checks server-loaded effective permissions (`403`), and records `ACCESS_DENIED` (`category: 'rbac'`) on denial.

---

## 5. Socket.IO Real-Time Authentication Contract

Implemented in [backend/src/sockets/index.ts](../backend/src/sockets/index.ts):

- **Endpoint:** Default Socket.IO namespace (`/socket.io/`), transports `['websocket', 'polling']`, CORS matching `CORS_ORIGINS` with `credentials: true`.
- **Handshake Auth Token Supply:**
  - Preferred: `socket.handshake.auth.token = "<accessToken>"`
  - Alternative: `Authorization: Bearer <accessToken>` header
- **Handshake Enforcement (`createSocketAuthMiddleware`):**
  - Verifies JWT and PostgreSQL session + user status via `accessAuthenticator.authenticateAccessToken(..., { transport: 'socket' })`.
  - Rejects missing, malformed, expired, disabled/locked user, or revoked/expired session handshakes with `Error('Authentication required')`.
  - Ignores client-supplied `userId`, `roles`, or `permissions` in `handshake.auth`.
  - Joins rooms `user:<userId>` and `session:<sessionId>` synchronously inside middleware before `'connection'` completes.
- **Active-Connection Hardening (`socket.use` + RBAC Guard):**
  - Every connected socket attaches `createSocketEventAuthMiddleware`, re-validating JWT, DB session, and user `ACTIVE` status before **every** incoming client-to-server event. Revoked/disabled/locked sockets are disconnected immediately before any handler executes.
  - Revoking a session (`logout`, individual revocation, or refresh replay detection) invokes `disconnectSessionSockets(sessionId)`; `logoutAll` and inactive-user refresh checks invoke `disconnectUserSockets(userId)`.
  - Future module socket events use `createSocketPermissionGuard()` (`protectSocketEvent(socket, permissionKey, handler)`) returning `{ success: false, error: { code: 'UNAUTHORIZED' | 'FORBIDDEN', message } }` to acknowledgements on failure.

---

## 6. Endpoint Coverage Summary

| Domain | Implemented Endpoints | Status |
|---|---|---|
| System Health | `GET /health`, `GET /health/live` | Implemented (Phase 1) |
| Authentication & Sessions | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:sessionId` | Implemented (Phase 3B–3C.2) |
| User & Role Admin (`/users`, `/roles`) | — | Schema & `settings.users.*` / `settings.roles.*` RBAC permissions seeded; HTTP routes planned for Phase 4 |
| ERP Business Modules (CRM, Enquiries, Quotations, Engineering/DFM, Costing, Sales Orders, Production, MRP, Purchase, Inventory, Quality, Dispatch, Finance, Employees, Machines, Documents, Reports) | — | Initial RBAC permissions seeded; module schemas & routes planned in subsequent phases |
