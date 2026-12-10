import crypto from 'node:crypto';
import { authConfig } from '../../config/auth.config.js';

const CSRF_TOKEN_FORMAT = /^([A-Za-z0-9_-]{22,64})\.([a-f0-9]{64})$/;

function computeCsrfSignature(sessionId: string, nonce: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${nonce}`, 'utf8')
    .digest('hex');
}

/**
 * Generates a session-bound HMAC-SHA256 signed double-submit CSRF token.
 * Format: `<nonce>.<hmacHex>`
 */
export function issueCsrfToken(sessionId: string, secretOverride?: string): string {
  const secret = secretOverride ?? authConfig.csrf.getSecret();
  const nonce = crypto.randomBytes(16).toString('base64url');
  const signature = computeCsrfSignature(sessionId, nonce, secret);
  return `${nonce}.${signature}`;
}

/**
 * Verifies a signed CSRF token against the expected bound sessionId using constant-time equality.
 */
export function verifyCsrfToken(
  token: string,
  sessionId: string,
  secretOverride?: string,
): boolean {
  if (typeof token !== 'string' || typeof sessionId !== 'string' || sessionId.length === 0) {
    return false;
  }

  const match = CSRF_TOKEN_FORMAT.exec(token);
  if (!match) {
    return false;
  }

  const [, nonce, providedSig] = match;
  if (!nonce || !providedSig) {
    return false;
  }

  const secret = secretOverride ?? authConfig.csrf.getSecret();
  const expectedSig = computeCsrfSignature(sessionId, nonce, secret);

  const providedBuf = Buffer.from(providedSig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Extracts and validates the request Origin (or Referer origin fallback) against trusted origins.
 */
export function resolveRequestOrigin(headers: {
  origin?: string | string[];
  referer?: string | string[];
}): { present: boolean; origin: string | null } {
  const rawOrigin = Array.isArray(headers.origin) ? headers.origin[0] : headers.origin;
  if (typeof rawOrigin === 'string') {
    const trimmed = rawOrigin.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'null') {
      return { present: true, origin: null };
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { present: true, origin: null };
      }
      return { present: true, origin: parsed.origin };
    } catch {
      return { present: true, origin: null };
    }
  }

  const rawReferer = Array.isArray(headers.referer) ? headers.referer[0] : headers.referer;
  if (typeof rawReferer === 'string' && rawReferer.trim().length > 0) {
    try {
      const parsed = new URL(rawReferer.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { present: true, origin: null };
      }
      return { present: true, origin: parsed.origin };
    } catch {
      return { present: true, origin: null };
    }
  }

  return { present: false, origin: null };
}
