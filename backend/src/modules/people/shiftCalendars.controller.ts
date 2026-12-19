import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  shiftCalendarService,
  type ShiftCalendarService,
} from './shiftCalendars.service.js';
import type { ShiftCalendarActorContext } from './shiftCalendars.types.js';
import type {
  ActivateCalendarInput,
  CancelHolidayInput,
  CloseCalendarBindingInput,
  CreateCalendarInput,
  CreateExceptionInput,
  CreateHolidayInput,
  CreateShiftScheduleInput,
  CreateWeeklyOffRuleInput,
  DeactivateCalendarInput,
  ListCalendarRulesQuery,
  ListCalendarsQuery,
  ResolveCalendarQuery,
  RevokeExceptionInput,
  UpdateCalendarInput,
} from './shiftCalendars.validation.js';

function getActor(req: Request): ShiftCalendarActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createShiftCalendarController(
  service: ShiftCalendarService = shiftCalendarService,
) {
  return {
    listCalendars: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = req.query as unknown as ListCalendarsQuery;
      const result = await service.listCalendars(query, actor);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createCalendar: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createCalendar(req.body as CreateCalendarInput, actor);
      res.status(201).json({ success: true, data });
    }),

    getCalendarById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.getCalendarById(calendarId, actor);
      res.status(200).json({ success: true, data });
    }),

    updateCalendar: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.updateCalendar(calendarId, req.body as UpdateCalendarInput, actor);
      res.status(200).json({ success: true, data });
    }),

    activateCalendar: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.activateCalendar(
        calendarId,
        req.body as ActivateCalendarInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    deactivateCalendar: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.deactivateCalendar(
        calendarId,
        req.body as DeactivateCalendarInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    listWeeklyOffRules: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const result = await service.listWeeklyOffRules(
        calendarId,
        req.query as unknown as ListCalendarRulesQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createWeeklyOffRule: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.createWeeklyOffRule(
        calendarId,
        req.body as CreateWeeklyOffRuleInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    closeWeeklyOffRule: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId, ruleId } = req.params as { calendarId: string; ruleId: string };
      const data = await service.closeWeeklyOffRule(
        calendarId,
        ruleId,
        req.body as CloseCalendarBindingInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    listShiftSchedules: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const result = await service.listShiftSchedules(
        calendarId,
        req.query as unknown as ListCalendarRulesQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createShiftSchedule: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.createShiftSchedule(
        calendarId,
        req.body as CreateShiftScheduleInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    closeShiftSchedule: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId, scheduleId } = req.params as { calendarId: string; scheduleId: string };
      const data = await service.closeShiftSchedule(
        calendarId,
        scheduleId,
        req.body as CloseCalendarBindingInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    listHolidays: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const result = await service.listHolidays(
        calendarId,
        req.query as unknown as ListCalendarRulesQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createHoliday: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.createHoliday(
        calendarId,
        req.body as CreateHolidayInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    cancelHoliday: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId, holidayId } = req.params as { calendarId: string; holidayId: string };
      const data = await service.cancelHoliday(
        calendarId,
        holidayId,
        req.body as CancelHolidayInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    listExceptions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const result = await service.listExceptions(
        calendarId,
        req.query as unknown as ListCalendarRulesQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createException: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.createException(
        calendarId,
        req.body as CreateExceptionInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    revokeException: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId, exceptionId } = req.params as {
        calendarId: string;
        exceptionId: string;
      };
      const data = await service.revokeException(
        calendarId,
        exceptionId,
        req.body as RevokeExceptionInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    resolveDates: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { calendarId } = req.params as { calendarId: string };
      const data = await service.resolveDates(
        calendarId,
        req.query as unknown as ResolveCalendarQuery,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const shiftCalendarController = createShiftCalendarController();
