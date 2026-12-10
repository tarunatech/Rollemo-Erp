import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { parseMigrationEnv } from '../config/env.js';
import { createDatabasePool, createDrizzleClient, sanitizeDatabaseError } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveMigrationsFolder(): string {
  const adjacent = path.resolve(__dirname, 'migrations');
  if (fs.existsSync(path.join(adjacent, 'meta', '_journal.json'))) {
    return adjacent;
  }
  return path.resolve(__dirname, '../../src/database/migrations');
}

/**
 * Controlled migration runner for production/VPS deployments where drizzle-kit
 * (a devDependency) may not be installed. Must be invoked explicitly.
 * Uses MIGRATION_DATABASE_URL exclusively with no fallback to DATABASE_URL.
 */
export async function runMigrations(): Promise<void> {
  const migrationEnv = parseMigrationEnv(process.env);
  const migrationsFolder = resolveMigrationsFolder();
  const migrationPool = createDatabasePool({
    connectionString: migrationEnv.MIGRATION_DATABASE_URL,
    sslMode: migrationEnv.DB_SSL_MODE,
    sslCaPath: migrationEnv.DB_SSL_CA_PATH,
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });

  try {
    const migrationDb = createDrizzleClient(migrationPool);
    await migrate(migrationDb, { migrationsFolder });
  } catch (err) {
    throw new Error(`Database migration failed: ${sanitizeDatabaseError(err)}`);
  } finally {
    await migrationPool.end();
  }
}

const isMainModule =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runMigrations()
    .then(() => {
      console.log('Migrations applied successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : 'Migration failed');
      process.exit(1);
    });
}
