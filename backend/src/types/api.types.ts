export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type UserStatus = 'ACTIVE' | 'DISABLED' | 'LOCKED';
export type SessionStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';

export interface AssignedRoleSummary {
  id: string;
  code: string;
  name: string;
}

/**
 * Configurable RBAC request identity contract (populated by Phase 3 auth middleware).
 * Plant-wise and department-wise authorization scopes are explicitly excluded.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  status: UserStatus;
  employeeProfileId: string | null;
  roles: AssignedRoleSummary[];
  permissions: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      authSessionId?: string;
    }
  }
}
