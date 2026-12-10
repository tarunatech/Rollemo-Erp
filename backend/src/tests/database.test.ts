import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type pg from 'pg';
import {
  buildPgPoolConfig,
  checkDatabaseHealth,
  loadValidatedCaCertificate,
  resolveCaCertificatePath,
  sanitizeDatabaseError,
} from '../database/pool.js';

describe('PostgreSQL pool, TLS CA validation & error sanitization', () => {
  it('sets ssl=false when sslMode is disable for local PostgreSQL', () => {
    const config = buildPgPoolConfig({
      connectionString: 'postgresql://erp_user:secret@localhost:5432/rollamo_erp',
      sslMode: 'disable',
      max: 15,
    });

    assert.equal(config.ssl, false);
    assert.equal(config.max, 15);
    assert.equal(config.connectionString, 'postgresql://erp_user:secret@localhost:5432/rollamo_erp');
  });

  it('enforces rejectUnauthorized=true and default hostname verification when sslMode is verify-full', () => {
    const config = buildPgPoolConfig({
      connectionString:
        'postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require',
      sslMode: 'verify-full',
    });

    assert.deepEqual(config.ssl, { rejectUnauthorized: true });
    assert.equal(
      config.connectionString,
      'postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
    );
  });

  it('resolves relative CA paths against backend root regardless of process.cwd() and validates PEM', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-ca-test-'));
    const invalidPemPath = path.join(tmpDir, 'bad-ca.crt');
    fs.writeFileSync(invalidPemPath, '-----BEGIN CERTIFICATE-----\nnot-valid-base64\n-----END CERTIFICATE-----');

    assert.throws(
      () => loadValidatedCaCertificate(invalidPemPath),
      /Invalid X\.509 PEM certificate/,
    );
    assert.throws(
      () => loadValidatedCaCertificate(path.join(tmpDir, 'missing.crt')),
      /Failed to read DB_SSL_CA_PATH/,
    );

    // Relative path test: check resolution against backend root when cwd is os.tmpdir()
    const prevCwd = process.cwd();
    const caCandidate = path.resolve(import.meta.dirname, '../../certs/supabase-ca.crt');
    try {
      process.chdir(tmpDir);
      const resolved = resolveCaCertificatePath('./certs/supabase-ca.crt');
      if (fs.existsSync(caCandidate)) {
        assert.equal(resolved, caCandidate);
        const pem = loadValidatedCaCertificate('./certs/supabase-ca.crt');
        const parsed = new crypto.X509Certificate(pem);
        assert.equal(parsed.ca, true);
      } else {
        assert.equal(resolved, path.resolve(tmpDir, 'certs/supabase-ca.crt'));
      }
    } finally {
      process.chdir(prevCwd);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects conflicting sslmode=disable in URI when verify-full is requested', () => {
    assert.throws(
      () =>
        buildPgPoolConfig({
          connectionString: 'postgresql://postgres:secret@db.example.supabase.co:5432/postgres?sslmode=disable',
          sslMode: 'verify-full',
        }),
      /Conflicting TLS settings/,
    );
  });

  it('rejects non-postgres URIs', () => {
    assert.throws(
      () =>
        buildPgPoolConfig({
          connectionString: 'mysql://user:pw@localhost:3306/db',
          sslMode: 'disable',
        }),
      /postgres:\/\//,
    );
  });

  it('redacts embedded credentials in database error messages', () => {
    const sanitized = sanitizeDatabaseError(
      new Error('Failed to connect to postgresql://admin:SuperSecret123@db.host:5432/erp'),
    );

    assert.equal(sanitized.includes('SuperSecret123'), false);
    assert.equal(sanitized.includes('postgresql://[REDACTED]@db.host:5432/erp'), true);
  });

  it('returns safe health result from mocked pool without exposing raw DB exceptions', async () => {
    const healthyPool = {
      query: async () => ({ rows: [{ '?column?': 1 }] }),
    } as unknown as pg.Pool;

    const okResult = await checkDatabaseHealth(healthyPool);
    assert.equal(okResult.ok, true);
    assert.equal(typeof okResult.latencyMs, 'number');

    const failingPool = {
      query: async () => {
        throw new Error('FATAL: password authentication failed for postgresql://u:pw@host:5432/db');
      },
    } as unknown as pg.Pool;

    const failResult = await checkDatabaseHealth(failingPool);
    assert.deepEqual(Object.keys(failResult).sort(), ['latencyMs', 'ok']);
    assert.equal(failResult.ok, false);
  });
});
