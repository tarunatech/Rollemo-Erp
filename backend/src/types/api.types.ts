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

export type UserRole =
  | 'ADMIN'
  | 'PRODUCTION_MANAGER'
  | 'QUALITY_HEAD'
  | 'SALES_DIRECTOR'
  | 'OPERATOR';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  plantCode?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
