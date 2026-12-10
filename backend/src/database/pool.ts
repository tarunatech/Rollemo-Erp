import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg, { type PoolConfig } from 'pg';
import * as schema from './schema/index.js';
import { logger } from '../utils/logger.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works identically from both src/database/ and compiled dist/database/.
const BACKEND_ROOT = path.resolve(__dirname, '../..');

export type SslMode = 'disable' | 'verify-full';

export interface DatabaseConnectionOptions {
  connectionString: string;
  sslMode: SslMode;
  sslCaPath?: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

export interface DatabaseHealthResult {
  ok: boolean;
  latencyMs: number;
}

export type AppDatabase = NodePgDatabase<typeof schema>;

/**
 * Redacts embedded credentials from PostgreSQL connection URIs if a driver
 * error includes connection details.
 */
export function sanitizeDatabaseError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Database operation failed';
  return raw.replace(/postgres(?:ql)?:\/\/[^\s@]+@/gi, 'postgresql://[REDACTED]@');
}

/**
 * Resolves DB_SSL_CA_PATH reliably regardless of process.cwd().
 * Relative paths resolve against the backend root first, then process.cwd().
 */
export function resolveCaCertificatePath(caPath: string): string {
  const trimmed = caPath.trim();
  if (!trimmed) {
    throw new Error('DB_SSL_CA_PATH cannot be empty');
  }
  if (path.isAbsolute(trimmed)) {
    return trimmed;
  }

  const fromBackendRoot = path.resolve(BACKEND_ROOT, trimmed);
  if (fs.existsSync(fromBackendRoot)) {
    return fromBackendRoot;
  }

  return path.resolve(process.cwd(), trimmed);
}

/**
 * Reads and validates that a CA certificate file contains at least one valid
 * X.509 PEM certificate block.
 */
export function loadValidatedCaCertificate(caPath: string): string {
  const resolvedPath = resolveCaCertificatePath(caPath);
  let pemContent: string;
  try {
    pemContent = fs.readFileSync(resolvedPath, 'utf8');
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unable to read file';
    throw new Error(`Failed to read DB_SSL_CA_PATH (${resolvedPath}): ${reason}`);
  }

  const blocks = pemContent.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (!blocks || blocks.length === 0) {
    throw new Error(`Invalid CA certificate at ${resolvedPath}: no PEM certificate block found`);
  }

  for (const block of blocks) {
    try {
      new crypto.X509Certificate(block);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Malformed X.509 certificate';
      throw new Error(`Invalid X.509 PEM certificate in ${resolvedPath}: ${reason}`);
    }
  }

  return pemContent;
}

/**
 * Normalizes a PostgreSQL connection URI and builds an explicit pg.PoolConfig.
 * Certificate verification and hostname verification (Node default checkServerIdentity)
 * are NEVER disabled when TLS is active.
 */
export function buildPgPoolConfig(options: DatabaseConnectionOptions): PoolConfig {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(options.connectionString);
  } catch {
    throw new Error('Invalid PostgreSQL connection URI');
  }

  if (parsedUrl.protocol !== 'postgres:' && parsedUrl.protocol !== 'postgresql:') {
    throw new Error('PostgreSQL connection URI must use postgres:// or postgresql:// scheme');
  }

  if (!parsedUrl.hostname || parsedUrl.pathname.length <= 1) {
    throw new Error('PostgreSQL connection URI must include host and database name');
  }

  const urlSslMode = parsedUrl.searchParams.get('sslmode')?.toLowerCase();
  if (options.sslMode === 'verify-full' && urlSslMode === 'disable') {
    throw new Error('Conflicting TLS settings: connection URI sets sslmode=disable while DB_SSL_MODE=verify-full');
  }

  // Strip sslmode from URI so pg uses our explicit TLS configuration below.
  parsedUrl.searchParams.delete('sslmode');

  let ssl: PoolConfig['ssl'] = false;
  if (options.sslMode === 'verify-full') {
    if (options.sslCaPath) {
      const ca = loadValidatedCaCertificate(options.sslCaPath);
      ssl = { rejectUnauthorized: true, ca };
    } else {
      ssl = { rejectUnauthorized: true };
    }
  }

  return {
    connectionString: parsedUrl.toString(),
    ssl,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
  };
}

export function createDatabasePool(options: DatabaseConnectionOptions): pg.Pool {
  const poolConfig = buildPgPoolConfig(options);
  const createdPool = new Pool(poolConfig);

  createdPool.on('error', (err) => {
    logger.error({ errMessage: sanitizeDatabaseError(err) }, 'Unexpected PostgreSQL idle client error');
  });

  return createdPool;
}

export function createDrizzleClient(targetPool: pg.Pool): AppDatabase {
  return drizzle(targetPool, { schema });
}

export async function checkDatabaseHealth(targetPool: pg.Pool): Promise<DatabaseHealthResult> {
  const start = performance.now();
  try {
    await targetPool.query('SELECT 1');
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    logger.error(
      { errMessage: sanitizeDatabaseError(err) },
      'PostgreSQL health check query failed',
    );
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
    };
  }
}
