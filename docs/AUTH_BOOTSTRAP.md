# CLI-Only Initial Administrator Bootstrap Design

## Security Principles

1. **No Public Admin Registration:** There is no HTTP endpoint for creating an administrator or self-assigning privileged roles.
2. **No Default Credentials:** Neither migrations nor RBAC seeds (`rbac.seed.ts`) create any user account or default password.
3. **No Startup Auto-Provisioning:** `server.ts` and `app.ts` never create users automatically on boot.
4. **Explicit Operator Invocation:** Initial administrator creation runs only via `npm run db:bootstrap-admin` (`backend/src/database/seeds/bootstrapAdmin.ts`) executed interactively by an operator in a TTY terminal with hidden password masking.

---

## Transaction, Concurrency & Integrity Guardrails

All steps execute inside a single PostgreSQL transaction (`withTransaction`):

1. **Row-Level Serialization (`SELECT ... FOR UPDATE`):** Lock the active `SUPER_ADMIN` row (`roles.code = 'SUPER_ADMIN' AND roles.is_active = true`) with `FOR UPDATE` for the full transaction duration so concurrent bootstrap invocations cannot race.
2. **Seed Prerequisite Check:** Abort if the active `SUPER_ADMIN` role row does not exist.
3. **Single-Bootstrap Guard:** Query `user_roles` for `role_id = SUPER_ADMIN.id`. Abort if any assignment already exists (`user_roles_pk` also protects against duplicate assignments at DB level).
4. **Existing-Email Guard:** Query `users` by `lower(email) = normalizeEmail(email)`. Abort if any account exists (whether `ACTIVE`, `DISABLED`, or `LOCKED`)—never overwrite or reactivate an existing account (`users_email_lower_uq` enforces uniqueness at DB level).
5. **Hidden TTY Prompt & Argon2id Hashing:** Enforce configured password policy (`12–128` chars, no NUL bytes) and hash asynchronously via `passwordService.hashPassword`.
6. **Atomic Creation & Audit:**
   - Insert `users` (`status = 'ACTIVE'`, `passwordChangedAt = now()`).
   - Insert `user_roles` (`userId`, `roleId = SUPER_ADMIN.id`, `assignedBy = null`).
   - Insert `security_events` (`eventType = 'ROLE_ASSIGNED'`, `userId`, sanitized metadata `{ bootstrap: true, roleCode: 'SUPER_ADMIN' }`).
7. **Zero Secret Output:** Prints only `{ userId, email, roleCode: 'SUPER_ADMIN' }`; never logs passwords, hashes, tokens, or connection URIs.
