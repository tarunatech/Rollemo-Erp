import { z } from 'zod';
import { isValidIsoCalendarDate } from './shifts.time.js';
import {
  EMPLOYEE_SKILL_DOCUMENT_KINDS,
  EMPLOYEE_SKILL_STATUSES,
  SKILL_VERIFICATION_DECISIONS,
} from './skills.types.js';

const uuidSchema = z.string().uuid('Invalid UUID identifier');

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date');

function optionalNullableTrimmedString(maxLen: number) {
  return z
    .union([z.string().trim().max(maxLen), z.null()])
    .transform((val) => {
      if (val === null || val === '') return null;
      return val;
    })
    .optional();
}

const codeSchema = (label: string) =>
  z
    .string()
    .trim()
    .min(2, `${label} must be at least 2 characters`)
    .max(32, `${label} must not exceed 32 characters`)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, `${label} must use letters, digits, hyphens, or underscores`)
    .transform((v) => v.toUpperCase());

const reasonRequiredSchema = z
  .string()
  .trim()
  .min(3, 'Reason must be at least 3 characters')
  .max(500);

export const listSkillCategoriesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: z.string().trim().min(1).max(120).optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
  })
  .strict();

export const createSkillCategoryBodySchema = z
  .object({
    categoryCode: codeSchema('Category code'),
    categoryName: z.string().trim().min(2).max(120),
    description: optionalNullableTrimmedString(1000),
    displayOrder: z.coerce.number().int().min(1).max(999).default(1),
  })
  .strict();

export const updateSkillCategoryBodySchema = z
  .object({
    categoryName: z.string().trim().min(2).max(120).optional(),
    description: optionalNullableTrimmedString(1000),
    displayOrder: z.coerce.number().int().min(1).max(999).optional(),
  })
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Provide at least one field');

export const deactivateWithReasonBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

export const proficiencyLevelInputSchema = z
  .object({
    levelRank: z.coerce.number().int().min(1).max(20),
    levelCode: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Level code must use alphanumeric, - or _')
      .transform((v) => v.toUpperCase()),
    levelName: z.string().trim().min(1).max(100),
    description: optionalNullableTrimmedString(500),
  })
  .strict();

export const createProficiencyScaleBodySchema = z
  .object({
    scaleCode: codeSchema('Scale code'),
    scaleName: z.string().trim().min(2).max(120),
    description: optionalNullableTrimmedString(1000),
    isDefault: z.boolean().default(false),
    levels: z.array(proficiencyLevelInputSchema).min(2, 'Provide at least 2 proficiency levels').max(20),
  })
  .strict()
  .superRefine((data, ctx) => {
    const ranks = new Set<number>();
    const codes = new Set<string>();
    for (const lvl of data.levels) {
      if (ranks.has(lvl.levelRank)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate levelRank ${lvl.levelRank}`,
          path: ['levels'],
        });
      }
      ranks.add(lvl.levelRank);
      if (codes.has(lvl.levelCode.toLowerCase())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate levelCode ${lvl.levelCode}`,
          path: ['levels'],
        });
      }
      codes.add(lvl.levelCode.toLowerCase());
    }
  });

export const updateProficiencyScaleBodySchema = z
  .object({
    scaleName: z.string().trim().min(2).max(120).optional(),
    description: optionalNullableTrimmedString(1000),
    isDefault: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Provide at least one field');

export const listSkillDefinitionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    categoryId: uuidSchema.optional(),
    search: z.string().trim().min(1).max(120).optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
  })
  .strict();

export const createSkillDefinitionBodySchema = z
  .object({
    categoryId: uuidSchema,
    proficiencyScaleId: uuidSchema,
    skillCode: codeSchema('Skill code'),
    skillName: z.string().trim().min(2).max(150),
    description: optionalNullableTrimmedString(1000),
    requiresVerification: z.boolean().default(true),
    requiresExpiry: z.boolean().default(false),
    defaultValidityDays: z.union([z.coerce.number().int().min(1).max(3650), z.null()]).optional(),
    requiresEvidence: z.boolean().default(false),
  })
  .strict();

export const updateSkillDefinitionBodySchema = z
  .object({
    categoryId: uuidSchema.optional(),
    skillName: z.string().trim().min(2).max(150).optional(),
    description: optionalNullableTrimmedString(1000),
    requiresVerification: z.boolean().optional(),
    requiresExpiry: z.boolean().optional(),
    defaultValidityDays: z.union([z.coerce.number().int().min(1).max(3650), z.null()]).optional(),
    requiresEvidence: z.boolean().optional(),
  })
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Provide at least one updatable field');

export const listEmployeeSkillsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    employeeId: uuidSchema.optional(),
    skillId: uuidSchema.optional(),
    categoryId: uuidSchema.optional(),
    department: z.string().trim().min(1).max(120).optional(),
    status: z.enum(EMPLOYEE_SKILL_STATUSES).optional(),
    verifiedOnly: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    search: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const createEmployeeSkillBodySchema = z
  .object({
    employeeId: uuidSchema,
    skillId: uuidSchema,
    proficiencyLevelId: uuidSchema,
    assessmentDate: isoDateSchema,
    expiryDate: z.union([isoDateSchema, z.null()]).optional(),
    competencyNotes: optionalNullableTrimmedString(1000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.expiryDate && data.expiryDate < data.assessmentDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'expiryDate cannot be earlier than assessmentDate',
        path: ['expiryDate'],
      });
    }
  });

