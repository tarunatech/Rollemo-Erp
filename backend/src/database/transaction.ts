import { getDb } from './connection.js';
import type { AppDatabase } from './pool.js';

export type DatabaseTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];
export type DbExecutor = AppDatabase | DatabaseTransaction;

/**
 * Executes a callback inside a PostgreSQL transaction using the runtime Drizzle client.
 */
export async function withTransaction<T>(
  fn: (tx: DatabaseTransaction) => Promise<T>,
): Promise<T> {
  return getDb().transaction(fn);
}
