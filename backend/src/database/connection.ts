import type pg from 'pg';
import { env } from '../config/env.js';
import {
  type AppDatabase,
  type DatabaseHealthResult,
  checkDatabaseHealth as runHealthCheck,
  createDatabasePool,
  createDrizzleClient,
} from './pool.js';

let runtimePool: pg.Pool | null = null;
let runtimeDb: AppDatabase | null = null;

export function getPool(): pg.Pool {
  if (!runtimePool) {
    runtimePool = createDatabasePool({
      connectionString: env.DATABASE_URL,
      sslMode: env.DB_SSL_MODE,
      sslCaPath: env.DB_SSL_CA_PATH,
      max: env.DB_POOL_MAX,
      idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: env.DB_POOL_CONNECTION_TIMEOUT_MS,
    });
  }
  return runtimePool;
}

export function getDb(): AppDatabase {
  if (!runtimeDb) {
    runtimeDb = createDrizzleClient(getPool());
  }
  return runtimeDb;
}

export const pool: pg.Pool = new Proxy({} as pg.Pool, {
  get(_target, prop) {
    const instance = getPool();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  return runHealthCheck(getPool());
}

export async function closeDatabasePool(): Promise<void> {
  if (!runtimePool) return;
  await runtimePool.end();
  runtimePool = null;
  runtimeDb = null;
}