export const updateEmployeeSkillBodySchema = z
  .object({
    proficiencyLevelId: uuidSchema.optional(),
    assessmentDate: isoDateSchema.optional(),
    expiryDate: z.union([isoDateSchema, z.null()]).optional(),
    competencyNotes: optionalNullableTrimmedString(1000),
  })
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), 'Provide at least one field');

export const submitEmployeeSkillBodySchema = z
  .object({
    submissionNotes: optionalNullableTrimmedString(500),
  })
  .strict();

export const verifyEmployeeSkillBodySchema = z
  .object({
    decision: z.enum(SKILL_VERIFICATION_DECISIONS),
    reason: reasonRequiredSchema,
  })
  .strict();

export const renewEmployeeSkillBodySchema = z
  .object({
    proficiencyLevelId: uuidSchema,
    assessmentDate: isoDateSchema,
    expiryDate: z.union([isoDateSchema, z.null()]).optional(),
    competencyNotes: optionalNullableTrimmedString(1000),
    renewalReason: reasonRequiredSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.expiryDate && data.expiryDate < data.assessmentDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'expiryDate cannot be earlier than assessmentDate',
        path: ['expiryDate'],
      });
    }
  });

export const revokeEmployeeSkillBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

export const skillMatrixQuerySchema = z
  .object({
    department: z.string().trim().min(1).max(120).optional(),
    categoryId: uuidSchema.optional(),
    skillId: uuidSchema.optional(),
    search: z.string().trim().min(1).max(120).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const expiringSkillsQuerySchema = z
  .object({
    withinDays: z.coerce.number().int().min(0).max(365).default(30),
    includeExpired: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .default(true),
    department: z.string().trim().min(1).max(120).optional(),
    skillId: uuidSchema.optional(),
  })
  .strict();

export const missingSkillsQuerySchema = z
  .object({
    department: z.string().trim().min(1).max(120).optional(),
    categoryId: uuidSchema.optional(),
    skillIds: z
      .union([
        z.array(uuidSchema),
        z
          .string()
          .trim()
          .transform((s) =>
            s
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
          )
          .pipe(z.array(uuidSchema)),
      ])
      .optional(),
    requireVerified: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .default(true),
  })
  .strict();

export const uploadSkillDocumentQuerySchema = z
  .object({
    documentKind: z.enum(EMPLOYEE_SKILL_DOCUMENT_KINDS).default('ASSESSMENT_EVIDENCE'),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict();

export const categoryIdParamValidation = { params: z.object({ categoryId: uuidSchema }).strict() };
export const scaleIdParamValidation = { params: z.object({ scaleId: uuidSchema }).strict() };
export const skillIdParamValidation = { params: z.object({ skillId: uuidSchema }).strict() };
export const recordIdParamValidation = { params: z.object({ recordId: uuidSchema }).strict() };
export const skillDocumentParamValidation = {
  params: z.object({ recordId: uuidSchema, documentId: uuidSchema }).strict(),
};

export const uploadSkillDocumentValidation = {
  params: recordIdParamValidation.params,
  query: uploadSkillDocumentQuerySchema,
};

export type ListSkillCategoriesQuery = z.infer<typeof listSkillCategoriesQuerySchema>;
export type CreateSkillCategoryInput = z.infer<typeof createSkillCategoryBodySchema>;
export type UpdateSkillCategoryInput = z.infer<typeof updateSkillCategoryBodySchema>;
export type DeactivateWithReasonInput = z.infer<typeof deactivateWithReasonBodySchema>;
export type CreateProficiencyScaleInput = z.infer<typeof createProficiencyScaleBodySchema>;
export type UpdateProficiencyScaleInput = z.infer<typeof updateProficiencyScaleBodySchema>;
export type ListSkillDefinitionsQuery = z.infer<typeof listSkillDefinitionsQuerySchema>;
export type CreateSkillDefinitionInput = z.infer<typeof createSkillDefinitionBodySchema>;
export type UpdateSkillDefinitionInput = z.infer<typeof updateSkillDefinitionBodySchema>;
export type ListEmployeeSkillsQuery = z.infer<typeof listEmployeeSkillsQuerySchema>;
export type CreateEmployeeSkillInput = z.infer<typeof createEmployeeSkillBodySchema>;
export type UpdateEmployeeSkillInput = z.infer<typeof updateEmployeeSkillBodySchema>;
export type SubmitEmployeeSkillInput = z.infer<typeof submitEmployeeSkillBodySchema>;
export type VerifyEmployeeSkillInput = z.infer<typeof verifyEmployeeSkillBodySchema>;
export type RenewEmployeeSkillInput = z.infer<typeof renewEmployeeSkillBodySchema>;
export type RevokeEmployeeSkillInput = z.infer<typeof revokeEmployeeSkillBodySchema>;
export type SkillMatrixQuery = z.infer<typeof skillMatrixQuerySchema>;
export type ExpiringSkillsQuery = z.infer<typeof expiringSkillsQuerySchema>;
export type MissingSkillsQuery = z.infer<typeof missingSkillsQuerySchema>;
export type UploadSkillDocumentQuery = z.infer<typeof uploadSkillDocumentQuerySchema>;
