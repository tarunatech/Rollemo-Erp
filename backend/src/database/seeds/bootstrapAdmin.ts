import 'dotenv/config';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { closeDatabasePool, withTransaction, type DatabaseTransaction } from '../index.js';
import { normalizeEmail } from '../rbac.utils.js';
import { roles, userRoles, users } from '../schema/index.js';
import { sanitizeDatabaseError } from '../pool.js';
import { passwordService } from '../../modules/auth/password.service.js';
import type { PasswordServiceContract } from '../../modules/auth/auth.types.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../../modules/auth/repositories/securityEvent.repository.js';
import { ApiError } from '../../utils/ApiError.js';

const emailInputSchema = z.string().trim().email('A valid email address is required').max(255);

export interface BootstrapSuperAdminInput {
  email: string;
  password: string;
}

export interface BootstrapSuperAdminResult {
  userId: string;
  email: string;
  roleCode: 'SUPER_ADMIN';
}

export interface BootstrapDependencies {
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  passwordSvc?: Pick<PasswordServiceContract, 'hashPassword'>;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

/**
 * Atomically provisions the single initial SUPER_ADMIN user from an explicit
 * operator-invoked CLI session.
 *
 * Concurrency & integrity guarantees:
 * 1. Locks the active SUPER_ADMIN row (`SELECT ... FOR UPDATE`) for the full transaction.
 * 2. Aborts if SUPER_ADMIN role is missing or inactive.
 * 3. Aborts if any SUPER_ADMIN user_roles assignment already exists.
 * 4. Aborts if normalized email already exists (ACTIVE, DISABLED, or LOCKED).
 * 5. Enforces password policy + Argon2id hashing, then inserts user, assignment, and security event.
 */
export async function bootstrapInitialSuperAdmin(
  input: BootstrapSuperAdminInput,
  deps: BootstrapDependencies = {},
): Promise<BootstrapSuperAdminResult> {
  const emailParsed = emailInputSchema.safeParse(input.email);
  if (!emailParsed.success) {
    throw ApiError.badRequest(emailParsed.error.issues[0]?.message ?? 'Invalid email address');
  }

  const normalizedEmail = normalizeEmail(emailParsed.data);
  const runTx = deps.runInTransaction ?? withTransaction;
  const pwdSvc = deps.passwordSvc ?? passwordService;
  const secEventRepo = deps.securityEventRepo ?? securityEventRepository;

  try {
    return await runTx(async (tx) => {
      // Step 1: Lock the SUPER_ADMIN role row to serialize concurrent bootstrap attempts.
      const roleRows = await tx
        .select({
          id: roles.id,
          code: roles.code,
          isActive: roles.isActive,
          isSystem: roles.isSystem,
        })
        .from(roles)
        .where(and(eq(roles.code, 'SUPER_ADMIN'), eq(roles.isActive, true)))
        .limit(1)
        .for('update');

      const superAdminRole = roleRows[0];
      if (!superAdminRole || !superAdminRole.isActive) {
        throw ApiError.conflict(
          'Active SUPER_ADMIN role not found. Run database migrations and RBAC seed first.',
        );
      }

      // Step 3: Reject if any SUPER_ADMIN assignment already exists.
      const existingAdmins = await tx
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .where(eq(userRoles.roleId, superAdminRole.id))
        .limit(1);

      if (existingAdmins.length > 0) {
        throw ApiError.conflict(
          'Initial SUPER_ADMIN user already exists. Bootstrap can only be run once.',
        );
      }

      // Step 4: Reject if normalized email already exists in any status (ACTIVE/DISABLED/LOCKED).
      const existingUsers = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalizedEmail}`)
        .limit(1);

      if (existingUsers.length > 0) {
        throw ApiError.conflict(
          'An account with this email already exists and cannot be overwritten or reactivated via bootstrap.',
        );
      }

      // Step 5: Validate password policy and hash with Argon2id.
      const passwordHash = await pwdSvc.hashPassword(input.password);
      const now = new Date();

      const [createdUser] = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          passwordHash,
          status: 'ACTIVE',
          passwordChangedAt: now,
        })
        .returning({ id: users.id, email: users.email });

      if (!createdUser) {
        throw new Error('Failed to create initial administrator record');
      }

      // Step 6: Assign SUPER_ADMIN role (assignedBy is null for CLI bootstrap).
      await tx.insert(userRoles).values({
        userId: createdUser.id,
        roleId: superAdminRole.id,
        assignedBy: null,
      });

      // Step 7: Record audit event without any secrets.
      await secEventRepo.record(
        {
          userId: createdUser.id,
          eventType: 'ROLE_ASSIGNED',
          metadata: {
            bootstrap: true,
            roleCode: 'SUPER_ADMIN',
          },
        },
        tx,
      );

      return {
        userId: createdUser.id,
        email: createdUser.email,
        roleCode: 'SUPER_ADMIN',
      };
    });
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new Error(`Super Admin bootstrap failed: ${sanitizeDatabaseError(err)}`);
  }
}

function promptText(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function promptHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error('Interactive TTY terminal is required for hidden password entry.'),
    );
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);

    let buffer = '';
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(buffer);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Bootstrap cancelled by operator'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (buffer.length > 0) {
            buffer = buffer.slice(0, -1);
          }
          continue;
        }
        buffer += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function runCli(): Promise<void> {
  if (!process.stdin.isTTY) {
    throw new Error(
      'db:bootstrap-admin must be executed interactively in a TTY terminal; non-interactive password flags are not supported.',
    );
  }

  const email = await promptText('Initial Super Admin email: ');
  const password = await promptHidden('Initial Super Admin password (min 12 chars): ');
  const confirm = await promptHidden('Confirm password: ');

  if (password !== confirm) {
    throw new Error('Passwords do not match.');
  }

  const result = await bootstrapInitialSuperAdmin({ email, password });
  console.log('Initial SUPER_ADMIN created:', {
    userId: result.userId,
    email: result.email,
    roleCode: result.roleCode,
  });
}

const isMainModule =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runCli()
    .then(async () => {
      await closeDatabasePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error(err instanceof Error ? err.message : 'Bootstrap failed');
      await closeDatabasePool();
      process.exit(1);
    });
}
