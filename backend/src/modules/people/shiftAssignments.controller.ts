import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { PeopleActorContext } from './people.authz.js';
import {
  shiftAssignmentService,
  type ShiftAssignmentService,
} from './shiftAssignments.service.js';
import type {
  BulkCreateShiftAssignmentInput,
  CancelShiftAssignmentInput,
  CloseShiftAssignmentInput,
  CreateShiftAssignmentInput,
  ListShiftAssignmentsQuery,
  ResolveSelfShiftAssignmentQuery,
  ResolveShiftAssignmentQuery,
  SupersedeShiftAssignmentInput,
} from './shiftAssignments.validation.js';

function getActor(req: Request): PeopleActorContext {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createShiftAssignmentController(
  service: ShiftAssignmentService = shiftAssignmentService,
) {
  return {
    listAssignments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listAssignments(
        req.query as unknown as ListShiftAssignmentsQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    getAssignmentById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { assignmentId } = req.params as { assignmentId: string };
      const data = await service.getAssignmentById(assignmentId, actor);
      res.status(200).json({ success: true, data });
    }),

    listAssignmentsByEmployee: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { employeeId } = req.params as { employeeId: string };
      const result = await service.listAssignmentsByEmployee(
        employeeId,
        req.query as unknown as ListShiftAssignmentsQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    listAssignmentsByShift: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const result = await service.listAssignmentsByShift(
        shiftId,
        req.query as unknown as ListShiftAssignmentsQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    listMyAssignments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listMyAssignments(
        req.query as unknown as ListShiftAssignmentsQuery,
        actor,
      );
      res.status(200).json({
        success: true,
        data: { employee: result.employee, items: result.items },
        meta: result.meta,
      });
    }),

    resolveAssignmentDates: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.resolveAssignmentDates(
        req.query as unknown as ResolveShiftAssignmentQuery,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    resolveMyAssignmentDates: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.resolveMyAssignmentDates(
        req.query as unknown as ResolveSelfShiftAssignmentQuery,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    createAssignment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createAssignment(
        req.body as CreateShiftAssignmentInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    bulkCreateAssignments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.bulkCreateAssignments(
        req.body as BulkCreateShiftAssignmentInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    supersedeAssignment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { assignmentId } = req.params as { assignmentId: string };
      const data = await service.supersedeAssignment(
        assignmentId,
        req.body as SupersedeShiftAssignmentInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    closeAssignment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { assignmentId } = req.params as { assignmentId: string };
      const data = await service.closeAssignment(
        assignmentId,
        req.body as CloseShiftAssignmentInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    cancelAssignment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { assignmentId } = req.params as { assignmentId: string };
      const data = await service.cancelAssignment(
        assignmentId,
        req.body as CancelShiftAssignmentInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const shiftAssignmentController = createShiftAssignmentController();
