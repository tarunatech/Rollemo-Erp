import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  documents,
  employeeProfiles,
  employeeSkillDocuments,
  employeeSkills,
  organizations,
  skillCategories,
  skillDefinitions,
  skillProficiencyLevels,
  skillProficiencyScales,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { deriveObjectAdvisoryLockKeys } from '../documents/document.repository.js';
import type { EmployeeSummaryRef } from './shiftAssignments.types.js';
import type {
  EmployeeSkillDocumentKind,
  EmployeeSkillDocumentRecord,
  EmployeeSkillRecord,
  EmployeeSkillStatus,
  SkillCategoryRecord,
  SkillDefinitionRecord,
  SkillProficiencyLevelRecord,
  SkillProficiencyScaleRecord,
} from './skills.types.js';
import type {
  ListEmployeeSkillsQuery,
  ListSkillCategoriesQuery,
  ListSkillDefinitionsQuery,
} from './skills.validation.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function diffCalendarDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000);
}

export function computeEffectiveSkillFlags(
  status: EmployeeSkillStatus,
  expiryDate: string | null,
  referenceDateIso: string,
): {
  effectiveStatus: EmployeeSkillStatus;
  isCurrentlyVerified: boolean;
  isExpired: boolean;
  daysUntilExpiry: number | null;
} {
  const daysUntilExpiry = expiryDate ? diffCalendarDaysIso(referenceDateIso, expiryDate) : null;
  const expiredByDate =
    status === 'EXPIRED' ||
    (expiryDate !== null &&
      expiryDate < referenceDateIso &&
      status !== 'REVOKED' &&
      status !== 'SUPERSEDED' &&
      status !== 'REJECTED');
  const effectiveStatus: EmployeeSkillStatus = expiredByDate ? 'EXPIRED' : status;
  const isCurrentlyVerified = status === 'VERIFIED' && !expiredByDate;
  return {
    effectiveStatus,
    isCurrentlyVerified,
    isExpired: expiredByDate,
    daysUntilExpiry,
  };
}

