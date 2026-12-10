import type { UserStatus } from '../types/api.types.js';

export interface PermissionEntry {
  key: string;
  isActive: boolean;
}

export interface RolePermissionAssignment {
  roleId: string;
  roleCode: string;
  roleIsActive: boolean;
  permissions: readonly PermissionEntry[];
}

export interface EffectivePermissionInput {
  userStatus: UserStatus;
  assignedRoles: readonly RolePermissionAssignment[];
}

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|hash|token|secret|cookie|authorization|jwt|credential|connection[-_]?string|database[-_]?url|api[-_]?key/i;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function buildPermissionKey(module: string, resource: string, action: string): string {
  return `${module.trim().toLowerCase()}.${resource.trim().toLowerCase()}.${action.trim().toLowerCase()}`;
}

/**
 * Resolves effective permissions as the deduplicated union of active permissions
 * across all active roles assigned to an ACTIVE user.
 */
export function resolveEffectivePermissions(input: EffectivePermissionInput): string[] {
  if (input.userStatus !== 'ACTIVE') {
    return [];
  }

  const effective = new Set<string>();
  for (const role of input.assignedRoles) {
    if (!role.roleIsActive) {
      continue;
    }
    for (const permission of role.permissions) {
      if (permission.isActive) {
        effective.add(permission.key);
      }
    }
  }

  return Array.from(effective).sort();
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    const maskedUri = value.replace(/postgres(?:ql)?:\/\/[^\s@]+@/gi, 'postgresql://[REDACTED]@');
    return maskedUri.length > 500 ? `${maskedUri.slice(0, 500)}...[TRUNCATED]` : maskedUri;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Strips credentials, tokens, cookies, and oversized payloads before persisting
 * security event metadata to JSONB.
 */
export function sanitizeSecurityEventMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }
  return sanitizeValue(metadata, 0) as Record<string, unknown>;
}
