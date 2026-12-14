import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAuthConfig } from '../config/auth.config.js';
import { parseEnv, parseMigrationEnv, parseTrustProxyValue } from '../config/env.js';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://postgres:dev_only_pw@localhost:5432/rollamo_dev',
};

const VALID_PROD_COOKIE_SECRET = '9f4a2e7c1b8d3065a9c4e8f1203b7d6e4a1f9c2d8b7e3a5c';
const VALID_PROD_JWT_SECRET = '3d8b1f4a7c9e2056d1f8a3c6b9e4d2a7f5c1e8b3d6a9f4c2';

describe('Backend environment & auth configuration validation', () => {
  it('parses valid development defaults and sets disable SSL for loopback host', () => {
    const parsed = parseEnv(BASE_DEV_ENV);

    assert.equal(parsed.NODE_ENV, 'development');
    assert.equal(parsed.PORT, 5000);
    assert.equal(parsed.DB_SSL_MODE, 'disable');
    assert.equal(parsed.TRUST_PROXY, false);
    assert.deepEqual(parsed.CORS_ORIGINS, ['http://localhost:5173']);
    assert.equal(parsed.COOKIE_SECRET, undefined);
    assert.equal(parsed.JWT_ACCESS_SECRET, undefined);
    assert.equal(parsed.COOKIE_SECURE, false);
    assert.equal(parsed.JWT_ISSUER, 'rollamo-erp-api');
    assert.equal(parsed.JWT_AUDIENCE, 'rollamo-erp-web');
    assert.equal(parsed.JWT_ACCESS_TTL_SECONDS, 900);
    assert.equal(parsed.ARGON2_MEMORY_COST, 65_536);
    assert.equal(parsed.ARGON2_TIME_COST, 3);
    assert.equal(parsed.ARGON2_PARALLELISM, 1);
  });

  it('defaults DB_SSL_MODE to verify-full for non-loopback hosts such as Supabase', () => {
    const parsed = parseEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
    });

    assert.equal(parsed.DB_SSL_MODE, 'verify-full');
  });

  it('rejects missing DATABASE_URL', () => {
    assert.throws(() => parseEnv({ NODE_ENV: 'development' }), /DATABASE_URL/);
  });

  it('fails production startup when CORS_ORIGINS, COOKIE_SECRET, or JWT_ACCESS_SECRET are missing', () => {
    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
        }),
      /CORS_ORIGINS|COOKIE_SECRET|JWT_ACCESS_SECRET/,
    );

    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
          CORS_ORIGINS: 'https://erp.rollamo.example.com',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
        }),
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejects wildcard CORS_ORIGINS and placeholder/low-entropy secrets in production', () => {
    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
          CORS_ORIGINS: '*',
          COOKIE_SECRET: 'change_me_cookie_secret_minimum_32_characters_long',
          JWT_ACCESS_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        }),
      /CORS_ORIGINS|COOKIE_SECRET|JWT_ACCESS_SECRET/,
    );
  });

  it('rejects DB_SSL_MODE=disable for non-local databases in production', () => {
    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@db.remote.internal:5432/rollamo_erp',
          CORS_ORIGINS: 'https://erp.rollamo.example.com',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          JWT_ACCESS_SECRET: VALID_PROD_JWT_SECRET,
          DB_SSL_MODE: 'disable',
          UPLOAD_DIR: '/var/lib/rollamo-erp/uploads',
        }),
      /DB_SSL_MODE/,
    );
  });

  it('rejects missing, relative, and unsafe UPLOAD_DIR paths in production and unsafe dev roots', () => {
    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
          CORS_ORIGINS: 'https://erp.rollamo.example.com',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          JWT_ACCESS_SECRET: VALID_PROD_JWT_SECRET,
        }),
      /UPLOAD_DIR/,
    );

    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
          CORS_ORIGINS: 'https://erp.rollamo.example.com',
          COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
          JWT_ACCESS_SECRET: VALID_PROD_JWT_SECRET,
          UPLOAD_DIR: 'uploads',
        }),
      /UPLOAD_DIR/,
    );

    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://postgres:dev_only_pw@localhost:5432/rollamo_dev',
          UPLOAD_DIR: '../frontend/uploads',
        }),
      /UPLOAD_DIR/,
    );
  });

  it('accepts valid hardened production configuration and builds authConfig', () => {
    const parsed = parseEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'postgresql://erp_app:pw@localhost:5432/rollamo_erp',
      CORS_ORIGINS: 'https://erp.rollamo.example.com, https://admin.rollamo.example.com',
      COOKIE_SECRET: VALID_PROD_COOKIE_SECRET,
      JWT_ACCESS_SECRET: VALID_PROD_JWT_SECRET,
      JWT_ISSUER: 'rollamo-prod-api',
      JWT_AUDIENCE: 'rollamo-prod-web',
      JWT_ACCESS_TTL_SECONDS: '600',
      TRUST_PROXY: '1',
      UPLOAD_DIR: '/var/lib/rollamo-erp/uploads',
    });

    assert.equal(parsed.NODE_ENV, 'production');
    assert.equal(parsed.PORT, 8080);
    assert.equal(parsed.TRUST_PROXY, 1);
    assert.equal(parsed.COOKIE_SECURE, true);
    assert.match(parsed.UPLOAD_DIR, /rollamo-erp[\\/]uploads$/);
    assert.deepEqual(parsed.CORS_ORIGINS, [
      'https://erp.rollamo.example.com',
      'https://admin.rollamo.example.com',
    ]);

    const auth = buildAuthConfig(parsed);
    assert.equal(auth.jwt.issuer, 'rollamo-prod-api');
    assert.equal(auth.jwt.audience, 'rollamo-prod-web');
    assert.equal(auth.jwt.accessTtlSeconds, 600);
    assert.equal(auth.jwt.algorithm, 'HS256');
    assert.equal(auth.jwt.getAccessSecret(), VALID_PROD_JWT_SECRET);
  });

  it('rejects blind TRUST_PROXY=true and parses explicit proxy modes', () => {
    assert.equal(parseTrustProxyValue('false'), false);
    assert.equal(parseTrustProxyValue('1'), 1);
    assert.equal(parseTrustProxyValue('loopback'), 'loopback');
    assert.deepEqual(parseTrustProxyValue('10.0.0.1, 10.0.0.2'), ['10.0.0.1', '10.0.0.2']);
    assert.throws(() => parseTrustProxyValue('true'), /trusts all proxies blindly/);
  });

  it('requires MIGRATION_DATABASE_URL without falling back to DATABASE_URL', () => {
    assert.throws(
      () =>
        parseMigrationEnv({
          NODE_ENV: 'development',
          DATABASE_URL: 'postgresql://postgres:pw@localhost:5432/rollamo_dev',
        }),
      /MIGRATION_DATABASE_URL/,
    );

    const parsed = parseMigrationEnv({
      NODE_ENV: 'development',
      MIGRATION_DATABASE_URL: 'postgresql://postgres:pw@db.example.supabase.co:5432/postgres',
    });
    assert.equal(parsed.DB_SSL_MODE, 'verify-full');
  });
});
