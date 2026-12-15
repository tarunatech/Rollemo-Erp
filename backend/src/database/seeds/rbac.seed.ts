import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inArray, sql } from 'drizzle-orm';
import { parseEnv } from '../../config/env.js';
import {
  computePeriodLabel,
  DEFAULT_DOCUMENT_SEQUENCES,
} from '../../modules/document-sequences/documentSequence.service.js';
import { createDatabasePool, createDrizzleClient, sanitizeDatabaseError } from '../pool.js';
import { documentSequences, permissions, rolePermissions, roles } from '../schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from './rbac.catalog.js';

/**
 * Idempotent RBAC & default document sequence seed routine.
 * Intentionally does NOT create any default user accounts or passwords.
 * Must be executed explicitly after migrations are applied.
 */
export async function seedRbacCatalog(): Promise<{
  permissionsCount: number;
  rolesCount: number;
  assignmentsCount: number;
  documentSequencesCount: number;
}> {
  const env = parseEnv(process.env);
  const seedPool = createDatabasePool({
    connectionString: env.DATABASE_URL,
    sslMode: env.DB_SSL_MODE,
    sslCaPath: env.DB_SSL_CA_PATH,
    max: 2,
  });

  try {
    const db = createDrizzleClient(seedPool);

    return await db.transaction(async (tx) => {
      await tx
        .insert(permissions)
        .values(
          INITIAL_PERMISSIONS.map((p) => ({
            key: p.key,
            module: p.module,
            resource: p.resource,
            action: p.action,
            description: p.description,
            isActive: true,
          })),
        )
        .onConflictDoUpdate({
          target: permissions.key,
          set: {
            description: sql`excluded.description`,
            updatedAt: new Date(),
          },
        });

      await tx
        .insert(roles)
        .values(
          INITIAL_ROLES.map((r) => ({
            code: r.code,
            name: r.name,
            description: r.description,
            isSystem: r.isSystem,
            isActive: true,
          })),
        )
        .onConflictDoUpdate({
          target: roles.code,
          set: {
            name: sql`excluded.name`,
            description: sql`excluded.description`,
            isSystem: sql`excluded.is_system`,
            updatedAt: new Date(),
          },
        });

      const dbPermissions = await tx
        .select({ id: permissions.id, key: permissions.key })
        .from(permissions)
        .where(
          inArray(
            permissions.key,
            INITIAL_PERMISSIONS.map((p) => p.key),
          ),
        );
      const permissionIdByKey = new Map(dbPermissions.map((p) => [p.key, p.id]));

      const dbRoles = await tx
        .select({ id: roles.id, code: roles.code })
        .from(roles)
        .where(
          inArray(
            roles.code,
            INITIAL_ROLES.map((r) => r.code),
          ),
        );
      const roleIdByCode = new Map(dbRoles.map((r) => [r.code, r.id]));

      const assignments: Array<{ roleId: string; permissionId: string }> = [];
      for (const roleDef of INITIAL_ROLES) {
        const roleId = roleIdByCode.get(roleDef.code);
        if (!roleId) continue;

        const targetKeys =
          roleDef.permissionKeys === '*'
            ? INITIAL_PERMISSIONS.map((p) => p.key)
            : roleDef.permissionKeys;

        for (const key of targetKeys) {
          const permissionId = permissionIdByKey.get(key);
          if (permissionId) {
            assignments.push({ roleId, permissionId });
          }
        }
      }

      if (assignments.length > 0) {
        await tx.insert(rolePermissions).values(assignments).onConflictDoNothing();
      }

      const now = new Date();
      await tx
        .insert(documentSequences)
        .values(
          DEFAULT_DOCUMENT_SEQUENCES.map((seq) => ({
            documentType: seq.documentType,
            prefix: seq.prefix,
            padding: seq.padding,
            resetCycle: seq.resetCycle,
            currentPeriod: computePeriodLabel(seq.resetCycle, now),
            nextNumber: 1,
            isActive: true,
          })),
        )
        .onConflictDoNothing({ target: documentSequences.documentType });

      const seededSequences = await tx
        .select({ id: documentSequences.id })
        .from(documentSequences);

      return {
        permissionsCount: dbPermissions.length,
        rolesCount: dbRoles.length,
        assignmentsCount: assignments.length,
        documentSequencesCount: seededSequences.length,
      };
    });
  } catch (err) {
    throw new Error(`RBAC seed failed: ${sanitizeDatabaseError(err)}`);
  } finally {
    await seedPool.end();
  }
}

const isMainModule =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  seedRbacCatalog()
    .then((summary) => {
      console.log('RBAC seed completed:', summary);
      process.exit(0);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : 'RBAC seed failed');
      process.exit(1);
    });
}
