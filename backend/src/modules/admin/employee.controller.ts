import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type {
  CreateEmployeeInput,
  EmployeeListFilters,
  UpdateEmployeeInput,
} from './employee.repository.js';
import { employeeService } from './employee.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createEmployeeController(service = employeeService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as EmployeeListFilters;
      const result = await service.listEmployees(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getEmployeeById(String(req.params.employeeId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as CreateEmployeeInput;
      const data = await service.createEmployee(input, getActor(req));
      res.status(201).json({
        success: true,
        data,
      });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as UpdateEmployeeInput;
      const data = await service.updateEmployee(
        String(req.params.employeeId),
        input,
        getActor(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const employeeController = createEmployeeController();
