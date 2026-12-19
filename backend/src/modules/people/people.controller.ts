import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { PeopleActorContext } from './people.authz.js';
import type { OperationalEmployeeListFilters } from './people.repository.js';
import { peopleService } from './people.service.js';

function getActor(req: Request): PeopleActorContext {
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

export function createPeopleController(service = peopleService) {
  return {
    listOperationalEmployees: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = req.query as unknown as OperationalEmployeeListFilters;
      const result = await service.listOperationalEmployees(query, actor);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),
  };
}

export const peopleController = createPeopleController();
