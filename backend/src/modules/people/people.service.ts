import {
  assertActorHasAnyPermission,
  type PeopleActorContext,
} from './people.authz.js';
import type { PaginationMeta } from '../../types/api.types.js';
import {
  peopleOperationalRepository,
  type OperationalEmployeeListFilters,
  type OperationalEmployeeSummaryRecord,
  type PeopleOperationalRepositoryContract,
} from './people.repository.js';

export function toOperationalEmployeeAllowlist(
  row: OperationalEmployeeSummaryRecord,
): OperationalEmployeeSummaryRecord {
  return {
    id: row.id,
    employeeCode: row.employeeCode,
    firstName: row.firstName,
    lastName: row.lastName,
    designation: row.designation,
    department: row.department,
    employmentStatus: row.employmentStatus,
    isActive: row.isActive,
  };
}

export interface PeopleServiceDependencies {
  operationalRepo?: PeopleOperationalRepositoryContract;
}

export function createPeopleService(deps: PeopleServiceDependencies = {}) {
  const operationalRepo = deps.operationalRepo ?? peopleOperationalRepository;

  return {
    async listOperationalEmployees(
      filters: OperationalEmployeeListFilters,
      actor?: PeopleActorContext,
    ): Promise<{ items: OperationalEmployeeSummaryRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.operational_directory.read'],
        'Operational employee lookup requires people.operational_directory.read permission',
      );
      const result = await operationalRepo.listOperationalEmployees(filters);
      return {
        items: result.items.map(toOperationalEmployeeAllowlist),
        meta: result.meta,
      };
    },
  };
}

export const peopleService = createPeopleService();
