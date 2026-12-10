import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';
import { parseMigrationEnv } from './src/config/env.js';
import { loadValidatedCaCertificate } from './src/database/pool.js';

const migrationEnv = parseMigrationEnv(process.env);
const parsedUrl = new URL(migrationEnv.MIGRATION_DATABASE_URL);

const ssl =
  migrationEnv.DB_SSL_MODE === 'verify-full'
    ? {
        rejectUnauthorized: true,
        ...(migrationEnv.DB_SSL_CA_PATH
          ? { ca: loadValidatedCaCertificate(migrationEnv.DB_SSL_CA_PATH) }
          : {}),
      }
    : false;

export default defineConfig({
  schema: './src/database/schema/index.ts',
  out: './src/database/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    host: parsedUrl.hostname,
    port: parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : 5432,
    user: decodeURIComponent(parsedUrl.username),
    password: decodeURIComponent(parsedUrl.password),
    database: parsedUrl.pathname.replace(/^\/+/, ''),
    ssl,
  },
  verbose: true,
  strict: true,
});
