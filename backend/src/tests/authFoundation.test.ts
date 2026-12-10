import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import pino from 'pino';
import { createAccessTokenService } from '../modules/auth/accessToken.service.js';
import { createPasswordService } from '../modules/auth/password.service.js';
import { ApiError } from '../utils/ApiError.js';

const TEST_JWT_SECRET = '9a7c2e5f8b1d4063e7a9c2f5b8d1e4a6c9f2b5d8e1a4c7f0';
const ALT_JWT_SECRET = '1b4d7f0a3c6e9258b1d4f7a0c3e6b9d2f5a8c1e4b7d0f3a6';

describe('Phase 3A Argon2id password service', () => {
  const pwService = createPasswordService({
    argon2: { memoryCost: 19_456, timeCost: 2, parallelism: 1, hashLength: 32 },
    policy: { minLength: 12, maxLength: 128 },
  });

  it('hashes with Argon2id format and configured parameters and verifies correct password', async () => {
    const hash = await pwService.hashPassword('Rollamo!ShopFloor2026');

    assert.ok(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$'));
    assert.equal(await pwService.verifyPassword('Rollamo!ShopFloor2026', hash), true);
    assert.equal(pwService.needsRehash(hash), false);
  });

  it('rejects incorrect password and generates distinct salted hashes', async () => {
    const hash1 = await pwService.hashPassword('Rollamo!ShopFloor2026');
    const hash2 = await pwService.hashPassword('Rollamo!ShopFloor2026');
    const hash3 = await pwService.hashPassword('Different!Password99');

    assert.notEqual(hash1, hash2);
    assert.notEqual(hash1, hash3);
    assert.equal(await pwService.verifyPassword('Wrong!Password2026', hash1), false);
  });

  it('detects when Argon2id parameters upgrade and rehash is needed', async () => {
    const hash = await pwService.hashPassword('Rollamo!ShopFloor2026');
    const upgradedService = createPasswordService({
      argon2: { memoryCost: 65_536, timeCost: 3, parallelism: 1, hashLength: 32 },
    });

    assert.equal(upgradedService.needsRehash(hash), true);
  });

  it('handles malformed hashes and invalid/empty passwords safely', async () => {
    assert.equal(await pwService.verifyPassword('Rollamo!ShopFloor2026', 'not-a-hash'), false);
    assert.equal(await pwService.verifyPassword('Rollamo!ShopFloor2026', '$2b$10$legacybcrypt'), false);
    assert.equal(await pwService.verifyPassword('', '$argon2id$v=19$m=19456,t=2,p=1$abc$def'), false);
    assert.equal(pwService.needsRehash('malformed'), false);

    await assert.rejects(() => pwService.hashPassword(''), ApiError);
    await assert.rejects(() => pwService.hashPassword('short'), /at least 12 characters/);
    await assert.rejects(() => pwService.hashPassword('a'.repeat(129)), /must not exceed 128/);
    await assert.rejects(() => pwService.hashPassword('validLength\0withNull'), /invalid characters/);
  });
});

describe('Phase 3A JWT access-token service', () => {
  const tokenService = createAccessTokenService({
    secret: TEST_JWT_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  it('signs and verifies short-lived HS256 access tokens with required claims', () => {
    const issued = tokenService.signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
    });

    assert.equal(issued.expiresInSeconds, 900);
    assert.ok(issued.jti.length > 0);

    const claims = tokenService.verifyAccessToken(issued.token);
    assert.equal(claims.sub, '11111111-1111-4111-8111-111111111111');
    assert.equal(claims.sid, '22222222-2222-4222-8222-222222222222');
    assert.equal(claims.jti, issued.jti);
    assert.equal(claims.iss, 'rollamo-erp-api');
    assert.equal(claims.aud, 'rollamo-erp-web');
    assert.equal(claims.exp - claims.iat, 900);
  });

  it('rejects tokens signed with an invalid secret', () => {
    const otherService = createAccessTokenService({
      secret: ALT_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: 900,
    });
    const forged = otherService.signAccessToken({
      userId: 'user-1',
      sessionId: 'sess-1',
    });

    assert.throws(() => tokenService.verifyAccessToken(forged.token), /Invalid or expired access token/);
  });

  it('rejects expired tokens', () => {
    const issued = tokenService.signAccessToken({
      userId: 'user-1',
      sessionId: 'sess-1',
    });
    const futureSeconds = Math.floor(Date.now() / 1000) + 1200;

    assert.throws(
      () => tokenService.verifyAccessToken(issued.token, { clockTimestamp: futureSeconds }),
      /Invalid or expired access token/,
    );
  });

  it('rejects invalid issuer and audience claims', () => {
    const wrongIssuer = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'other-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: 900,
    }).signAccessToken({ userId: 'u1', sessionId: 's1' });

    const wrongAudience = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'customer-portal',
      accessTtlSeconds: 900,
    }).signAccessToken({ userId: 'u1', sessionId: 's1' });

    assert.throws(() => tokenService.verifyAccessToken(wrongIssuer.token), /Invalid or expired access token/);
    assert.throws(() => tokenService.verifyAccessToken(wrongAudience.token), /Invalid or expired access token/);
  });

  it('rejects unsigned alg=none and disallowed algorithms', () => {
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const unsignedPayload = Buffer.from(
      JSON.stringify({
        sub: 'u1',
        sid: 's1',
        jti: 'j1',
        iss: 'rollamo-erp-api',
        aud: 'rollamo-erp-web',
      }),
    ).toString('base64url');
    const noneToken = `${unsignedHeader}.${unsignedPayload}.sig`;

    assert.throws(() => tokenService.verifyAccessToken(noneToken), /Invalid or expired access token/);

    const hs512Token = jwt.sign({ sid: 's1' }, TEST_JWT_SECRET, {
      algorithm: 'HS512',
      subject: 'u1',
      jwtid: 'j1',
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      expiresIn: 900,
    });
    assert.throws(() => tokenService.verifyAccessToken(hs512Token), /Invalid or expired access token/);
  });

  it('rejects missing required claims and malformed token strings', () => {
    const missingSid = jwt.sign({}, TEST_JWT_SECRET, {
      algorithm: 'HS256',
      subject: 'u1',
      jwtid: 'j1',
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      expiresIn: 900,
    });

    assert.throws(() => tokenService.verifyAccessToken(missingSid), /Invalid or expired access token/);
    assert.throws(() => tokenService.verifyAccessToken(''), /Invalid or expired access token/);
    assert.throws(() => tokenService.verifyAccessToken('not.a.jwt'), /Invalid or expired access token/);
  });

  it('fails explicitly if JWT access secret is missing or too short', () => {
    const unconfigured = createAccessTokenService({ secret: '' });
    assert.throws(
      () => unconfigured.signAccessToken({ userId: 'u1', sessionId: 's1' }),
      /at least 32 characters/,
    );
  });
});

describe('Phase 3A secret redaction in Pino logger', () => {
  it('redacts passwords, hashes, JWTs, cookies, and authorization headers', async () => {
    const { LOGGER_REDACT_PATHS } = await import('../utils/logger.js');
    const chunks: string[] = [];
    const sink = new PassThrough();
    sink.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

    const testLogger = pino(
      {
        level: 'info',
        redact: {
          paths: [...LOGGER_REDACT_PATHS],
          censor: '[REDACTED]',
        },
      },
      sink,
    );

    testLogger.info(
      {
        password: 'MySecretPassword123',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$secret$hash',
        accessToken: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        jwt: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        req: {
          headers: {
            authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret',
            cookie: 'rollamo_rt=super-secret-refresh',
          },
        },
      },
      'auth check',
    );

    const output = chunks.join('');
    assert.equal(output.includes('MySecretPassword123'), false);
    assert.equal(output.includes('$argon2id$'), false);
    assert.equal(output.includes('eyJhbGciOiJIUzI1NiJ9'), false);
    assert.equal(output.includes('super-secret-refresh'), false);
    assert.equal(output.includes('[REDACTED]'), true);
  });
});
