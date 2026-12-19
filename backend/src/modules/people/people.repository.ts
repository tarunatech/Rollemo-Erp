import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { employeeProfiles } from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import type { EmploymentStatus } from '../admin/employee.repository.js';

export interface OperationalEmployeeSummaryRecord {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  employmentStatus: EmploymentStatus;
  isActive: boolean;
}

export interface OperationalEmployeeListFilters {
  page: number;
  limit: number;
  search?: string;
  department?: string;
}

export interface PeopleOperationalRepositoryContract {
  listOperationalEmployees(
    filters: OperationalEmployeeListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: OperationalEmployeeSummaryRecord[]; meta: PaginationMeta }>;
}

export function createPeopleOperationalRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): PeopleOperationalRepositoryContract {
  return {
    async listOperationalEmployees(
      filters: OperationalEmployeeListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: OperationalEmployeeSummaryRecord[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions: SQL[] = [
        eq(employeeProfiles.isActive, true),
        eq(employeeProfiles.employmentStatus, 'ACTIVE'),
      ];

      if (filters.department) {
        const deptPattern = `%${escapeIlikePattern(filters.department)}%`;
        conditions.push(ilike(employeeProfiles.department, deptPattern));
      }

      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(employeeProfiles.employeeCode, pattern),
            ilike(employeeProfiles.firstName, pattern),
            ilike(employeeProfiles.lastName, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;

      const [countRow, rows] = await Promise.all([
        executor
          .select({ total: sql<number>`count(*)::int` })
          .from(employeeProfiles)
          .where(whereClause),
        executor
          .select({
            id: employeeProfiles.id,
            employeeCode: employeeProfiles.employeeCode,
            firstName: employeeProfiles.firstName,
            lastName: employeeProfiles.lastName,
            designation: employeeProfiles.designation,
            department: employeeProfiles.department,
            employmentStatus: employeeProfiles.employmentStatus,
            isActive: employeeProfiles.isActive,
          })
          .from(employeeProfiles)
          .where(whereClause)
          .orderBy(asc(employeeProfiles.employeeCode), asc(employeeProfiles.id))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const total = countRow[0]?.total ?? 0;

      return {
        items: rows,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },
  };
}

export const peopleOperationalRepository = createPeopleOperationalRepository();
