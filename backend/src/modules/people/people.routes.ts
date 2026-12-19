import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createEmployeeRoutes, employeeController } from '../admin/index.js';
import { createPeopleController, peopleController } from './people.controller.js';
import { listOperationalEmployeesValidation } from './people.validation.js';
import {
  createShiftAssignmentController,
  shiftAssignmentController,
} from './shiftAssignments.controller.js';
import {
  assignmentEmployeeParamSchema,
  assignmentIdParamSchema,
  assignmentShiftParamSchema,
  bulkCreateShiftAssignmentValidation,
  cancelShiftAssignmentValidation,
  closeShiftAssignmentValidation,
  createShiftAssignmentValidation,
  listShiftAssignmentsValidation,
  resolveSelfShiftAssignmentValidation,
  resolveShiftAssignmentValidation,
  supersedeShiftAssignmentValidation,
} from './shiftAssignments.validation.js';
import { createShiftController, shiftController } from './shifts.controller.js';
import {
  activateShiftValidation,
  createShiftValidation,
  deactivateShiftValidation,
  listShiftsValidation,
  shiftIdParamValidation,
  updateShiftValidation,
} from './shifts.validation.js';
import {
  createShiftCalendarController,
  shiftCalendarController,
} from './shiftCalendars.controller.js';
import {
  activateCalendarValidation,
  calendarIdParamValidation,
  cancelHolidayValidation,
  closeShiftScheduleValidation,
  closeWeeklyOffValidation,
  createCalendarValidation,
  createExceptionValidation,
  createHolidayValidation,
  createShiftScheduleValidation,
  createWeeklyOffValidation,
  deactivateCalendarValidation,
  listCalendarsValidation,
  listCalendarSubresourceValidation,
  resolveCalendarValidation,
  revokeExceptionValidation,
  updateCalendarValidation,
} from './shiftCalendars.validation.js';
import { createSkillController, skillController } from './skills.controller.js';
import {
  categoryIdParamValidation,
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
  recordIdParamValidation,
  renewEmployeeSkillBodySchema,
  revokeEmployeeSkillBodySchema,
  scaleIdParamValidation,
  skillDocumentParamValidation,
  skillIdParamValidation,
  skillMatrixQuerySchema,
  submitEmployeeSkillBodySchema,
  updateEmployeeSkillBodySchema,
  updateProficiencyScaleBodySchema,
  updateSkillCategoryBodySchema,
  updateSkillDefinitionBodySchema,
  uploadSkillDocumentValidation,
  verifyEmployeeSkillBodySchema,
} from './skills.validation.js';

export interface PeopleRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  empController?: ReturnType<typeof import('../admin/index.js').createEmployeeController>;
  opsController?: ReturnType<typeof createPeopleController>;
  shiftCtrl?: ReturnType<typeof createShiftController>;
  calCtrl?: ReturnType<typeof createShiftCalendarController>;
  assignCtrl?: ReturnType<typeof createShiftAssignmentController>;
  skillCtrl?: ReturnType<typeof createSkillController>;
}

/**
 * Module 21 — People, Employees, Shifts & Skill Matrix router (`/api/v1/people`).
 * - `/employees` reuses the canonical HR directory endpoints and permissions.
 * - `/operational-employees` provides a restricted PII-free lookup for active
 *   operational assignment workflows gated strictly on `people.operational_directory.read`.
 * - `/shifts` manages operational shift definitions, revisions, and ordered break intervals.
 * - `/shift-calendars` manages calendars, weekly-off rules, schedules, holidays, exceptions, and resolution.
 */
