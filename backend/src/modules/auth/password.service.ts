import argon2 from 'argon2';
import { authConfig } from '../../config/auth.config.js';
import { ApiError } from '../../utils/ApiError.js';
import type {
  Argon2Params,
  PasswordPolicy,
  PasswordServiceContract,
} from './auth.types.js';

export interface CreatePasswordServiceOptions {
  argon2?: Partial<Argon2Params>;
  policy?: Partial<PasswordPolicy>;
}

/**
 * Password hashing and verification using Argon2id.
 *
 * Rationale for defaults (OWASP Password Storage Cheat Sheet + NIST SP 800-63B):
 * - Argon2id hybrid mode resists both GPU/ASIC and side-channel attacks.
 * - 64 MiB memory (65536 KiB), 3 iterations, 1 lane, 32-byte digest with CSPRNG 16-byte salt.
 * - Minimum 12 characters for internal ERP accounts; maximum 128 characters to prevent
 *   Argon2 hashing CPU/memory DoS on oversized inputs.
 */
export function createPasswordService(
  options: CreatePasswordServiceOptions = {},
): PasswordServiceContract {
  const params: Argon2Params = {
    memoryCost: options.argon2?.memoryCost ?? authConfig.argon2.memoryCost,
    timeCost: options.argon2?.timeCost ?? authConfig.argon2.timeCost,
    parallelism: options.argon2?.parallelism ?? authConfig.argon2.parallelism,
    hashLength: options.argon2?.hashLength ?? authConfig.argon2.hashLength,
  };

  const policy: PasswordPolicy = {
    minLength: options.policy?.minLength ?? authConfig.passwordPolicy.minLength,
    maxLength: options.policy?.maxLength ?? authConfig.passwordPolicy.maxLength,
  };

  function assertValidNewPassword(plainPassword: unknown): asserts plainPassword is string {
    if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
      throw ApiError.badRequest('Password is required');
    }
    if (plainPassword.includes('\0')) {
      throw ApiError.badRequest('Password contains invalid characters');
    }
    if (plainPassword.length < policy.minLength) {
      throw ApiError.badRequest(`Password must be at least ${policy.minLength} characters long`);
    }
    if (plainPassword.length > policy.maxLength) {
      throw ApiError.badRequest(`Password must not exceed ${policy.maxLength} characters`);
    }
  }

  function isValidVerifyInput(plainPassword: unknown, passwordHash: unknown): boolean {
    if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
      return false;
    }
    if (plainPassword.includes('\0') || plainPassword.length > policy.maxLength) {
      return false;
    }
    if (typeof passwordHash !== 'string' || !passwordHash.startsWith('$argon2id$')) {
      return false;
    }
    return true;
  }

  return {
    async hashPassword(plainPassword: string): Promise<string> {
      assertValidNewPassword(plainPassword);
      return argon2.hash(plainPassword, {
        type: argon2.argon2id,
        memoryCost: params.memoryCost,
        timeCost: params.timeCost,
        parallelism: params.parallelism,
        hashLength: params.hashLength,
      });
    },

    async verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean> {
      if (!isValidVerifyInput(plainPassword, passwordHash)) {
        return false;
      }
      try {
        return await argon2.verify(passwordHash, plainPassword);
      } catch {
        // Return false on malformed hashes without exposing internals.
        return false;
      }
    },

    needsRehash(passwordHash: string): boolean {
      if (typeof passwordHash !== 'string' || !passwordHash.startsWith('$argon2id$')) {
        return false;
      }
      try {
        return argon2.needsRehash(passwordHash, {
          memoryCost: params.memoryCost,
          timeCost: params.timeCost,
          parallelism: params.parallelism,
        });
      } catch {
        return false;
      }
    },

    getPolicy(): PasswordPolicy {
      return { ...policy };
    },

    getArgon2Params(): Argon2Params {
      return { ...params };
    },
  };
}

export const passwordService: PasswordServiceContract = new Proxy({} as PasswordServiceContract, {
  get(_target, prop) {
    const instance = createPasswordService();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
