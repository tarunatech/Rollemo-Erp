import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  employeeRepository,
  type CreateEmployeeInput,
  type EmployeeListFilters,
  type EmployeeRepositoryContract,
  type UpdateEmployeeInput,
} from './employee.repository.js';
import { userAdminRepository, type UserAdminRepositoryContract } from './userAdmin.repository.js';

export interface EmployeeServiceDependencies {
  employeeRepo?: EmployeeRepositoryContract;
  userRepo?: Pick<UserAdminRepositoryContract, 'findByIdBasic'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createEmployeeService(deps: EmployeeServiceDependencies = {}) {
  const empRepo = deps.employeeRepo ?? employeeRepository;
  const userRepo = deps.userRepo ?? userAdminRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function validateUserLink(
    userId: string | null | undefined,
    excludeEmployeeId?: string,
    tx?: DatabaseTransaction,
  ) {
    if (!userId) return;
    const user = await userRepo.findByIdBasic(userId, tx);
    if (!user) {
      throw ApiError.badRequest('Linked user account does not exist');
    }
    const existingLink = await empRepo.findByUserId(userId, tx);
    if (existingLink && existingLink.id !== excludeEmployeeId) {
      throw ApiError.conflict(
        `User is already linked to employee ${existingLink.employeeCode}`,
      );
    }
  }

  return {
    async listEmployees(filters: EmployeeListFilters) {
      return empRepo.list(filters);
    },

    async getEmployeeById(employeeId: string) {
      const emp = await empRepo.findById(employeeId);
      if (!emp) {
        throw ApiError.notFound('Employee profile not found');
      }
      return emp;
    },

    async createEmployee(input: CreateEmployeeInput, actor: ActorContext) {
      const createdId = await runTx(async (tx) => {
        const existingCode = await empRepo.findByCode(input.employeeCode, tx);
        if (existingCode) {
          throw ApiError.conflict(`Employee code "${input.employeeCode}" already exists`);
        }

        await validateUserLink(input.userId, undefined, tx);

        const created = await empRepo.create(input, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'EMPLOYEE_CREATED',
            module: 'employees',
            entityType: 'employee_profile',
            entityId: created.id,
            updatedValues: created as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created.id;
      });

      return this.getEmployeeById(createdId);
    },

    async updateEmployee(employeeId: string, input: UpdateEmployeeInput, actor: ActorContext) {
      await runTx(async (tx) => {
        const previous = await empRepo.findById(employeeId, tx);
        if (!previous) {
          throw ApiError.notFound('Employee profile not found');
        }

        if (
          input.employeeCode &&
          input.employeeCode.trim().toLowerCase() !== previous.employeeCode.toLowerCase()
        ) {
          const codeConflict = await empRepo.findByCode(input.employeeCode, tx);
          if (codeConflict && codeConflict.id !== employeeId) {
            throw ApiError.conflict(`Employee code "${input.employeeCode}" already exists`);
          }
        }

        if (input.userId !== undefined) {
          await validateUserLink(input.userId, employeeId, tx);
        }

        const updated = await empRepo.update(employeeId, input, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'EMPLOYEE_UPDATED',
            module: 'employees',
            entityType: 'employee_profile',
            entityId: employeeId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });

      return this.getEmployeeById(employeeId);
    },
  };
}

export const employeeService = createEmployeeService();
