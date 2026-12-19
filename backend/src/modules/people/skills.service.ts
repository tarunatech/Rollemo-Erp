import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  buildSafeContentDisposition,
  getDefaultLocalStorageProvider,
} from '../documents/index.js';
import type { StorageProvider, StorageProviderName } from '../documents/storage/storageProvider.js';
import type { StreamedUploadResult } from '../documents/uploadStream.service.js';
import { assertActorHasAnyPermission, type PeopleActorContext } from './people.authz.js';
import { getLocalIsoDateInTimezone } from './shifts.time.js';
import { skillRepository, type SkillRepositoryContract } from './skills.repository.js';
import type { EmployeeSummaryRef } from './shiftAssignments.types.js';
import type {
  EmployeeSkillDocumentKind,
  EmployeeSkillDocumentRecord,
  EmployeeSkillRecord,
  MissingSkillEmployeeEntry,
  SkillCategoryRecord,
  SkillDefinitionRecord,
  SkillMatrixResult,
  SkillProficiencyScaleRecord,
} from './skills.types.js';
import {
  createEmployeeSkillBodySchema,
  createProficiencyScaleBodySchema,
  createSkillCategoryBodySchema,
  createSkillDefinitionBodySchema,
  deactivateWithReasonBodySchema,
  expiringSkillsQuerySchema,
  listEmployeeSkillsQuerySchema,
  listSkillCategoriesQuerySchema,
  listSkillDefinitionsQuerySchema,
  missingSkillsQuerySchema,
  renewEmployeeSkillBodySchema,
  revokeEmployeeSkillBodySchema,
  skillMatrixQuerySchema,
  submitEmployeeSkillBodySchema,
  updateEmployeeSkillBodySchema,
  updateProficiencyScaleBodySchema,
  updateSkillCategoryBodySchema,
  updateSkillDefinitionBodySchema,
  verifyEmployeeSkillBodySchema,
  type CreateEmployeeSkillInput,
  type CreateProficiencyScaleInput,
  type CreateSkillCategoryInput,
  type CreateSkillDefinitionInput,
  type DeactivateWithReasonInput,
  type ExpiringSkillsQuery,
  type ListEmployeeSkillsQuery,
  type ListSkillCategoriesQuery,
  type ListSkillDefinitionsQuery,
  type MissingSkillsQuery,
  type RenewEmployeeSkillInput,
  type RevokeEmployeeSkillInput,
  type SkillMatrixQuery,
  type SubmitEmployeeSkillInput,
  type UpdateEmployeeSkillInput,
  type UpdateProficiencyScaleInput,
  type UpdateSkillCategoryInput,
  type UpdateSkillDefinitionInput,
  type VerifyEmployeeSkillInput,
} from './skills.validation.js';

function parseServiceInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function findPgCauseField(err: unknown, key: 'code' | 'constraint'): string | undefined {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
    if (key in current) {
      const val = (current as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.length > 0) return val;
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return undefined;
}

function mapPgSkillError(err: unknown, context: string): never {
  const code = findPgCauseField(err, 'code');
  if (code === '23505') {
    throw ApiError.conflict(`Conflict detected during ${context}: duplicate active record`);
  }
  if (code === '23514') {
    throw ApiError.conflict(
      err instanceof Error ? err.message : `Constraint violation during ${context}`,
    );
  }
  throw err;
}

export interface SkillServiceDependencies {
  skillRepo?: SkillRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  defaultStorageProvider?: StorageProvider;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createSkillService(deps: SkillServiceDependencies = {}) {
  const repo = deps.skillRepo ?? skillRepository;
  const audit = deps.auditService ?? auditLogService;
  const defaultStorage = deps.defaultStorageProvider ?? null;
  const resolveDefaultStorage = () => defaultStorage ?? getDefaultLocalStorageProvider();
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  function resolveStorageProvider(name: string): StorageProvider {
    if (deps.storageProviders && deps.storageProviders[name as StorageProviderName]) {
      return deps.storageProviders[name as StorageProviderName]!;
    }
    if (name === 'local') {
      return resolveDefaultStorage();
    }
    throw new ApiError(500, `Document storage provider "${name}" is not configured`, 'INTERNAL_ERROR');
  }

  async function resolveTodayIsoStrict(tx?: DatabaseTransaction): Promise<string> {
    const orgTz = await repo.getOrganizationTimezone(tx);
    if (!orgTz) {
      throw ApiError.conflict(
        'Organization timezone is not configured; skill expiry evaluation requires an explicit organization timezone',
      );
    }
    return getLocalIsoDateInTimezone(nowFn(), orgTz);
  }

  return {
    getUploadStorageProvider(): StorageProvider {
      return resolveDefaultStorage();
    },

    // Categories
    async listCategories(
      rawFilters: Partial<ListSkillCategoriesQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: SkillCategoryRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Viewing skill categories requires people.skills.read permission',
      );
      const filters = parseServiceInput(listSkillCategoriesQuerySchema, rawFilters);
      return repo.listCategories(filters);
    },

    async createCategory(
      rawInput: CreateSkillCategoryInput,
      actor: PeopleActorContext,
    ): Promise<SkillCategoryRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Creating skill categories requires people.skills.manage permission',
      );
      const input = parseServiceInput(createSkillCategoryBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const dup = await repo.findCategoryByCode(input.categoryCode, tx);
          if (dup) {
            throw ApiError.conflict(`Skill category code "${input.categoryCode}" already exists`);
          }
          const created = await repo.createCategory(
            {
              categoryCode: input.categoryCode,
              categoryName: input.categoryName,
              description: input.description ?? null,
              displayOrder: input.displayOrder,
              createdBy: actor.userId,
            },
            tx,
          );
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SKILL_CATEGORY_CREATED',
              module: 'people',
              entityType: 'skill_category',
              entityId: created.id,
              updatedValues: {
                categoryCode: created.categoryCode,
                categoryName: created.categoryName,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'skill category creation');
      }
    },

    async updateCategory(
      categoryId: string,
      rawInput: UpdateSkillCategoryInput,
      actor: PeopleActorContext,
    ): Promise<SkillCategoryRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Updating skill categories requires people.skills.manage permission',
      );
      const input = parseServiceInput(updateSkillCategoryBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        const locked = await repo.lockCategoryByIdForUpdate(categoryId, tx);
        if (!locked) throw ApiError.notFound('Skill category not found');
        if (!locked.isActive) {
          throw ApiError.conflict(`Skill category "${locked.categoryCode}" is inactive`);
        }
        const updated = await repo.updateCategory(
          categoryId,
          {
            ...(input.categoryName !== undefined ? { categoryName: input.categoryName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SKILL_CATEGORY_UPDATED',
            module: 'people',
            entityType: 'skill_category',
            entityId: categoryId,
            previousValues: { categoryName: locked.categoryName, displayOrder: locked.displayOrder },
            updatedValues: {
              categoryName: updated.categoryName,
              displayOrder: updated.displayOrder,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return updated;
      });
    },

    async deactivateCategory(
      categoryId: string,
      rawInput: DeactivateWithReasonInput,
      actor: PeopleActorContext,
    ): Promise<SkillCategoryRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Deactivating skill categories requires people.skills.manage permission',
      );
      const input = parseServiceInput(deactivateWithReasonBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        const locked = await repo.lockCategoryByIdForUpdate(categoryId, tx);
        if (!locked) throw ApiError.notFound('Skill category not found');
        if (!locked.isActive) {
          throw ApiError.conflict(`Skill category "${locked.categoryCode}" is already inactive`);
        }
        const updated = await repo.deactivateCategory(
          categoryId,
          { reason: input.reason, deactivatedBy: actor.userId, deactivatedAt: now },
          tx,
        );
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SKILL_CATEGORY_DEACTIVATED',
            module: 'people',
            entityType: 'skill_category',
            entityId: categoryId,
            previousValues: { isActive: true },
            updatedValues: { isActive: false, reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return updated;
      });
    },

    // Proficiency Scales
    async listProficiencyScales(
      actor?: PeopleActorContext,
    ): Promise<SkillProficiencyScaleRecord[]> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Viewing proficiency scales requires people.skills.read permission',
      );
      return repo.listProficiencyScales();
    },

    async createProficiencyScale(
      rawInput: CreateProficiencyScaleInput,
      actor: PeopleActorContext,
    ): Promise<SkillProficiencyScaleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Creating proficiency scales requires people.skills.manage permission',
      );
      const input = parseServiceInput(createProficiencyScaleBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const dup = await repo.findScaleByCode(input.scaleCode, tx);
          if (dup) {
            throw ApiError.conflict(`Proficiency scale code "${input.scaleCode}" already exists`);
          }
          if (input.isDefault) {
            const def = await repo.findActiveDefaultScale(tx);
            if (def) {
              throw ApiError.conflict(
                `An active default proficiency scale ("${def.scaleCode}") already exists`,
              );
            }
          }
          const created = await repo.createProficiencyScale(
            {
              scaleCode: input.scaleCode,
              scaleName: input.scaleName,
              description: input.description ?? null,
              isDefault: input.isDefault,
              createdBy: actor.userId,
              levels: input.levels.map((l) => ({
                levelRank: l.levelRank,
                levelCode: l.levelCode,
                levelName: l.levelName,
                description: l.description ?? null,
              })),
            },
            tx,
          );
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SKILL_PROFICIENCY_SCALE_CREATED',
              module: 'people',
              entityType: 'skill_proficiency_scale',
              entityId: created.id,
              updatedValues: {
                scaleCode: created.scaleCode,
                scaleName: created.scaleName,
                levelCount: created.levels.length,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'proficiency scale creation');
      }
    },

    async updateProficiencyScale(
      scaleId: string,
      rawInput: UpdateProficiencyScaleInput,
      actor: PeopleActorContext,
    ): Promise<SkillProficiencyScaleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Updating proficiency scales requires people.skills.manage permission',
      );
      const input = parseServiceInput(updateProficiencyScaleBodySchema, rawInput);
      const now = nowFn();
      try {
        await runTx(async (tx) => {
          const locked = await repo.lockScaleByIdForUpdate(scaleId, tx);
          if (!locked) throw ApiError.notFound('Proficiency scale not found');
          if (!locked.isActive) {
            throw ApiError.conflict(`Proficiency scale "${locked.scaleCode}" is inactive`);
          }
          if (input.isDefault === true && !locked.isDefault) {
            const def = await repo.findActiveDefaultScale(tx);
            if (def && def.id !== locked.id) {
              throw ApiError.conflict(
                `An active default proficiency scale ("${def.scaleCode}") already exists`,
              );
            }
          }
          await repo.updateProficiencyScale(
            scaleId,
            {
              ...(input.scaleName !== undefined ? { scaleName: input.scaleName } : {}),
              ...(input.description !== undefined ? { description: input.description } : {}),
              ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SKILL_PROFICIENCY_SCALE_UPDATED',
              module: 'people',
              entityType: 'skill_proficiency_scale',
              entityId: scaleId,
              previousValues: { scaleName: locked.scaleName, isDefault: locked.isDefault },
              updatedValues: {
                scaleName: input.scaleName ?? locked.scaleName,
                isDefault: input.isDefault ?? locked.isDefault,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });
        return (await repo.findScaleById(scaleId))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'proficiency scale update');
      }
    },

    // Skill Master Definitions
    async listSkillDefinitions(
      rawFilters: Partial<ListSkillDefinitionsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: SkillDefinitionRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Viewing skill definitions requires people.skills.read permission',
      );
      const filters = parseServiceInput(listSkillDefinitionsQuerySchema, rawFilters);
      return repo.listSkillDefinitions(filters);
    },

    async getSkillDefinitionById(
      skillId: string,
      actor?: PeopleActorContext,
    ): Promise<SkillDefinitionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Viewing skill definition requires people.skills.read permission',
      );
      const detail = await repo.findSkillById(skillId);
      if (!detail) throw ApiError.notFound('Skill definition not found');
      return detail;
    },

    async createSkillDefinition(
      rawInput: CreateSkillDefinitionInput,
      actor: PeopleActorContext,
    ): Promise<SkillDefinitionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Creating skill definitions requires people.skills.manage permission',
      );
      const input = parseServiceInput(createSkillDefinitionBodySchema, rawInput);
      try {
        const skillId = await runTx(async (tx) => {
          const dup = await repo.findSkillByCode(input.skillCode, tx);
          if (dup) throw ApiError.conflict(`Skill code "${input.skillCode}" already exists`);

          const cat = await repo.findCategoryById(input.categoryId, tx);
          if (!cat || !cat.isActive) {
            throw ApiError.conflict('Referenced skill category is missing or inactive');
          }
          const scale = await repo.findScaleById(input.proficiencyScaleId, tx);
          if (!scale || !scale.isActive) {
            throw ApiError.conflict('Referenced proficiency scale is missing or inactive');
          }

          const created = await repo.createSkillDefinition(
            {
              categoryId: cat.id,
              proficiencyScaleId: scale.id,
              skillCode: input.skillCode,
              skillName: input.skillName,
              description: input.description ?? null,
              requiresVerification: input.requiresVerification,
              requiresExpiry: input.requiresExpiry,
              defaultValidityDays: input.defaultValidityDays ?? null,
              requiresEvidence: input.requiresEvidence,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SKILL_DEFINITION_CREATED',
              module: 'people',
              entityType: 'skill_definition',
              entityId: created.id,
              updatedValues: {
                skillCode: created.skillCode,
                skillName: created.skillName,
                categoryId: created.categoryId,
                proficiencyScaleId: created.proficiencyScaleId,
                requiresVerification: created.requiresVerification,
                requiresExpiry: created.requiresExpiry,
                requiresEvidence: created.requiresEvidence,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created.id;
        });

        return (await repo.findSkillById(skillId))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'skill definition creation');
      }
    },

    async updateSkillDefinition(
      skillId: string,
      rawInput: UpdateSkillDefinitionInput,
      actor: PeopleActorContext,
    ): Promise<SkillDefinitionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Updating skill definitions requires people.skills.manage permission',
      );
      const input = parseServiceInput(updateSkillDefinitionBodySchema, rawInput);
      const now = nowFn();
      await runTx(async (tx) => {
        const locked = await repo.lockSkillByIdForUpdate(skillId, tx);
        if (!locked) throw ApiError.notFound('Skill definition not found');
        if (!locked.isActive) {
          throw ApiError.conflict(`Skill "${locked.skillCode}" is inactive; reactivate it first`);
        }
        if (input.categoryId) {
          const cat = await repo.findCategoryById(input.categoryId, tx);
          if (!cat || !cat.isActive) {
            throw ApiError.conflict('Target skill category is missing or inactive');
          }
        }
        await repo.updateSkillDefinition(
          skillId,
          {
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.skillName !== undefined ? { skillName: input.skillName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.requiresVerification !== undefined
              ? { requiresVerification: input.requiresVerification }
              : {}),
            ...(input.requiresExpiry !== undefined ? { requiresExpiry: input.requiresExpiry } : {}),
            ...(input.defaultValidityDays !== undefined
              ? { defaultValidityDays: input.defaultValidityDays }
              : {}),
            ...(input.requiresEvidence !== undefined
              ? { requiresEvidence: input.requiresEvidence }
              : {}),
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SKILL_DEFINITION_UPDATED',
            module: 'people',
            entityType: 'skill_definition',
            entityId: skillId,
            previousValues: {
              skillName: locked.skillName,
              requiresVerification: locked.requiresVerification,
              requiresExpiry: locked.requiresExpiry,
              requiresEvidence: locked.requiresEvidence,
            },
            updatedValues: {
              skillName: input.skillName ?? locked.skillName,
              requiresVerification: input.requiresVerification ?? locked.requiresVerification,
              requiresExpiry: input.requiresExpiry ?? locked.requiresExpiry,
              requiresEvidence: input.requiresEvidence ?? locked.requiresEvidence,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });
      return (await repo.findSkillById(skillId))!;
    },

    async activateSkillDefinition(
      skillId: string,
      actor: PeopleActorContext,
    ): Promise<SkillDefinitionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Activating skill definitions requires people.skills.manage permission',
      );
      const now = nowFn();
      await runTx(async (tx) => {
        const locked = await repo.lockSkillByIdForUpdate(skillId, tx);
        if (!locked) throw ApiError.notFound('Skill definition not found');
        if (locked.isActive) throw ApiError.conflict(`Skill "${locked.skillCode}" is already active`);
        await repo.setSkillDefinitionActiveState(
          skillId,
          {
            isActive: true,
            deactivatedAt: null,
            deactivatedBy: null,
            deactivationReason: null,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SKILL_DEFINITION_ACTIVATED',
            module: 'people',
            entityType: 'skill_definition',
            entityId: skillId,
            previousValues: { isActive: false },
            updatedValues: { isActive: true },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });
      return (await repo.findSkillById(skillId))!;
    },

    async deactivateSkillDefinition(
      skillId: string,
      rawInput: DeactivateWithReasonInput,
      actor: PeopleActorContext,
    ): Promise<SkillDefinitionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Deactivating skill definitions requires people.skills.manage permission',
      );
      const input = parseServiceInput(deactivateWithReasonBodySchema, rawInput);
      const now = nowFn();
      await runTx(async (tx) => {
        const locked = await repo.lockSkillByIdForUpdate(skillId, tx);
        if (!locked) throw ApiError.notFound('Skill definition not found');
        if (!locked.isActive) {
          throw ApiError.conflict(`Skill "${locked.skillCode}" is already inactive`);
        }
        await repo.setSkillDefinitionActiveState(
          skillId,
          {
            isActive: false,
            deactivatedAt: now,
            deactivatedBy: actor.userId,
            deactivationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SKILL_DEFINITION_DEACTIVATED',
            module: 'people',
            entityType: 'skill_definition',
            entityId: skillId,
            previousValues: { isActive: true },
            updatedValues: { isActive: false, reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });
      return (await repo.findSkillById(skillId))!;
    },

    // Employee Skills Lifecycle
    async listEmployeeSkills(
      rawFilters: Partial<ListEmployeeSkillsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: EmployeeSkillRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify'],
        'Viewing employee skill records requires people.skills.read permission',
      );
      const filters = parseServiceInput(listEmployeeSkillsQuerySchema, rawFilters);
      const todayIso = await resolveTodayIsoStrict();
      return repo.listEmployeeSkills(filters, todayIso);
    },

    async listMySkills(
      rawFilters: Partial<ListEmployeeSkillsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ employee: EmployeeSummaryRef | null; items: EmployeeSkillRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.read_self'],
        'Viewing your skill records requires people.skills.read_self permission',
      );
      const emp = await repo.findEmployeeByUserId(actor!.userId);
      if (!emp) {
        return {
          employee: null,
          items: [],
          meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
        };
      }
      const filters = parseServiceInput(listEmployeeSkillsQuerySchema, {
        ...rawFilters,
        employeeId: emp.id,
      });
      const todayIso = await resolveTodayIsoStrict();
      const res = await repo.listEmployeeSkills(filters, todayIso);
      return { employee: emp, ...res };
    },

    async getEmployeeSkillById(
      recordId: string,
      actor?: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      const permSet = await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Viewing employee skill record requires people.skills.read permission',
      );
      const todayIso = await resolveTodayIsoStrict();
      const rec = await repo.findEmployeeSkillById(recordId, todayIso);
      if (!rec) throw ApiError.notFound('Employee skill record not found');

      if (!permSet.has('people.skills.read') && !permSet.has('people.skills.verify')) {
        const ownEmp = await repo.findEmployeeByUserId(actor!.userId);
        if (!ownEmp || ownEmp.id !== rec.employeeId) {
          throw ApiError.forbidden('You can only view your own skill records');
        }
      }
      return rec;
    },

    async addEmployeeSkill(
      rawInput: CreateEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Adding employee skill records requires people.skills.manage permission',
      );
      const input = parseServiceInput(createEmployeeSkillBodySchema, rawInput);
      try {
        const recordId = await runTx(async (tx) => {
          const emp = await repo.findEmployeeById(input.employeeId, tx);
          if (!emp) throw ApiError.notFound('Employee profile not found');
          if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
            throw ApiError.conflict(
              `Employee "${emp.employeeCode}" cannot receive new skills in status ${emp.employmentStatus}`,
            );
          }

          const skill = await repo.findSkillById(input.skillId, tx);
          if (!skill) throw ApiError.notFound('Skill definition not found');
          if (!skill.isActive) {
            throw ApiError.conflict(`Skill "${skill.skillCode}" is inactive`);
          }

          const level = await repo.findProficiencyLevelById(input.proficiencyLevelId, tx);
          if (!level || !level.isActive || level.scaleId !== skill.proficiencyScaleId) {
            throw ApiError.badRequest(
              `Proficiency level does not belong to skill "${skill.skillCode}" configured scale`,
            );
          }

          const existingOpen = await repo.findOpenRecordForEmployeeAndSkill(
            emp.id,
            skill.id,
            tx,
          );
          if (existingOpen) {
            throw ApiError.conflict(
              `Employee "${emp.employeeCode}" already has an open/active record (${existingOpen.status}) for skill "${skill.skillCode}". Use renewal or revocation instead.`,
            );
          }

          const created = await repo.createEmployeeSkill(
            {
              employeeId: emp.id,
              skillId: skill.id,
              proficiencyLevelId: level.id,
              assessmentDate: input.assessmentDate,
              expiryDate: input.expiryDate ?? null,
              competencyNotes: input.competencyNotes ?? null,
              supersedesRecordId: null,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_CREATED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: created.id,
              updatedValues: {
                employeeId: emp.id,
                skillId: skill.id,
                proficiencyLevelId: level.id,
                assessmentDate: created.assessmentDate,
                expiryDate: created.expiryDate,
                status: 'DRAFT',
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created.id;
        });

        const todayIso = await resolveTodayIsoStrict();
        return (await repo.findEmployeeSkillById(recordId, todayIso))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill creation');
      }
    },

    async updateEmployeeSkillDraft(
      recordId: string,
      rawInput: UpdateEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Updating employee skill records requires people.skills.manage permission',
      );
      const input = parseServiceInput(updateEmployeeSkillBodySchema, rawInput);
      const now = nowFn();

      try {
        await runTx(async (tx) => {
          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (locked.status !== 'DRAFT') {
            throw ApiError.conflict(
              `Only DRAFT employee skill records can be edited (current status: ${locked.status})`,
            );
          }

          const skill = await repo.findSkillById(locked.skillId, tx);
          if (!skill) throw ApiError.notFound('Skill definition not found');

          if (input.proficiencyLevelId) {
            const level = await repo.findProficiencyLevelById(input.proficiencyLevelId, tx);
            if (!level || !level.isActive || level.scaleId !== skill.proficiencyScaleId) {
              throw ApiError.badRequest(
                `Proficiency level does not belong to skill "${skill.skillCode}" configured scale`,
              );
            }
          }

          const nextAssessment = input.assessmentDate ?? locked.assessmentDate;
          const nextExpiry = input.expiryDate !== undefined ? input.expiryDate : locked.expiryDate;
          if (nextExpiry && nextExpiry < nextAssessment) {
            throw ApiError.badRequest('expiryDate cannot be earlier than assessmentDate');
          }

          await repo.updateEmployeeSkillDraft(
            recordId,
            {
              ...(input.proficiencyLevelId !== undefined
                ? { proficiencyLevelId: input.proficiencyLevelId }
                : {}),
              ...(input.assessmentDate !== undefined
                ? { assessmentDate: input.assessmentDate }
                : {}),
              ...(input.expiryDate !== undefined ? { expiryDate: input.expiryDate } : {}),
              ...(input.competencyNotes !== undefined
                ? { competencyNotes: input.competencyNotes }
                : {}),
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_UPDATED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: recordId,
              previousValues: {
                proficiencyLevelId: locked.proficiencyLevelId,
                assessmentDate: locked.assessmentDate,
                expiryDate: locked.expiryDate,
              },
              updatedValues: {
                proficiencyLevelId: input.proficiencyLevelId ?? locked.proficiencyLevelId,
                assessmentDate: nextAssessment,
                expiryDate: nextExpiry,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });

        const todayIso = await resolveTodayIsoStrict();
        return (await repo.findEmployeeSkillById(recordId, todayIso))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill update');
      }
    },

    async submitEmployeeSkill(
      recordId: string,
      rawInput: SubmitEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Submitting employee skills requires people.skills.manage permission',
      );
      const input = parseServiceInput(submitEmployeeSkillBodySchema, rawInput ?? {});
      const now = nowFn();

      try {
        await runTx(async (tx) => {
          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (locked.status !== 'DRAFT') {
            throw ApiError.conflict(
              `Only DRAFT skill records can be submitted (current status: ${locked.status})`,
            );
          }

          const skill = await repo.findSkillById(locked.skillId, tx);
          if (!skill) throw ApiError.notFound('Skill definition not found');
          if (skill.requiresExpiry && !locked.expiryDate) {
            throw ApiError.conflict(
              `Skill "${skill.skillCode}" requires an expiryDate before submission for verification`,
            );
          }
          if (skill.requiresEvidence) {
            const docCount = await repo.countActiveDocumentsForRecord(recordId, tx);
            if (docCount < 1) {
              throw ApiError.conflict(
                `Skill "${skill.skillCode}" requires uploaded evidence before submission for verification`,
              );
            }
          }

          await repo.submitEmployeeSkill(
            recordId,
            {
              submittedBy: actor.userId,
              submittedAt: now,
              submissionNotes: input.submissionNotes ?? null,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_SUBMITTED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: recordId,
              previousValues: { status: 'DRAFT' },
              updatedValues: {
                status: 'PENDING_VERIFICATION',
                submissionNotes: input.submissionNotes ?? null,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });

        const todayIso = await resolveTodayIsoStrict();
        return (await repo.findEmployeeSkillById(recordId, todayIso))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill submission');
      }
    },

    async verifyEmployeeSkill(
      recordId: string,
      rawInput: VerifyEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.verify'],
        'Verifying employee skills requires people.skills.verify permission',
      );
      const input = parseServiceInput(verifyEmployeeSkillBodySchema, rawInput);
      const now = nowFn();

      try {
        await runTx(async (tx) => {
          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (locked.status !== 'PENDING_VERIFICATION') {
            throw ApiError.conflict(
              `Skill record must be PENDING_VERIFICATION to verify/reject (current status: ${locked.status})`,
            );
          }

          const emp = await repo.findEmployeeById(locked.employeeId, tx);
          if (!emp) throw ApiError.notFound('Employee profile not found');

          if (
            (emp.userId && emp.userId === actor.userId) ||
            locked.createdBy === actor.userId ||
            locked.submittedBy === actor.userId
          ) {
            throw ApiError.forbidden(
              'Self-verification violation: verifier must be independent of both the employee and the submitter/recorder',
            );
          }

          const todayIso = await resolveTodayIsoStrict(tx);
          if (input.decision === 'APPROVE' && locked.expiryDate && locked.expiryDate < todayIso) {
            throw ApiError.conflict(
              `Cannot verify an already expired skill record (expiryDate: ${locked.expiryDate} < ${todayIso})`,
            );
          }

          await repo.verifyOrRejectEmployeeSkill(
            recordId,
            {
              decision: input.decision,
              actorUserId: actor.userId,
              now,
              reason: input.reason,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action:
                input.decision === 'APPROVE' ? 'EMPLOYEE_SKILL_VERIFIED' : 'EMPLOYEE_SKILL_REJECTED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: recordId,
              previousValues: { status: 'PENDING_VERIFICATION' },
              updatedValues: {
                status: input.decision === 'APPROVE' ? 'VERIFIED' : 'REJECTED',
                reason: input.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });

        const todayIso = await resolveTodayIsoStrict();
        return (await repo.findEmployeeSkillById(recordId, todayIso))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill verification');
      }
    },

    async renewEmployeeSkill(
      recordId: string,
      rawInput: RenewEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<{ supersededRecord: EmployeeSkillRecord; newRecord: EmployeeSkillRecord }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Renewing employee skills requires people.skills.manage permission',
      );
      const input = parseServiceInput(renewEmployeeSkillBodySchema, rawInput);
      const now = nowFn();

      try {
        const newId = await runTx(async (tx) => {
          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (
            locked.status !== 'VERIFIED' &&
            locked.status !== 'EXPIRED' &&
            locked.status !== 'REJECTED'
          ) {
            throw ApiError.conflict(
              `Only VERIFIED, EXPIRED, or REJECTED records can be renewed/re-assessed (current status: ${locked.status})`,
            );
          }

          const skill = await repo.findSkillById(locked.skillId, tx);
          if (!skill || !skill.isActive) {
            throw ApiError.conflict('Skill definition is inactive and cannot be renewed');
          }
          const level = await repo.findProficiencyLevelById(input.proficiencyLevelId, tx);
          if (!level || !level.isActive || level.scaleId !== skill.proficiencyScaleId) {
            throw ApiError.badRequest(
              `Proficiency level does not belong to skill "${skill.skillCode}" configured scale`,
            );
          }

          await repo.supersedeEmployeeSkill(
            locked.id,
            { supersededBy: actor.userId, supersededAt: now },
            tx,
          );

          const created = await repo.createEmployeeSkill(
            {
              employeeId: locked.employeeId,
              skillId: locked.skillId,
              proficiencyLevelId: level.id,
              assessmentDate: input.assessmentDate,
              expiryDate: input.expiryDate ?? null,
              competencyNotes: input.competencyNotes ?? null,
              supersedesRecordId: locked.id,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_RENEWED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: locked.id,
              previousValues: { status: locked.status },
              updatedValues: {
                status: 'SUPERSEDED',
                newRecordId: created.id,
                reason: input.renewalReason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created.id;
        });

        const todayIso = await resolveTodayIsoStrict();
        const [supersededRecord, newRecord] = await Promise.all([
          repo.findEmployeeSkillById(recordId, todayIso),
          repo.findEmployeeSkillById(newId, todayIso),
        ]);
        return { supersededRecord: supersededRecord!, newRecord: newRecord! };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill renewal');
      }
    },

    async revokeEmployeeSkill(
      recordId: string,
      rawInput: RevokeEmployeeSkillInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage'],
        'Revoking employee skills requires people.skills.manage permission',
      );
      const input = parseServiceInput(revokeEmployeeSkillBodySchema, rawInput);
      const now = nowFn();

      try {
        await runTx(async (tx) => {
          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (
            locked.status === 'REVOKED' ||
            locked.status === 'SUPERSEDED' ||
            locked.status === 'REJECTED'
          ) {
            throw ApiError.conflict(`Cannot revoke skill record in status ${locked.status}`);
          }

          await repo.revokeEmployeeSkill(
            recordId,
            {
              revokedBy: actor.userId,
              revokedAt: now,
              revocationReason: input.reason,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_REVOKED',
              module: 'people',
              entityType: 'employee_skill',
              entityId: recordId,
              previousValues: { status: locked.status },
              updatedValues: { status: 'REVOKED', reason: input.reason },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });

        const todayIso = await resolveTodayIsoStrict();
        return (await repo.findEmployeeSkillById(recordId, todayIso))!;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgSkillError(err, 'employee skill revocation');
      }
    },

    // Document Vault Attachments
    async verifyRecordCanAcceptDocumentUpload(
      recordId: string,
      documentKind: EmployeeSkillDocumentKind,
      actor: PeopleActorContext,
    ): Promise<void> {
      const permSet = await assertActorHasAnyPermission(
        actor,
        ['people.skills.manage', 'people.skills.verify'],
        'Uploading skill evidence requires people.skills.manage or people.skills.verify permission',
      );
      if (documentKind === 'VERIFICATION_EVIDENCE' && !permSet.has('people.skills.verify')) {
        throw ApiError.forbidden('Uploading VERIFICATION_EVIDENCE requires people.skills.verify permission');
      }
      if (documentKind !== 'VERIFICATION_EVIDENCE' && !permSet.has('people.skills.manage')) {
        throw ApiError.forbidden(`Uploading ${documentKind} requires people.skills.manage permission`);
      }

      const todayIso = await resolveTodayIsoStrict();
      const rec = await repo.findEmployeeSkillById(recordId, todayIso);
      if (!rec) throw ApiError.notFound('Employee skill record not found');
      if (rec.status === 'REVOKED' || rec.status === 'SUPERSEDED' || rec.status === 'REJECTED') {
        throw ApiError.conflict(`Cannot upload evidence to skill record in status ${rec.status}`);
      }
    },

    async registerUploadedDocument(
      recordId: string,
      options: { documentKind: EmployeeSkillDocumentKind; remarks?: string | null },
      uploaded: StreamedUploadResult,
      actor: PeopleActorContext,
    ): Promise<EmployeeSkillDocumentRecord> {
      const storage = resolveStorageProvider(uploaded.storageProvider);
      try {
        const saved = await runTx(async (tx) => {
          const permSet = await assertActorHasAnyPermission(
            actor,
            ['people.skills.manage', 'people.skills.verify'],
            'Uploading skill evidence requires people.skills.manage or people.skills.verify permission',
            tx,
          );
          if (
            options.documentKind === 'VERIFICATION_EVIDENCE' &&
            !permSet.has('people.skills.verify')
          ) {
            throw ApiError.forbidden(
              'Uploading VERIFICATION_EVIDENCE requires people.skills.verify permission',
            );
          }
          if (
            options.documentKind !== 'VERIFICATION_EVIDENCE' &&
            !permSet.has('people.skills.manage')
          ) {
            throw ApiError.forbidden(
              `Uploading ${options.documentKind} requires people.skills.manage permission`,
            );
          }

          const locked = await repo.lockEmployeeSkillByIdForUpdate(recordId, tx);
          if (!locked) throw ApiError.notFound('Employee skill record not found');
          if (
            locked.status === 'REVOKED' ||
            locked.status === 'SUPERSEDED' ||
            locked.status === 'REJECTED'
          ) {
            throw ApiError.conflict(
              `Cannot upload evidence to skill record in status ${locked.status}`,
            );
          }

          const lockAcquired = await repo.tryAcquireObjectAdvisoryLock(uploaded.storageKey, tx);
          if (!lockAcquired) {
            throw ApiError.conflict('Document object lock could not be acquired; upload aborted');
          }

          const now = nowFn();
          const doc = await repo.createAndAttachDocument(
            {
              employeeSkillId: locked.id,
              documentKind: options.documentKind,
              remarks: options.remarks ?? null,
              uploadedBy: actor.userId,
              uploadedAt: now,
              originalFilename: uploaded.originalFilename,
              storageProvider: uploaded.storageProvider,
              storageKey: uploaded.storageKey,
              mimeType: uploaded.mimeType,
              fileSizeBytes: uploaded.fileSizeBytes,
              sha256Checksum: uploaded.sha256Checksum,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'EMPLOYEE_SKILL_DOCUMENT_UPLOADED',
              module: 'people',
              entityType: 'employee_skill_document',
              entityId: doc.documentId,
              updatedValues: {
                employeeSkillId: locked.id,
                documentKind: doc.documentKind,
                fileName: doc.fileName,
                sha256Checksum: doc.sha256Checksum,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return doc;
        });

        await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
        return saved;
      } catch (err) {
        await storage.deleteObject(uploaded.storageKey).catch(() => {});
        await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
        throw err;
      }
    },

    async prepareDocumentDownload(
      recordId: string,
      documentId: string,
      actor?: PeopleActorContext,
    ) {
      const permSet = await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify', 'people.skills.read_self'],
        'Downloading skill evidence requires people.skills.read permission',
      );
      const todayIso = await resolveTodayIsoStrict();
      const rec = await repo.findEmployeeSkillById(recordId, todayIso);
      if (!rec) throw ApiError.notFound('Employee skill record not found');

      if (!permSet.has('people.skills.read') && !permSet.has('people.skills.verify')) {
        const ownEmp = await repo.findEmployeeByUserId(actor!.userId);
        if (!ownEmp || ownEmp.id !== rec.employeeId) {
          throw ApiError.forbidden('You can only download evidence for your own skill records');
        }
      }

      const initialDoc = await repo.findDocumentWithStorage(recordId, documentId);
      if (!initialDoc || !initialDoc.isActive || initialDoc.deletedAt !== null) {
        throw ApiError.notFound('Skill document not found');
      }

      const storage = resolveStorageProvider(initialDoc.storageProvider);
      const outcome = await runTx(async (tx) => {
        const lockAcquired = await repo.tryAcquireObjectSharedAdvisoryLock(
          initialDoc.storageKey,
          tx,
        );
        if (!lockAcquired) {
          throw ApiError.conflict('Document object is temporarily locked; retry download');
        }
        const doc = await repo.findDocumentWithStorage(recordId, documentId, tx);
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Skill document not found');
        }
        const opened = await storage.openVerifiedObjectStream(
          doc.storageKey,
          doc.sha256Checksum,
          doc.fileSizeBytes,
        );
        return { doc, opened };
      });

      if (outcome.opened.status !== 'ok') {
        throw ApiError.notFound(
          'Skill evidence document binary is unavailable or failed checksum verification',
        );
      }

      const { storageProvider: _sp, storageKey: _sk, deletedAt: _da, ...metadata } = outcome.doc;
      return {
        metadata,
        stream: outcome.opened.stream,
        contentDisposition: buildSafeContentDisposition(metadata.fileName),
        closeHandle: outcome.opened.closeHandle,
      };
    },

    // Skill Matrix & Reports
    async getSkillMatrix(
      rawQuery: Partial<SkillMatrixQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ data: SkillMatrixResult; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify'],
        'Viewing the skill matrix requires people.skills.read permission',
      );
      const query = parseServiceInput(skillMatrixQuerySchema, rawQuery);
      const referenceDate = await resolveTodayIsoStrict();
      const snap = await repo.loadMatrixSnapshot(query, referenceDate);

      // Index latest non-terminal record per (employeeId, skillId)
      const cellMap = new Map<string, EmployeeSkillRecord>();
      for (const r of snap.records) {
        const key = `${r.employeeId}::${r.skillId}`;
        if (!cellMap.has(key)) {
          cellMap.set(key, r);
        }
      }

      let verifiedCount = 0;
      let pendingVerificationCount = 0;
      let draftCount = 0;
      let expiredCount = 0;
      let expiringWithin30DaysCount = 0;

      const distMap = new Map<
        string,
        {
          levelId: string;
          levelCode: string;
          levelName: string;
          levelRank: number;
          scaleCode: string;
          totalCount: number;
          verifiedCount: number;
        }
      >();
      const deptMap = new Map<
        string,
        {
          department: string;
          employeeCount: number;
          verifiedCount: number;
          pendingCount: number;
          expiredCount: number;
        }
      >();

      const skillScaleCodeMap = new Map(
        snap.skills.map((s) => [s.id, s.proficiencyScale.scaleCode]),
      );

      for (const emp of snap.allFilteredEmps) {
        const deptName = emp.department?.trim() || 'Unassigned';
        if (!deptMap.has(deptName)) {
          deptMap.set(deptName, {
            department: deptName,
            employeeCount: 0,
            verifiedCount: 0,
            pendingCount: 0,
            expiredCount: 0,
          });
        }
        const dStat = deptMap.get(deptName)!;
        dStat.employeeCount++;

        for (const s of snap.skills) {
          const rec = cellMap.get(`${emp.id}::${s.id}`);
          if (!rec) continue;

          if (rec.isCurrentlyVerified) {
            verifiedCount++;
            dStat.verifiedCount++;
            if (rec.daysUntilExpiry !== null && rec.daysUntilExpiry >= 0 && rec.daysUntilExpiry <= 30) {
              expiringWithin30DaysCount++;
            }
          } else if (rec.effectiveStatus === 'PENDING_VERIFICATION') {
            pendingVerificationCount++;
            dStat.pendingCount++;
          } else if (rec.effectiveStatus === 'DRAFT') {
            draftCount++;
          } else if (rec.effectiveStatus === 'EXPIRED') {
            expiredCount++;
            dStat.expiredCount++;
          }

          const lvl = rec.proficiencyLevel;
          if (lvl) {
            const dKey = lvl.id;
            if (!distMap.has(dKey)) {
              distMap.set(dKey, {
                levelId: lvl.id,
                levelCode: lvl.levelCode,
                levelName: lvl.levelName,
                levelRank: lvl.levelRank,
                scaleCode: skillScaleCodeMap.get(s.id) ?? '',
                totalCount: 0,
                verifiedCount: 0,
              });
            }
            const entry = distMap.get(dKey)!;
            entry.totalCount++;
            if (rec.isCurrentlyVerified) entry.verifiedCount++;
          }
        }
      }

      const rows = snap.pagedEmps.map((emp) => {
        const skills: SkillMatrixResult['rows'][number]['skills'] = {};
        for (const s of snap.skills) {
          const rec = cellMap.get(`${emp.id}::${s.id}`);
          skills[s.id] = rec
            ? {
                recordId: rec.id,
                proficiencyLevelCode: rec.proficiencyLevel.levelCode,
                proficiencyLevelName: rec.proficiencyLevel.levelName,
                levelRank: rec.proficiencyLevel.levelRank,
                status: rec.status,
                effectiveStatus: rec.effectiveStatus,
                isCurrentlyVerified: rec.isCurrentlyVerified,
                expiryDate: rec.expiryDate,
                daysUntilExpiry: rec.daysUntilExpiry,
              }
            : null;
        }
        return { employee: emp, skills };
      });

      return {
        data: {
          referenceDate,
          summary: {
            totalEmployeesEvaluated: snap.totalEmployees,
            totalSkillsEvaluated: snap.skills.length,
            verifiedCount,
            pendingVerificationCount,
            draftCount,
            expiredCount,
            expiringWithin30DaysCount,
          },
          proficiencyDistribution: [...distMap.values()].sort(
            (a, b) => a.levelRank - b.levelRank || a.levelCode.localeCompare(b.levelCode),
          ),
          departmentBreakdown: [...deptMap.values()].sort((a, b) =>
            a.department.localeCompare(b.department),
          ),
          rows,
          columns: snap.skills.map((s) => ({
            id: s.id,
            skillCode: s.skillCode,
            skillName: s.skillName,
            categoryName: s.category.categoryName,
            requiresVerification: s.requiresVerification,
            requiresExpiry: s.requiresExpiry,
          })),
        },
        meta: {
          page: query.page,
          limit: query.limit,
          total: snap.totalEmployees,
          totalPages: Math.max(1, Math.ceil(snap.totalEmployees / query.limit)),
        },
      };
    },

    async getExpiringSkillsReport(
      rawQuery: Partial<ExpiringSkillsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ referenceDate: string; withinDays: number; items: EmployeeSkillRecord[] }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify'],
        'Viewing expiring skills requires people.skills.read permission',
      );
      const query = parseServiceInput(expiringSkillsQuerySchema, rawQuery);
      const referenceDate = await resolveTodayIsoStrict();
      const res = await repo.listEmployeeSkills(
        {
          page: 1,
          limit: 500,
          department: query.department,
          skillId: query.skillId,
        },
        referenceDate,
      );

      const filtered = res.items
        .filter((r) => {
          if (r.status === 'SUPERSEDED' || r.status === 'REVOKED' || r.status === 'REJECTED') {
            return false;
          }
          if (!r.expiryDate) return false;
          if (r.isExpired || r.effectiveStatus === 'EXPIRED') {
            return query.includeExpired;
          }
          return (
            r.daysUntilExpiry !== null &&
            r.daysUntilExpiry >= 0 &&
            r.daysUntilExpiry <= query.withinDays
          );
        })
        .sort((a, b) => (a.expiryDate ?? '').localeCompare(b.expiryDate ?? ''));

      return {
        referenceDate,
        withinDays: query.withinDays,
        items: filtered,
      };
    },

    async getMissingSkillsReport(
      rawQuery: Partial<MissingSkillsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ referenceDate: string; items: MissingSkillEmployeeEntry[] }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.skills.read', 'people.skills.verify'],
        'Viewing missing skills report requires people.skills.read permission',
      );
      const query = parseServiceInput(missingSkillsQuerySchema, rawQuery);
      const referenceDate = await resolveTodayIsoStrict();
      const snap = await repo.loadMatrixSnapshot(
        {
          department: query.department,
          categoryId: query.categoryId,
          page: 1,
          limit: 500,
        },
        referenceDate,
      );

      const targetSkillIdSet =
        query.skillIds && query.skillIds.length > 0 ? new Set(query.skillIds) : null;
      const targetSkills = targetSkillIdSet
        ? snap.skills.filter((s) => targetSkillIdSet.has(s.id))
        : snap.skills;

      const recMap = new Map<string, EmployeeSkillRecord>();
      for (const r of snap.records) {
        const key = `${r.employeeId}::${r.skillId}`;
        if (!recMap.has(key)) recMap.set(key, r);
      }

      const items: MissingSkillEmployeeEntry[] = [];
      for (const emp of snap.allFilteredEmps) {
        const missingSkills: MissingSkillEmployeeEntry['missingSkills'] = [];
        for (const s of targetSkills) {
          const rec = recMap.get(`${emp.id}::${s.id}`);
          const satisfies = query.requireVerified
            ? Boolean(rec?.isCurrentlyVerified)
            : Boolean(rec && !rec.isExpired && rec.effectiveStatus !== 'REJECTED');
          if (!satisfies) {
            missingSkills.push({
              skillId: s.id,
              skillCode: s.skillCode,
              skillName: s.skillName,
              categoryName: s.category.categoryName,
              currentStatus: rec ? rec.effectiveStatus : 'NOT_RECORDED',
            });
          }
        }
        if (missingSkills.length > 0) {
          items.push({ employee: emp, missingSkills });
        }
      }

      return { referenceDate, items };
    },
  };
}

export const skillService = createSkillService();
export type SkillService = ReturnType<typeof createSkillService>;
