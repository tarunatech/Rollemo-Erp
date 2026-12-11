import { and, desc, eq, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { employeeProfiles, users } from '../../database/schema/index.js';
import type { PaginationMeta, UserStatus } from '../../types/api.types.js';

export type EmploymentStatus = 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE' | 'TERMINATED';

export interface EmployeeListFilters {
  page: number;
  limit: number;
  search?: string;
  department?: string;
  employmentStatus?: EmploymentStatus;
  linkedOnly?: boolean;
}

export interface EmployeeProfileRecord {
  id: string;
  userId: string | null;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  phone: string | null;
  email: string | null;
  employmentStatus: EmploymentStatus;
  isActive: boolean;
  joinedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  linkedUser?: {
    id: string;
    email: string;
    status: UserStatus;
  } | null;
}

export interface CreateEmployeeInput {
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation?: string | null;
  department?: string | null;
  phone?: string | null;
  email?: string | null;
  employmentStatus?: EmploymentStatus;
  joinedAt?: Date | null;
  userId?: string | null;
}

export interface UpdateEmployeeInput {
  employeeCode?: string;
  firstName?: string;
  lastName?: string;
  designation?: string | null;
  department?: string | null;
  phone?: string | null;
  email?: string | null;
  employmentStatus?: EmploymentStatus;
  joinedAt?: Date | null;
  userId?: string | null;
}

export interface EmployeeRepositoryContract {
  list(
    filters: EmployeeListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: EmployeeProfileRecord[]; meta: PaginationMeta }>;
  findById(employeeId: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null>;
  findByCode(employeeCode: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null>;
  findByUserId(userId: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null>;
  create(input: CreateEmployeeInput, tx: DbExecutor): Promise<EmployeeProfileRecord>;
  update(
    employeeId: string,
    input: UpdateEmployeeInput,
    tx: DbExecutor,
  ): Promise<EmployeeProfileRecord | null>;
}

export function createEmployeeRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): EmployeeRepositoryContract {
  return {
    async list(
      filters: EmployeeListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: EmployeeProfileRecord[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [];

      if (filters.department) {
        conditions.push(ilike(employeeProfiles.department, filters.department));
      }
      if (filters.employmentStatus) {
        conditions.push(eq(employeeProfiles.employmentStatus, filters.employmentStatus));
      }
      if (filters.linkedOnly === true) {
        conditions.push(isNotNull(employeeProfiles.userId));
      } else if (filters.linkedOnly === false) {
        conditions.push(isNull(employeeProfiles.userId));
      }
      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          or(
            ilike(employeeProfiles.employeeCode, pattern),
            ilike(employeeProfiles.firstName, pattern),
            ilike(employeeProfiles.lastName, pattern),
            ilike(employeeProfiles.department, pattern),
            ilike(employeeProfiles.designation, pattern),
            ilike(employeeProfiles.email, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(employeeProfiles)
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const rows = await executor
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          phone: employeeProfiles.phone,
          email: employeeProfiles.email,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
          joinedAt: employeeProfiles.joinedAt,
          createdAt: employeeProfiles.createdAt,
          updatedAt: employeeProfiles.updatedAt,
          linkedUserEmail: users.email,
          linkedUserStatus: users.status,
        })
        .from(employeeProfiles)
        .leftJoin(users, eq(users.id, employeeProfiles.userId))
        .where(whereClause)
        .orderBy(desc(employeeProfiles.createdAt))
        .limit(filters.limit)
        .offset(offset);

      const items: EmployeeProfileRecord[] = rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        employeeCode: r.employeeCode,
        firstName: r.firstName,
        lastName: r.lastName,
        designation: r.designation,
        department: r.department,
        phone: r.phone,
        email: r.email,
        employmentStatus: r.employmentStatus,
        isActive: r.isActive,
        joinedAt: r.joinedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        linkedUser:
          r.userId && r.linkedUserEmail && r.linkedUserStatus
            ? {
                id: r.userId,
                email: r.linkedUserEmail,
                status: r.linkedUserStatus,
              }
            : null,
      }));

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findById(employeeId: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null> {
      const executor = tx ?? getExecutor();
      const [r] = await executor
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          phone: employeeProfiles.phone,
          email: employeeProfiles.email,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
          joinedAt: employeeProfiles.joinedAt,
          createdAt: employeeProfiles.createdAt,
          updatedAt: employeeProfiles.updatedAt,
          linkedUserEmail: users.email,
          linkedUserStatus: users.status,
        })
        .from(employeeProfiles)
        .leftJoin(users, eq(users.id, employeeProfiles.userId))
        .where(eq(employeeProfiles.id, employeeId))
        .limit(1);

      if (!r) return null;
      return {
        id: r.id,
        userId: r.userId,
        employeeCode: r.employeeCode,
        firstName: r.firstName,
        lastName: r.lastName,
        designation: r.designation,
        department: r.department,
        phone: r.phone,
        email: r.email,
        employmentStatus: r.employmentStatus,
        isActive: r.isActive,
        joinedAt: r.joinedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        linkedUser:
          r.userId && r.linkedUserEmail && r.linkedUserStatus
            ? {
                id: r.userId,
                email: r.linkedUserEmail,
                status: r.linkedUserStatus,
              }
            : null,
      };
    },

    async findByCode(employeeCode: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null> {
      const executor = tx ?? getExecutor();
      const normalized = employeeCode.trim().toLowerCase();
      const [row] = await executor
        .select()
        .from(employeeProfiles)
        .where(sql`lower(${employeeProfiles.employeeCode}) = ${normalized}`)
        .limit(1);
      return row ?? null;
    },

    async findByUserId(userId: string, tx?: DbExecutor): Promise<EmployeeProfileRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(employeeProfiles)
        .where(eq(employeeProfiles.userId, userId))
        .limit(1);
      return row ?? null;
    },

    async create(input: CreateEmployeeInput, tx: DbExecutor): Promise<EmployeeProfileRecord> {
      const status = input.employmentStatus ?? 'ACTIVE';
      const [inserted] = await tx
        .insert(employeeProfiles)
        .values({
          userId: input.userId ?? null,
          employeeCode: input.employeeCode.trim().toUpperCase(),
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          designation: input.designation ?? null,
          department: input.department ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
          employmentStatus: status,
          isActive: status === 'ACTIVE',
          joinedAt: input.joinedAt ?? null,
        })
        .returning();
      return inserted;
    },

    async update(
      employeeId: string,
      input: UpdateEmployeeInput,
      tx: DbExecutor,
    ): Promise<EmployeeProfileRecord | null> {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (input.employeeCode !== undefined) {
        updates.employeeCode = input.employeeCode.trim().toUpperCase();
      }
      if (input.firstName !== undefined) updates.firstName = input.firstName.trim();
      if (input.lastName !== undefined) updates.lastName = input.lastName.trim();
      if (input.designation !== undefined) updates.designation = input.designation;
      if (input.department !== undefined) updates.department = input.department;
      if (input.phone !== undefined) updates.phone = input.phone;
      if (input.email !== undefined) updates.email = input.email;
      if (input.joinedAt !== undefined) updates.joinedAt = input.joinedAt;
      if (input.userId !== undefined) updates.userId = input.userId;
      if (input.employmentStatus !== undefined) {
        updates.employmentStatus = input.employmentStatus;
        updates.isActive = input.employmentStatus === 'ACTIVE';
      }

      const [updated] = await tx
        .update(employeeProfiles)
        .set(updates)
        .where(eq(employeeProfiles.id, employeeId))
        .returning();
      return updated ?? null;
    },
  };
}

export const employeeRepository = createEmployeeRepository();
