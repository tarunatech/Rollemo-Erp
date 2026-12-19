import { z } from 'zod';
import { EMPLOYMENT_STATUS_VALUES } from '../types/people.types';

const optionalUuidString = z
  .string()
  .trim()
  .refine(
    (val) => val === '' || /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val),
    'Linked user ID must be a valid UUID',
  );

export const peopleEmployeeFormSchema = z.object({
  employeeCode: z
    .string()
    .trim()
    .min(2, 'Employee code must be at least 2 characters')
    .max(50, 'Employee code cannot exceed 50 characters'),
  firstName: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(100, 'First name cannot exceed 100 characters'),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name is required')
    .max(100, 'Last name cannot exceed 100 characters'),
  designation: z.string().trim().max(120, 'Designation cannot exceed 120 characters').optional().or(z.literal('')),
  department: z.string().trim().max(120, 'Department cannot exceed 120 characters').optional().or(z.literal('')),
  phone: z.string().trim().max(30, 'Phone cannot exceed 30 characters').optional().or(z.literal('')),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(255, 'Email cannot exceed 255 characters')
    .optional()
    .or(z.literal('')),
  employmentStatus: z.enum(EMPLOYMENT_STATUS_VALUES),
  joinedAt: z.string().trim().optional().or(z.literal('')),
  userId: optionalUuidString.optional().or(z.literal('')),
});

export type PeopleEmployeeFormValues = z.infer<typeof peopleEmployeeFormSchema>;

const isoDateStr = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid YYYY-MM-DD date');

const clockTimeStr = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter HH:MM (24-hour)');

export const shiftFormSchema = z.object({
  shiftCode: z
    .string()
    .trim()
    .min(2, 'Shift code must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, digits, hyphens, or underscores'),
  shiftName: z.string().trim().min(2, 'Shift name is required').max(120),
  category: z.enum(['GENERAL', 'MORNING', 'EVENING', 'CUSTOM']),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  startTime: clockTimeStr,
  endTime: clockTimeStr,
  timezone: z.string().trim().min(2, 'IANA timezone is required').max(80),
  effectiveFrom: isoDateStr,
  effectiveTo: isoDateStr.optional().or(z.literal('')),
  changeReason: z.string().trim().max(500).optional().or(z.literal('')),
  breaks: z.array(
    z.object({
      breakName: z.string().trim().min(1, 'Break name required').max(100),
      startTime: clockTimeStr,
      endTime: clockTimeStr,
      isPaid: z.boolean(),
      displayOrder: z.number().int().min(1),
    }),
  ),
});

export const calendarFormSchema = z.object({
  calendarCode: z
    .string()
    .trim()
    .min(2, 'Calendar code must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, digits, hyphens, or underscores'),
  calendarName: z.string().trim().min(2, 'Calendar name is required').max(120),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  isDefault: z.boolean(),
  timezone: z.string().trim().min(2).max(80),
  effectiveFrom: isoDateStr,
  effectiveTo: isoDateStr.optional().or(z.literal('')),
});

export const shiftAssignmentFormSchema = z.object({
  employeeId: z.string().uuid('Select an active employee'),
  shiftDefinitionId: z.string().uuid('Select an active shift'),
  calendarId: z.string().uuid().optional().or(z.literal('')),
  effectiveFrom: isoDateStr,
  effectiveTo: isoDateStr.optional().or(z.literal('')),
  assignmentReason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});

export const skillCategoryFormSchema = z.object({
  categoryCode: z.string().trim().min(2, 'Code must be >= 2 chars').max(32),
  categoryName: z.string().trim().min(2, 'Category name required').max(120),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  displayOrder: z.coerce.number().int().min(1).max(999),
});

export const skillDefinitionFormSchema = z.object({
  categoryId: z.string().uuid('Select skill category'),
  proficiencyScaleId: z.string().uuid('Select proficiency scale'),
  skillCode: z.string().trim().min(2, 'Skill code must be >= 2 chars').max(32),
  skillName: z.string().trim().min(2, 'Skill name required').max(150),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  requiresVerification: z.boolean(),
  requiresExpiry: z.boolean(),
  defaultValidityDays: z.string().trim().optional().or(z.literal('')),
  requiresEvidence: z.boolean(),
});

export const employeeSkillFormSchema = z.object({
  employeeId: z.string().uuid('Select an active employee'),
  skillId: z.string().uuid('Select a skill'),
  proficiencyLevelId: z.string().uuid('Select a proficiency level'),
  assessmentDate: isoDateStr,
  expiryDate: isoDateStr.optional().or(z.literal('')),
  competencyNotes: z.string().trim().max(1000).optional().or(z.literal('')),
});