export function createPeopleRoutes(deps: PeopleRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const opsController = deps.opsController ?? peopleController;
  const empController = deps.empController ?? employeeController;
  const sCtrl = deps.shiftCtrl ?? shiftController;
  const cCtrl = deps.calCtrl ?? shiftCalendarController;
  const aCtrl = deps.assignCtrl ?? shiftAssignmentController;
  const skCtrl = deps.skillCtrl ?? skillController;

  router.get(
    '/operational-employees',
    auth,
    permission('people.operational_directory.read'),
    validateRequest(listOperationalEmployeesValidation),
    opsController.listOperationalEmployees,
  );

  // Shift Definitions & Break Management (Phase 21B.1)
  router.get(
    '/shifts',
    auth,
    permission('people.shifts.read'),
    validateRequest(listShiftsValidation),
    sCtrl.listShifts,
  );
  router.post(
    '/shifts',
    auth,
    csrf,
    permission('people.shifts.manage'),
    validateRequest(createShiftValidation),
    sCtrl.createShift,
  );
  router.get(
    '/shifts/:shiftId',
    auth,
    permission('people.shifts.read'),
    validateRequest(shiftIdParamValidation),
    sCtrl.getShiftById,
  );
  router.get(
    '/shifts/:shiftId/revisions',
    auth,
    permission('people.shifts.read'),
    validateRequest(shiftIdParamValidation),
    sCtrl.listShiftRevisions,
  );
  router.patch(
    '/shifts/:shiftId',
    auth,
    csrf,
    permission('people.shifts.manage'),
    validateRequest(updateShiftValidation),
    sCtrl.updateShift,
  );
  router.post(
    '/shifts/:shiftId/activate',
    auth,
    csrf,
    permission('people.shifts.manage'),
    validateRequest(activateShiftValidation),
    sCtrl.activateShift,
  );
  router.post(
    '/shifts/:shiftId/deactivate',
    auth,
    csrf,
    permission('people.shifts.manage'),
    validateRequest(deactivateShiftValidation),
    sCtrl.deactivateShift,
  );

  // Shift Calendars, Weekly Offs, Shift Schedules, Holidays & Exceptions (Phase 21B.2.1)
  router.get(
    '/shift-calendars',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(listCalendarsValidation),
    cCtrl.listCalendars,
  );
  router.post(
    '/shift-calendars',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(createCalendarValidation),
    cCtrl.createCalendar,
  );
  router.get(
    '/shift-calendars/:calendarId',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(calendarIdParamValidation),
    cCtrl.getCalendarById,
  );
  router.patch(
    '/shift-calendars/:calendarId',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(updateCalendarValidation),
    cCtrl.updateCalendar,
  );
  router.post(
    '/shift-calendars/:calendarId/activate',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(activateCalendarValidation),
    cCtrl.activateCalendar,
  );
  router.post(
    '/shift-calendars/:calendarId/deactivate',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(deactivateCalendarValidation),
    cCtrl.deactivateCalendar,
  );
  router.get(
    '/shift-calendars/:calendarId/weekly-offs',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(listCalendarSubresourceValidation),
    cCtrl.listWeeklyOffRules,
  );
  router.post(
    '/shift-calendars/:calendarId/weekly-offs',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(createWeeklyOffValidation),
    cCtrl.createWeeklyOffRule,
  );
  router.post(
    '/shift-calendars/:calendarId/weekly-offs/:ruleId/close',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(closeWeeklyOffValidation),
    cCtrl.closeWeeklyOffRule,
  );
  router.get(
    '/shift-calendars/:calendarId/shift-schedules',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(listCalendarSubresourceValidation),
    cCtrl.listShiftSchedules,
  );
  router.post(
    '/shift-calendars/:calendarId/shift-schedules',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(createShiftScheduleValidation),
    cCtrl.createShiftSchedule,
  );
  router.post(
    '/shift-calendars/:calendarId/shift-schedules/:scheduleId/close',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(closeShiftScheduleValidation),
    cCtrl.closeShiftSchedule,
  );
  router.get(
    '/shift-calendars/:calendarId/holidays',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(listCalendarSubresourceValidation),
    cCtrl.listHolidays,
  );
  router.post(
    '/shift-calendars/:calendarId/holidays',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(createHolidayValidation),
    cCtrl.createHoliday,
  );
  router.post(
    '/shift-calendars/:calendarId/holidays/:holidayId/cancel',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(cancelHolidayValidation),
    cCtrl.cancelHoliday,
  );
  router.get(
    '/shift-calendars/:calendarId/exceptions',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(listCalendarSubresourceValidation),
    cCtrl.listExceptions,
  );
  router.post(
    '/shift-calendars/:calendarId/exceptions',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(createExceptionValidation),
    cCtrl.createException,
  );
  router.post(
    '/shift-calendars/:calendarId/exceptions/:exceptionId/revoke',
    auth,
    csrf,
    permission('people.shift_calendars.manage'),
    validateRequest(revokeExceptionValidation),
    cCtrl.revokeException,
  );
  router.get(
    '/shift-calendars/:calendarId/resolve',
    auth,
    permission('people.shift_calendars.read'),
    validateRequest(resolveCalendarValidation),
    cCtrl.resolveDates,
  );

  // Employee Shift Assignments (Module 21)
  router.get(
    '/shift-assignments',
    auth,
    permission('people.shift_assignments.read'),
    validateRequest(listShiftAssignmentsValidation),
    aCtrl.listAssignments,
  );
  router.get(
    '/shift-assignments/resolve',
    auth,
    permission('people.shift_assignments.read'),
    validateRequest(resolveShiftAssignmentValidation),
    aCtrl.resolveAssignmentDates,
  );
  router.get(
    '/shift-assignments/by-employee/:employeeId',
    auth,
    permission('people.shift_assignments.read'),
    validateRequest(assignmentEmployeeParamSchema),
    aCtrl.listAssignmentsByEmployee,
  );
  router.get(
    '/shift-assignments/by-shift/:shiftId',
    auth,
    permission('people.shift_assignments.read'),
    validateRequest(assignmentShiftParamSchema),
    aCtrl.listAssignmentsByShift,
  );
  router.get(
    '/shift-assignments/:assignmentId',
    auth,
    permission('people.shift_assignments.read'),
    validateRequest(assignmentIdParamSchema),
    aCtrl.getAssignmentById,
  );
  router.post(
    '/shift-assignments',
    auth,
    csrf,
    permission('people.shift_assignments.manage'),
    validateRequest(createShiftAssignmentValidation),
    aCtrl.createAssignment,
  );
  router.post(
    '/shift-assignments/bulk',
    auth,
    csrf,
    permission('people.shift_assignments.manage'),
    validateRequest(bulkCreateShiftAssignmentValidation),
    aCtrl.bulkCreateAssignments,
  );
  router.post(
    '/shift-assignments/:assignmentId/supersede',
    auth,
    csrf,
    permission('people.shift_assignments.manage'),
    validateRequest(supersedeShiftAssignmentValidation),
    aCtrl.supersedeAssignment,
  );
  router.post(
    '/shift-assignments/:assignmentId/close',
    auth,
    csrf,
    permission('people.shift_assignments.manage'),
    validateRequest(closeShiftAssignmentValidation),
    aCtrl.closeAssignment,
  );
  router.post(
    '/shift-assignments/:assignmentId/cancel',
    auth,
    csrf,
    permission('people.shift_assignments.manage'),
    validateRequest(cancelShiftAssignmentValidation),
    aCtrl.cancelAssignment,
  );

  // Self-service Operational Reads (scoped strictly to authenticated user's employee profile)
  router.get(
    '/my/shift-assignments',
    auth,
    anyPermission(['people.shift_assignments.read', 'people.shift_assignments.read_self']),
    validateRequest(listShiftAssignmentsValidation),
    aCtrl.listMyAssignments,
  );
  router.get(
    '/my/shift-assignments/resolve',
    auth,
    anyPermission(['people.shift_assignments.read', 'people.shift_assignments.read_self']),
    validateRequest(resolveSelfShiftAssignmentValidation),
    aCtrl.resolveMyAssignmentDates,
  );
  router.get(
    '/my/skills',
    auth,
    anyPermission(['people.skills.read', 'people.skills.read_self']),
    validateRequest({ query: listEmployeeSkillsQuerySchema }),
    skCtrl.listMySkills,
  );

  // Skill Matrix & Verification (Module 21)
  router.get(
    '/skills/categories',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    validateRequest({ query: listSkillCategoriesQuerySchema }),
    skCtrl.listCategories,
  );
  router.post(
    '/skills/categories',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ body: createSkillCategoryBodySchema }),
    skCtrl.createCategory,
  );
  router.patch(
    '/skills/categories/:categoryId',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({
      params: categoryIdParamValidation.params,
      body: updateSkillCategoryBodySchema,
    }),
    skCtrl.updateCategory,
  );
  router.post(
    '/skills/categories/:categoryId/deactivate',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({
      params: categoryIdParamValidation.params,
      body: deactivateWithReasonBodySchema,
    }),
    skCtrl.deactivateCategory,
  );

  router.get(
    '/skills/proficiency-scales',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    skCtrl.listProficiencyScales,
  );
  router.post(
    '/skills/proficiency-scales',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ body: createProficiencyScaleBodySchema }),
    skCtrl.createProficiencyScale,
  );
  router.patch(
    '/skills/proficiency-scales/:scaleId',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({
      params: scaleIdParamValidation.params,
      body: updateProficiencyScaleBodySchema,
    }),
    skCtrl.updateProficiencyScale,
  );

  router.get(
    '/skills/definitions',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    validateRequest({ query: listSkillDefinitionsQuerySchema }),
    skCtrl.listSkillDefinitions,
  );
  router.post(
    '/skills/definitions',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ body: createSkillDefinitionBodySchema }),
    skCtrl.createSkillDefinition,
  );
  router.get(
    '/skills/definitions/:skillId',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    validateRequest(skillIdParamValidation),
    skCtrl.getSkillDefinitionById,
  );
  router.patch(
    '/skills/definitions/:skillId',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: skillIdParamValidation.params, body: updateSkillDefinitionBodySchema }),
    skCtrl.updateSkillDefinition,
  );
  router.post(
    '/skills/definitions/:skillId/activate',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest(skillIdParamValidation),
    skCtrl.activateSkillDefinition,
  );
  router.post(
    '/skills/definitions/:skillId/deactivate',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: skillIdParamValidation.params, body: deactivateWithReasonBodySchema }),
    skCtrl.deactivateSkillDefinition,
  );

  router.get(
    '/skills/matrix',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify']),
    validateRequest({ query: skillMatrixQuerySchema }),
    skCtrl.getSkillMatrix,
  );
  router.get(
    '/skills/reports/expiring',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify']),
    validateRequest({ query: expiringSkillsQuerySchema }),
    skCtrl.getExpiringSkillsReport,
  );
  router.get(
    '/skills/reports/missing',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify']),
    validateRequest({ query: missingSkillsQuerySchema }),
    skCtrl.getMissingSkillsReport,
  );
  router.get(
    '/skills/verification-queue',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify']),
    validateRequest({ query: listEmployeeSkillsQuerySchema }),
    skCtrl.listVerificationQueue,
  );

  router.get(
    '/skills/employee-skills',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify']),
    validateRequest({ query: listEmployeeSkillsQuerySchema }),
    skCtrl.listEmployeeSkills,
  );
  router.post(
    '/skills/employee-skills',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ body: createEmployeeSkillBodySchema }),
    skCtrl.addEmployeeSkill,
  );
  router.get(
    '/skills/employee-skills/:recordId',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    validateRequest(recordIdParamValidation),
    skCtrl.getEmployeeSkillById,
  );
  router.patch(
    '/skills/employee-skills/:recordId',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: recordIdParamValidation.params, body: updateEmployeeSkillBodySchema }),
    skCtrl.updateEmployeeSkillDraft,
  );
  router.post(
    '/skills/employee-skills/:recordId/submit',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: recordIdParamValidation.params, body: submitEmployeeSkillBodySchema }),
    skCtrl.submitEmployeeSkill,
  );
  router.post(
    '/skills/employee-skills/:recordId/verify',
    auth,
    csrf,
    permission('people.skills.verify'),
    validateRequest({ params: recordIdParamValidation.params, body: verifyEmployeeSkillBodySchema }),
    skCtrl.verifyEmployeeSkill,
  );
  router.post(
    '/skills/employee-skills/:recordId/renew',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: recordIdParamValidation.params, body: renewEmployeeSkillBodySchema }),
    skCtrl.renewEmployeeSkill,
  );
  router.post(
    '/skills/employee-skills/:recordId/revoke',
    auth,
    csrf,
    permission('people.skills.manage'),
    validateRequest({ params: recordIdParamValidation.params, body: revokeEmployeeSkillBodySchema }),
    skCtrl.revokeEmployeeSkill,
  );
  router.post(
    '/skills/employee-skills/:recordId/documents',
    auth,
    csrf,
    anyPermission(['people.skills.manage', 'people.skills.verify']),
    validateRequest(uploadSkillDocumentValidation),
    skCtrl.uploadDocument,
  );
  router.get(
    '/skills/employee-skills/:recordId/documents/:documentId/download',
    auth,
    anyPermission(['people.skills.read', 'people.skills.verify', 'people.skills.read_self']),
    validateRequest(skillDocumentParamValidation),
    skCtrl.downloadDocument,
  );

  router.use('/employees', createEmployeeRoutes(empController));
  return router;
}

export const peopleRoutes = createPeopleRoutes();
