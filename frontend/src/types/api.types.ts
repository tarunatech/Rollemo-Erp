export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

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

export interface ListQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  fields?: string[];
}

export type UserStatus = 'ACTIVE' | 'DISABLED' | 'LOCKED';
export type SessionStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';

export interface AssignedRoleSummary {
  id: string;
  code: string;
  name: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  status: UserStatus;
  employeeProfileId: string | null;
  roles: AssignedRoleSummary[];
  permissions: string[];
}

export interface AuthTokenResponse {
  accessToken: string;
  expiresInSeconds: number;
  csrfToken: string;
  user: AuthenticatedUser;
}

export interface SessionSummary {
  id: string;
  status: SessionStatus;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}