export function createSkillRepository(
  getExecutor: () => DbExecutor = () => getDb(),
) {
  const exec = (tx?: DbExecutor) => tx ?? getExecutor();

  async function hydrateScales(
    scaleRows: Array<typeof skillProficiencyScales.$inferSelect>,
    db: DbExecutor,
  ): Promise<SkillProficiencyScaleRecord[]> {
    if (scaleRows.length === 0) return [];
    const scaleIds = scaleRows.map((s) => s.id);
    const levelRows = await db
      .select()
      .from(skillProficiencyLevels)
      .where(inArray(skillProficiencyLevels.scaleId, scaleIds))
      .orderBy(asc(skillProficiencyLevels.levelRank));

    const levelsByScale = new Map<string, SkillProficiencyLevelRecord[]>();
    for (const l of levelRows) {
      const list = levelsByScale.get(l.scaleId) ?? [];
      list.push(l);
      levelsByScale.set(l.scaleId, list);
    }

    return scaleRows.map((s) => ({
      ...s,
      levels: levelsByScale.get(s.id) ?? [],
    }));
  }

  async function hydrateSkillDefinitions(
    rows: Array<typeof skillDefinitions.$inferSelect>,
    db: DbExecutor,
  ): Promise<SkillDefinitionRecord[]> {
    if (rows.length === 0) return [];
    const catIds = [...new Set(rows.map((r) => r.categoryId))];
    const scaleIds = [...new Set(rows.map((r) => r.proficiencyScaleId))];

    const [cats, scales, levels] = await Promise.all([
      db.select().from(skillCategories).where(inArray(skillCategories.id, catIds)),
      db.select().from(skillProficiencyScales).where(inArray(skillProficiencyScales.id, scaleIds)),
      db
        .select()
        .from(skillProficiencyLevels)
        .where(inArray(skillProficiencyLevels.scaleId, scaleIds))
        .orderBy(asc(skillProficiencyLevels.levelRank)),
    ]);

    const catMap = new Map(cats.map((c) => [c.id, c]));
    const scaleMap = new Map(scales.map((s) => [s.id, s]));
    const levelsByScale = new Map<string, SkillProficiencyLevelRecord[]>();
    for (const l of levels) {
      const list = levelsByScale.get(l.scaleId) ?? [];
      list.push(l);
      levelsByScale.set(l.scaleId, list);
    }

    return rows.map((r) => {
      const c = catMap.get(r.categoryId)!;
      const sc = scaleMap.get(r.proficiencyScaleId)!;
      return {
        ...r,
        category: {
          id: c.id,
          categoryCode: c.categoryCode,
          categoryName: c.categoryName,
        },
        proficiencyScale: {
          id: sc.id,
          scaleCode: sc.scaleCode,
          scaleName: sc.scaleName,
          levels: levelsByScale.get(sc.id) ?? [],
        },
      };
    });
  }

  async function hydrateEmployeeSkills(
    rows: Array<typeof employeeSkills.$inferSelect>,
    referenceDateIso: string,
    db: DbExecutor,
  ): Promise<EmployeeSkillRecord[]> {
    if (rows.length === 0) return [];

    const recIds = rows.map((r) => r.id);
    const empIds = [...new Set(rows.map((r) => r.employeeId))];
    const skillIds = [...new Set(rows.map((r) => r.skillId))];
    const levelIds = [...new Set(rows.map((r) => r.proficiencyLevelId))];

    const [empRows, skillRows, lvlRows, docRows] = await Promise.all([
      db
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
        .where(inArray(employeeProfiles.id, empIds)),
      db.select().from(skillDefinitions).where(inArray(skillDefinitions.id, skillIds)),
      db.select().from(skillProficiencyLevels).where(inArray(skillProficiencyLevels.id, levelIds)),
      db
        .select({
          id: employeeSkillDocuments.id,
          employeeSkillId: employeeSkillDocuments.employeeSkillId,
          documentId: employeeSkillDocuments.documentId,
          documentKind: employeeSkillDocuments.documentKind,
          remarks: employeeSkillDocuments.remarks,
          uploadedBy: employeeSkillDocuments.uploadedBy,
          createdAt: employeeSkillDocuments.createdAt,
          fileName: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
        })
        .from(employeeSkillDocuments)
        .innerJoin(documents, eq(employeeSkillDocuments.documentId, documents.id))
        .where(
          and(
            inArray(employeeSkillDocuments.employeeSkillId, recIds),
            eq(documents.isActive, true),
          ),
        )
        .orderBy(desc(employeeSkillDocuments.createdAt)),
    ]);

    const catIds = [...new Set(skillRows.map((s) => s.categoryId))];
    const catRows =
      catIds.length > 0
        ? await db.select().from(skillCategories).where(inArray(skillCategories.id, catIds))
        : [];

    const empMap = new Map<string, EmployeeSummaryRef>(empRows.map((e) => [e.id, e]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));
    const skillMap = new Map(skillRows.map((s) => [s.id, s]));
    const lvlMap = new Map(lvlRows.map((l) => [l.id, l]));
    const docsByRec = new Map<string, EmployeeSkillDocumentRecord[]>();
    for (const d of docRows) {
      const list = docsByRec.get(d.employeeSkillId) ?? [];
      list.push(d);
      docsByRec.set(d.employeeSkillId, list);
    }

    return rows.map((r) => {
      const s = skillMap.get(r.skillId)!;
      const c = catMap.get(s.categoryId)!;
      const flags = computeEffectiveSkillFlags(r.status, r.expiryDate, referenceDateIso);
      return {
        ...r,
        ...flags,
        employee: empMap.get(r.employeeId)!,
        skill: {
          id: s.id,
          skillCode: s.skillCode,
          skillName: s.skillName,
          categoryId: c.id,
          categoryCode: c.categoryCode,
          categoryName: c.categoryName,
          requiresVerification: s.requiresVerification,
          requiresExpiry: s.requiresExpiry,
          requiresEvidence: s.requiresEvidence,
          isActive: s.isActive,
        },
        proficiencyLevel: lvlMap.get(r.proficiencyLevelId)!,
        documents: docsByRec.get(r.id) ?? [],
      };
    });
  }

  return {
    async getOrganizationTimezone(tx?: DbExecutor): Promise<string | null> {
      const db = exec(tx);
      const rows = await db
        .select({ timezone: organizations.timezone })
        .from(organizations)
        .where(eq(organizations.isActive, true))
        .limit(10);
      if (rows.length === 0) return null;
      const distinct = new Set(
        rows.map((r) => (typeof r.timezone === 'string' ? r.timezone.trim() : '')).filter(Boolean),
      );
      if (distinct.size === 0) return null;
      if (distinct.size > 1) {
        throw ApiError.conflict(
          'Multiple active organizations have conflicting timezones; reference date cannot be resolved safely',
        );
      }
      return [...distinct][0]!;
    },

    async findEmployeeById(employeeId: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.id, employeeId))
        .limit(1);
      return row ?? null;
    },

    async findEmployeeByUserId(userId: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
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
        .where(eq(employeeProfiles.userId, userId))
        .limit(1);
      return row ?? null;
    },

    // Categories
    async listCategories(
      filters: ListSkillCategoriesQuery,
      tx?: DbExecutor,
    ): Promise<{ items: SkillCategoryRecord[]; meta: PaginationMeta }> {
      const db = exec(tx);
      const conditions: SQL[] = [];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(skillCategories.isActive, filters.isActive));
      }
      if (filters.search) {
        const pat = `%${escapeLikePattern(filters.search)}%`;
        conditions.push(
          or(ilike(skillCategories.categoryCode, pat), ilike(skillCategories.categoryName, pat))!,
        );
      }
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;
      const [[countRow], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(skillCategories).where(whereClause),
        db
          .select()
          .from(skillCategories)
          .where(whereClause)
          .orderBy(asc(skillCategories.displayOrder), asc(skillCategories.categoryCode))
          .limit(filters.limit)
          .offset(offset),
      ]);
      const total = countRow?.total ?? 0;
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

    async findCategoryByCode(code: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillCategories)
        .where(sql`lower(${skillCategories.categoryCode}) = ${code.trim().toLowerCase()}`)
        .limit(1);
      return row ?? null;
    },

    async findCategoryById(id: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db.select().from(skillCategories).where(eq(skillCategories.id, id)).limit(1);
      return row ?? null;
    },

    async lockCategoryByIdForUpdate(id: string, tx: DatabaseTransaction) {
      const [row] = await tx
        .select()
        .from(skillCategories)
        .where(eq(skillCategories.id, id))
        .for('update');
      return row ?? null;
    },

    async createCategory(
      input: {
        categoryCode: string;
        categoryName: string;
        description: string | null;
        displayOrder: number;
        createdBy: string;
      },
      tx: DatabaseTransaction,
    ) {
      const [inserted] = await tx
        .insert(skillCategories)
        .values({
          ...input,
          updatedBy: input.createdBy,
          isActive: true,
        })
        .returning();
      return inserted!;
    },

    async updateCategory(
      id: string,
      updates: {
        categoryName?: string;
        description?: string | null;
        displayOrder?: number;
        updatedBy: string;
        updatedAt: Date;
      },
      tx: DatabaseTransaction,
    ) {
      const [updated] = await tx
        .update(skillCategories)
        .set(updates)
        .where(eq(skillCategories.id, id))
        .returning();
      return updated!;
    },

    async deactivateCategory(
      id: string,
      input: { reason: string; deactivatedBy: string; deactivatedAt: Date },
      tx: DatabaseTransaction,
    ) {
      const [updated] = await tx
        .update(skillCategories)
        .set({
          isActive: false,
          deactivatedAt: input.deactivatedAt,
          deactivatedBy: input.deactivatedBy,
          deactivationReason: input.reason,
          updatedBy: input.deactivatedBy,
          updatedAt: input.deactivatedAt,
        })
        .where(eq(skillCategories.id, id))
        .returning();
      return updated!;
    },

    // Proficiency scales
    async listProficiencyScales(tx?: DbExecutor): Promise<SkillProficiencyScaleRecord[]> {
      const db = exec(tx);
      const rows = await db
        .select()
        .from(skillProficiencyScales)
        .orderBy(desc(skillProficiencyScales.isDefault), asc(skillProficiencyScales.scaleCode));
      return hydrateScales(rows, db);
    },

    async findScaleByCode(code: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillProficiencyScales)
        .where(sql`lower(${skillProficiencyScales.scaleCode}) = ${code.trim().toLowerCase()}`)
        .limit(1);
      return row ?? null;
    },

    async findScaleById(id: string, tx?: DbExecutor): Promise<SkillProficiencyScaleRecord | null> {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillProficiencyScales)
        .where(eq(skillProficiencyScales.id, id))
        .limit(1);
      if (!row) return null;
      const hydrated = await hydrateScales([row], db);
      return hydrated[0] ?? null;
    },

    async findActiveDefaultScale(tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillProficiencyScales)
        .where(
          and(eq(skillProficiencyScales.isDefault, true), eq(skillProficiencyScales.isActive, true)),
        )
        .limit(1);
      return row ?? null;
    },

    async lockScaleByIdForUpdate(id: string, tx: DatabaseTransaction) {
      const [row] = await tx
        .select()
        .from(skillProficiencyScales)
        .where(eq(skillProficiencyScales.id, id))
        .for('update');
      return row ?? null;
    },

    async createProficiencyScale(
      input: {
        scaleCode: string;
        scaleName: string;
        description: string | null;
        isDefault: boolean;
        createdBy: string;
        levels: Array<{
          levelRank: number;
          levelCode: string;
          levelName: string;
          description: string | null;
        }>;
      },
      tx: DatabaseTransaction,
    ): Promise<SkillProficiencyScaleRecord> {
      const [scale] = await tx
        .insert(skillProficiencyScales)
        .values({
          scaleCode: input.scaleCode,
          scaleName: input.scaleName,
          description: input.description,
          isDefault: input.isDefault,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();

      const levels = await tx
        .insert(skillProficiencyLevels)
        .values(
          input.levels.map((l) => ({
            scaleId: scale!.id,
            levelRank: l.levelRank,
            levelCode: l.levelCode,
            levelName: l.levelName,
            description: l.description,
            isActive: true,
          })),
        )
        .returning();

      return {
        ...scale!,
        levels: [...levels].sort((a, b) => a.levelRank - b.levelRank),
      };
    },

    async updateProficiencyScale(
      id: string,
      updates: {
        scaleName?: string;
        description?: string | null;
        isDefault?: boolean;
        updatedBy: string;
        updatedAt: Date;
      },
      tx: DatabaseTransaction,
    ) {
      await tx
        .update(skillProficiencyScales)
        .set(updates)
        .where(eq(skillProficiencyScales.id, id));
    },

    // Skill definitions
    async listSkillDefinitions(
      filters: ListSkillDefinitionsQuery,
      tx?: DbExecutor,
    ): Promise<{ items: SkillDefinitionRecord[]; meta: PaginationMeta }> {
      const db = exec(tx);
      const conditions: SQL[] = [];
      if (filters.categoryId) {
        conditions.push(eq(skillDefinitions.categoryId, filters.categoryId));
      }
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(skillDefinitions.isActive, filters.isActive));
      }
      if (filters.search) {
        const pat = `%${escapeLikePattern(filters.search)}%`;
        conditions.push(
          or(ilike(skillDefinitions.skillCode, pat), ilike(skillDefinitions.skillName, pat))!,
        );
      }
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [[countRow], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(skillDefinitions).where(whereClause),
        db
          .select()
          .from(skillDefinitions)
          .where(whereClause)
          .orderBy(asc(skillDefinitions.skillCode))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const items = await hydrateSkillDefinitions(rows, db);
      const total = countRow?.total ?? 0;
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

    async findSkillByCode(code: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillDefinitions)
        .where(sql`lower(${skillDefinitions.skillCode}) = ${code.trim().toLowerCase()}`)
        .limit(1);
      return row ?? null;
    },

    async findSkillById(id: string, tx?: DbExecutor): Promise<SkillDefinitionRecord | null> {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillDefinitions)
        .where(eq(skillDefinitions.id, id))
        .limit(1);
      if (!row) return null;
      const hydrated = await hydrateSkillDefinitions([row], db);
      return hydrated[0] ?? null;
    },

    async lockSkillByIdForUpdate(id: string, tx: DatabaseTransaction) {
      const [row] = await tx
        .select()
        .from(skillDefinitions)
        .where(eq(skillDefinitions.id, id))
        .for('update');
      return row ?? null;
    },

    async createSkillDefinition(
      input: {
        categoryId: string;
        proficiencyScaleId: string;
        skillCode: string;
        skillName: string;
        description: string | null;
        requiresVerification: boolean;
        requiresExpiry: boolean;
        defaultValidityDays: number | null;
        requiresEvidence: boolean;
        createdBy: string;
      },
      tx: DatabaseTransaction,
    ) {
      const [inserted] = await tx
        .insert(skillDefinitions)
        .values({
          ...input,
          updatedBy: input.createdBy,
          isActive: true,
        })
        .returning();
      return inserted!;
    },

    async updateSkillDefinition(
      id: string,
      updates: {
        categoryId?: string;
        skillName?: string;
        description?: string | null;
        requiresVerification?: boolean;
        requiresExpiry?: boolean;
        defaultValidityDays?: number | null;
        requiresEvidence?: boolean;
        updatedBy: string;
        updatedAt: Date;
      },
      tx: DatabaseTransaction,
    ) {
      await tx.update(skillDefinitions).set(updates).where(eq(skillDefinitions.id, id));
    },

    async setSkillDefinitionActiveState(
      id: string,
      input: {
        isActive: boolean;
        deactivatedAt: Date | null;
        deactivatedBy: string | null;
        deactivationReason: string | null;
        updatedBy: string;
        updatedAt: Date;
      },
      tx: DatabaseTransaction,
    ) {
      await tx.update(skillDefinitions).set(input).where(eq(skillDefinitions.id, id));
    },

    // Employee Skills
    async findProficiencyLevelById(levelId: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(skillProficiencyLevels)
        .where(eq(skillProficiencyLevels.id, levelId))
        .limit(1);
      return row ?? null;
    },

    async findEmployeeSkillById(
      recordId: string,
      referenceDateIso: string,
      tx?: DbExecutor,
    ): Promise<EmployeeSkillRecord | null> {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(employeeSkills)
        .where(eq(employeeSkills.id, recordId))
        .limit(1);
      if (!row) return null;
      const hydrated = await hydrateEmployeeSkills([row], referenceDateIso, db);
      return hydrated[0] ?? null;
    },

    async lockEmployeeSkillByIdForUpdate(recordId: string, tx: DatabaseTransaction) {
      const [row] = await tx
        .select()
        .from(employeeSkills)
        .where(eq(employeeSkills.id, recordId))
        .for('update');
      return row ?? null;
    },

    async findOpenRecordForEmployeeAndSkill(
      employeeId: string,
      skillId: string,
      tx?: DbExecutor,
    ) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(employeeSkills)
        .where(
          and(
            eq(employeeSkills.employeeId, employeeId),
            eq(employeeSkills.skillId, skillId),
            inArray(employeeSkills.status, ['DRAFT', 'PENDING_VERIFICATION', 'VERIFIED']),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async listEmployeeSkills(
      filters: ListEmployeeSkillsQuery,
      referenceDateIso: string,
      tx?: DbExecutor,
    ): Promise<{ items: EmployeeSkillRecord[]; meta: PaginationMeta }> {
      const db = exec(tx);
      const conditions: SQL[] = [];

      if (filters.employeeId) conditions.push(eq(employeeSkills.employeeId, filters.employeeId));
      if (filters.skillId) conditions.push(eq(employeeSkills.skillId, filters.skillId));
      if (filters.status) conditions.push(eq(employeeSkills.status, filters.status));
      if (filters.verifiedOnly) {
        conditions.push(eq(employeeSkills.status, 'VERIFIED'));
        conditions.push(
          sql`(${employeeSkills.expiryDate} IS NULL OR ${employeeSkills.expiryDate} >= ${referenceDateIso})`,
        );
      }

      if (filters.categoryId) {
        const skillsInCat = await db
          .select({ id: skillDefinitions.id })
          .from(skillDefinitions)
          .where(eq(skillDefinitions.categoryId, filters.categoryId));
        if (skillsInCat.length === 0) {
          return {
            items: [],
            meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
          };
        }
        conditions.push(
          inArray(
            employeeSkills.skillId,
            skillsInCat.map((s) => s.id),
          ),
        );
      }

      if (filters.department) {
        const deptPat = `%${escapeLikePattern(filters.department)}%`;
        const emps = await db
          .select({ id: employeeProfiles.id })
          .from(employeeProfiles)
          .where(ilike(employeeProfiles.department, deptPat));
        if (emps.length === 0) {
          return {
            items: [],
            meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
          };
        }
        conditions.push(
          inArray(
            employeeSkills.employeeId,
            emps.map((e) => e.id),
          ),
        );
      }

      if (filters.search) {
        const pat = `%${escapeLikePattern(filters.search)}%`;
        const [emps, skills] = await Promise.all([
          db
            .select({ id: employeeProfiles.id })
            .from(employeeProfiles)
            .where(
              or(
                ilike(employeeProfiles.employeeCode, pat),
                ilike(employeeProfiles.firstName, pat),
                ilike(employeeProfiles.lastName, pat),
              ),
            ),
          db
            .select({ id: skillDefinitions.id })
            .from(skillDefinitions)
            .where(or(ilike(skillDefinitions.skillCode, pat), ilike(skillDefinitions.skillName, pat))),
        ]);
        const orList: SQL[] = [];
        if (emps.length > 0) {
          orList.push(inArray(employeeSkills.employeeId, emps.map((e) => e.id)));
        }
        if (skills.length > 0) {
          orList.push(inArray(employeeSkills.skillId, skills.map((s) => s.id)));
        }
        if (orList.length === 0) {
          return {
            items: [],
            meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
          };
        }
        conditions.push(or(...orList)!);
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [[countRow], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(employeeSkills).where(whereClause),
        db
          .select()
          .from(employeeSkills)
          .where(whereClause)
          .orderBy(desc(employeeSkills.updatedAt), desc(employeeSkills.createdAt))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const items = await hydrateEmployeeSkills(rows, referenceDateIso, db);
      const total = countRow?.total ?? 0;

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

    async createEmployeeSkill(
      input: {
        employeeId: string;
        skillId: string;
        proficiencyLevelId: string;
        assessmentDate: string;
        expiryDate: string | null;
        competencyNotes: string | null;
        supersedesRecordId: string | null;
        createdBy: string;
      },
      tx: DatabaseTransaction,
    ) {
      const [inserted] = await tx
        .insert(employeeSkills)
        .values({
          ...input,
          status: 'DRAFT',
          updatedBy: input.createdBy,
        })
        .returning();
      return inserted!;
    },

    async updateEmployeeSkillDraft(
      recordId: string,
      updates: {
        proficiencyLevelId?: string;
        assessmentDate?: string;
        expiryDate?: string | null;
        competencyNotes?: string | null;
        updatedBy: string;
        updatedAt: Date;
      },
      tx: DatabaseTransaction,
    ) {
      await tx.update(employeeSkills).set(updates).where(eq(employeeSkills.id, recordId));
    },

    async submitEmployeeSkill(
      recordId: string,
      input: { submittedBy: string; submittedAt: Date; submissionNotes: string | null },
      tx: DatabaseTransaction,
    ) {
      await tx
        .update(employeeSkills)
        .set({
          status: 'PENDING_VERIFICATION',
          submittedBy: input.submittedBy,
          submittedAt: input.submittedAt,
          submissionNotes: input.submissionNotes,
          updatedBy: input.submittedBy,
          updatedAt: input.submittedAt,
        })
        .where(eq(employeeSkills.id, recordId));
    },

    async verifyOrRejectEmployeeSkill(
      recordId: string,
      input:
        | { decision: 'APPROVE'; actorUserId: string; now: Date; reason: string }
        | { decision: 'REJECT'; actorUserId: string; now: Date; reason: string },
      tx: DatabaseTransaction,
    ) {
      if (input.decision === 'APPROVE') {
        await tx
          .update(employeeSkills)
          .set({
            status: 'VERIFIED',
            verifiedBy: input.actorUserId,
            verifiedAt: input.now,
            verificationReason: input.reason,
            updatedBy: input.actorUserId,
            updatedAt: input.now,
          })
          .where(eq(employeeSkills.id, recordId));
      } else {
        await tx
          .update(employeeSkills)
          .set({
            status: 'REJECTED',
            rejectedBy: input.actorUserId,
            rejectedAt: input.now,
            rejectionReason: input.reason,
            updatedBy: input.actorUserId,
            updatedAt: input.now,
          })
          .where(eq(employeeSkills.id, recordId));
      }
    },

    async supersedeEmployeeSkill(
      recordId: string,
      input: { supersededBy: string; supersededAt: Date },
      tx: DatabaseTransaction,
    ) {
      await tx
        .update(employeeSkills)
        .set({
          status: 'SUPERSEDED',
          supersededBy: input.supersededBy,
          supersededAt: input.supersededAt,
          updatedBy: input.supersededBy,
          updatedAt: input.supersededAt,
        })
        .where(eq(employeeSkills.id, recordId));
    },

    async revokeEmployeeSkill(
      recordId: string,
      input: { revokedBy: string; revokedAt: Date; revocationReason: string },
      tx: DatabaseTransaction,
    ) {
      await tx
        .update(employeeSkills)
        .set({
          status: 'REVOKED',
          revokedBy: input.revokedBy,
          revokedAt: input.revokedAt,
          revocationReason: input.revocationReason,
          updatedBy: input.revokedBy,
          updatedAt: input.revokedAt,
        })
        .where(eq(employeeSkills.id, recordId));
    },

    // Document vault attachments
    async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const res = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(${k1}, ${k2}) AS acquired`);
      const row = res.rows?.[0] as { acquired?: boolean } | undefined;
      return row?.acquired === true;
    },

    async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const res = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock_shared(${k1}, ${k2}) AS acquired`,
      );
      const row = res.rows?.[0] as { acquired?: boolean } | undefined;
      return row?.acquired === true;
    },

    async createAndAttachDocument(
      input: {
        employeeSkillId: string;
        documentKind: EmployeeSkillDocumentKind;
        remarks: string | null;
        uploadedBy: string;
        uploadedAt: Date;
        originalFilename: string;
        storageProvider: string;
        storageKey: string;
        mimeType: string;
        fileSizeBytes: number;
        sha256Checksum: string;
      },
      tx: DatabaseTransaction,
    ): Promise<EmployeeSkillDocumentRecord> {
      const [docRow] = await tx
        .insert(documents)
        .values({
          originalFilename: input.originalFilename,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          uploadedBy: input.uploadedBy,
          uploadedAt: input.uploadedAt,
          isActive: true,
        })
        .returning();

      const [linkRow] = await tx
        .insert(employeeSkillDocuments)
        .values({
          employeeSkillId: input.employeeSkillId,
          documentId: docRow!.id,
          documentKind: input.documentKind,
          remarks: input.remarks,
          uploadedBy: input.uploadedBy,
        })
        .returning();

      return {
        id: linkRow!.id,
        employeeSkillId: linkRow!.employeeSkillId,
        documentId: linkRow!.documentId,
        documentKind: linkRow!.documentKind,
        remarks: linkRow!.remarks,
        uploadedBy: linkRow!.uploadedBy,
        createdAt: linkRow!.createdAt,
        fileName: docRow!.originalFilename,
        mimeType: docRow!.mimeType,
        fileSizeBytes: docRow!.fileSizeBytes,
        sha256Checksum: docRow!.sha256Checksum,
        isActive: docRow!.isActive,
      };
    },

    async countActiveDocumentsForRecord(employeeSkillId: string, tx?: DbExecutor): Promise<number> {
      const db = exec(tx);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(employeeSkillDocuments)
        .innerJoin(documents, eq(employeeSkillDocuments.documentId, documents.id))
        .where(
          and(
            eq(employeeSkillDocuments.employeeSkillId, employeeSkillId),
            eq(documents.isActive, true),
          ),
        );
      return row?.count ?? 0;
    },

    async findDocumentWithStorage(
      employeeSkillId: string,
      documentId: string,
      tx?: DbExecutor,
    ) {
      const db = exec(tx);
      const [row] = await db
        .select({
          id: employeeSkillDocuments.id,
          employeeSkillId: employeeSkillDocuments.employeeSkillId,
          documentId: employeeSkillDocuments.documentId,
          documentKind: employeeSkillDocuments.documentKind,
          remarks: employeeSkillDocuments.remarks,
          uploadedBy: employeeSkillDocuments.uploadedBy,
          createdAt: employeeSkillDocuments.createdAt,
          fileName: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
          storageProvider: documents.storageProvider,
          storageKey: documents.storageKey,
          deletedAt: documents.deletedAt,
        })
        .from(employeeSkillDocuments)
        .innerJoin(documents, eq(employeeSkillDocuments.documentId, documents.id))
        .where(
          and(
            eq(employeeSkillDocuments.employeeSkillId, employeeSkillId),
            eq(employeeSkillDocuments.documentId, documentId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    // Matrix & Analytics Queries
    async loadMatrixSnapshot(
      filters: {
        department?: string;
        categoryId?: string;
        skillId?: string;
        search?: string;
        page: number;
        limit: number;
      },
      referenceDateIso: string,
      tx?: DbExecutor,
    ) {
      const db = exec(tx);

      // Active employees filtered by department/search
      const empConds: SQL[] = [
        eq(employeeProfiles.isActive, true),
        eq(employeeProfiles.employmentStatus, 'ACTIVE'),
      ];
      if (filters.department) {
        empConds.push(ilike(employeeProfiles.department, `%${escapeLikePattern(filters.department)}%`));
      }
      if (filters.search) {
        const pat = `%${escapeLikePattern(filters.search)}%`;
        empConds.push(
          or(
            ilike(employeeProfiles.employeeCode, pat),
            ilike(employeeProfiles.firstName, pat),
            ilike(employeeProfiles.lastName, pat),
          )!,
        );
      }
      const empWhere = and(...empConds);
      const offset = (filters.page - 1) * filters.limit;

      const skillConds: SQL[] = [eq(skillDefinitions.isActive, true)];
      if (filters.categoryId) skillConds.push(eq(skillDefinitions.categoryId, filters.categoryId));
      if (filters.skillId) skillConds.push(eq(skillDefinitions.id, filters.skillId));

      const [[empCount], allFilteredEmps, pagedEmps, activeSkillRows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(employeeProfiles).where(empWhere),
        db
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
          .where(empWhere)
          .orderBy(asc(employeeProfiles.employeeCode)),
        db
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
          .where(empWhere)
          .orderBy(asc(employeeProfiles.employeeCode))
          .limit(filters.limit)
          .offset(offset),
        db
          .select()
          .from(skillDefinitions)
          .where(and(...skillConds))
          .orderBy(asc(skillDefinitions.skillCode)),
      ]);

      const hydratedSkills = await hydrateSkillDefinitions(activeSkillRows, db);
      const allEmpIds = allFilteredEmps.map((e) => e.id);
      const skillIds = hydratedSkills.map((s) => s.id);

      const recRows =
        allEmpIds.length > 0 && skillIds.length > 0
          ? await db
              .select()
              .from(employeeSkills)
              .where(
                and(
                  inArray(employeeSkills.employeeId, allEmpIds),
                  inArray(employeeSkills.skillId, skillIds),
                  ne(employeeSkills.status, 'SUPERSEDED'),
                  ne(employeeSkills.status, 'REVOKED'),
                ),
              )
              .orderBy(desc(employeeSkills.updatedAt))
          : [];

      const hydratedRecs = await hydrateEmployeeSkills(recRows, referenceDateIso, db);
      return {
        totalEmployees: empCount?.total ?? 0,
        allFilteredEmps,
        pagedEmps,
        skills: hydratedSkills,
        records: hydratedRecs,
      };
    },
  };
}

export const skillRepository = createSkillRepository();
export type SkillRepositoryContract = ReturnType<typeof createSkillRepository>;
