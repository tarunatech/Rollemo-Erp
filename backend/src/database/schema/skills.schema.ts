import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { documents } from './documents.schema.js';
import { employeeSkillDocumentKindEnum, employeeSkillStatusEnum } from './enums.js';
import { employeeProfiles, users } from './users.schema.js';

/**
 * Configurable Skill Categories (Module 21 — Skill Matrix).
 */
export const skillCategories = pgTable(
  'skill_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    categoryCode: varchar('category_code', { length: 32 }).notNull(),
    categoryName: varchar('category_name', { length: 120 }).notNull(),
    description: text('description'),
    displayOrder: integer('display_order').default(1).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deactivationReason: text('deactivation_reason'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('skill_categories_code_lower_uq').on(sql`lower(${table.categoryCode})`),
    check('skill_categories_code_nonempty_chk', sql`length(btrim(${table.categoryCode})) >= 2`),
    check(
      'skill_categories_code_upper_chk',
      sql`${table.categoryCode} = upper(btrim(${table.categoryCode}))`,
    ),
    check('skill_categories_name_nonempty_chk', sql`length(btrim(${table.categoryName})) >= 2`),
    check('skill_categories_order_pos_chk', sql`${table.displayOrder} >= 1`),
    check(
      'skill_categories_deact_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
    index('skill_categories_active_idx').on(table.isActive, table.displayOrder),
  ],
);

/**
 * Configurable Skill Proficiency Scales (Module 21 — Skill Matrix).
 * Allows authorized administrators/managers to define scales instead of hardcoded standards.
 */
export const skillProficiencyScales = pgTable(
  'skill_proficiency_scales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scaleCode: varchar('scale_code', { length: 32 }).notNull(),
    scaleName: varchar('scale_name', { length: 120 }).notNull(),
    description: text('description'),
    isDefault: boolean('is_default').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deactivationReason: text('deactivation_reason'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('skill_prof_scales_code_lower_uq').on(sql`lower(${table.scaleCode})`),
    uniqueIndex('skill_prof_scales_one_active_default_uq')
      .on(table.isDefault)
      .where(sql`${table.isDefault} = true AND ${table.isActive} = true`),
    check('skill_prof_scales_code_nonempty_chk', sql`length(btrim(${table.scaleCode})) >= 2`),
    check(
      'skill_prof_scales_code_upper_chk',
      sql`${table.scaleCode} = upper(btrim(${table.scaleCode}))`,
    ),
    check('skill_prof_scales_name_nonempty_chk', sql`length(btrim(${table.scaleName})) >= 2`),
    index('skill_prof_scales_active_idx').on(table.isActive),
  ],
);

/**
 * Ordered Levels belonging to a configurable Proficiency Scale.
 */
export const skillProficiencyLevels = pgTable(
  'skill_proficiency_levels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scaleId: uuid('scale_id')
      .notNull()
      .references(() => skillProficiencyScales.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    levelRank: integer('level_rank').notNull(),
    levelCode: varchar('level_code', { length: 32 }).notNull(),
    levelName: varchar('level_name', { length: 100 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('skill_prof_levels_scale_rank_uq').on(table.scaleId, table.levelRank),
    uniqueIndex('skill_prof_levels_scale_code_lower_uq').on(
      table.scaleId,
      sql`lower(${table.levelCode})`,
    ),
    check('skill_prof_levels_rank_pos_chk', sql`${table.levelRank} >= 1`),
    check('skill_prof_levels_code_nonempty_chk', sql`length(btrim(${table.levelCode})) >= 1`),
    check(
      'skill_prof_levels_code_upper_chk',
      sql`${table.levelCode} = upper(btrim(${table.levelCode}))`,
    ),
    check('skill_prof_levels_name_nonempty_chk', sql`length(btrim(${table.levelName})) >= 1`),
    index('skill_prof_levels_scale_idx').on(table.scaleId, table.levelRank),
  ],
);

/**
 * Skill Master Definitions (Module 21 — Skill Matrix).
 */
export const skillDefinitions = pgTable(
  'skill_definitions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => skillCategories.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    proficiencyScaleId: uuid('proficiency_scale_id')
      .notNull()
      .references(() => skillProficiencyScales.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    skillCode: varchar('skill_code', { length: 32 }).notNull(),
    skillName: varchar('skill_name', { length: 150 }).notNull(),
    description: text('description'),
    requiresVerification: boolean('requires_verification').default(true).notNull(),
    requiresExpiry: boolean('requires_expiry').default(false).notNull(),
    defaultValidityDays: integer('default_validity_days'),
    requiresEvidence: boolean('requires_evidence').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deactivationReason: text('deactivation_reason'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('skill_defs_code_lower_uq').on(sql`lower(${table.skillCode})`),
    check('skill_defs_code_nonempty_chk', sql`length(btrim(${table.skillCode})) >= 2`),
    check('skill_defs_code_upper_chk', sql`${table.skillCode} = upper(btrim(${table.skillCode}))`),
    check('skill_defs_name_nonempty_chk', sql`length(btrim(${table.skillName})) >= 2`),
    check(
      'skill_defs_validity_days_pos_chk',
      sql`${table.defaultValidityDays} IS NULL OR ${table.defaultValidityDays} > 0`,
    ),
    check(
      'skill_defs_deact_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
    index('skill_defs_cat_active_idx').on(table.categoryId, table.isActive),
    index('skill_defs_scale_idx').on(table.proficiencyScaleId),
  ],
);

/**
 * Employee Skill Records with Submission, Independent Verification, Expiry & Renewal History.
 */
export const employeeSkills = pgTable(
  'employee_skills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employeeProfiles.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    proficiencyLevelId: uuid('proficiency_level_id')
      .notNull()
      .references(() => skillProficiencyLevels.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    assessmentDate: date('assessment_date').notNull(),
    expiryDate: date('expiry_date'),
    status: employeeSkillStatusEnum('status').default('DRAFT').notNull(),
    competencyNotes: text('competency_notes'),
    submittedBy: uuid('submitted_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    submissionNotes: text('submission_notes'),
    verifiedBy: uuid('verified_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verificationReason: text('verification_reason'),
    rejectedBy: uuid('rejected_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    revokedBy: uuid('revoked_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revocationReason: text('revocation_reason'),
    supersedesRecordId: uuid('supersedes_record_id').references(
      (): AnyPgColumn => employeeSkills.id,
      { onDelete: 'set null', onUpdate: 'cascade' },
    ),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    supersededBy: uuid('superseded_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('employee_skills_one_open_per_emp_skill_uq')
      .on(table.employeeId, table.skillId)
      .where(sql`${table.status} IN ('DRAFT', 'PENDING_VERIFICATION', 'VERIFIED')`),
    check(
      'employee_skills_expiry_ge_assessment_chk',
      sql`${table.expiryDate} IS NULL OR ${table.expiryDate} >= ${table.assessmentDate}`,
    ),
    check(
      'employee_skills_no_self_verify_chk',
      sql`${table.verifiedBy} IS NULL OR ((${table.createdBy} IS NULL OR ${table.verifiedBy} <> ${table.createdBy}) AND (${table.submittedBy} IS NULL OR ${table.verifiedBy} <> ${table.submittedBy}))`,
    ),
    index('employee_skills_emp_status_idx').on(table.employeeId, table.status),
    index('employee_skills_skill_status_idx').on(table.skillId, table.status),
    index('employee_skills_expiry_idx').on(table.expiryDate, table.status),
  ],
);

/**
 * Private Document Vault Attachments for Employee Skill Evidence & Verification.
 */
export const employeeSkillDocuments = pgTable(
  'employee_skill_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeSkillId: uuid('employee_skill_id')
      .notNull()
      .references(() => employeeSkills.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentKind: employeeSkillDocumentKindEnum('document_kind').notNull(),
    remarks: text('remarks'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('employee_skill_docs_rec_doc_uq').on(table.employeeSkillId, table.documentId),
    index('employee_skill_docs_rec_idx').on(table.employeeSkillId),
    index('employee_skill_docs_doc_idx').on(table.documentId),
  ],
);
