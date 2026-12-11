import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { UpsertDocumentSequenceInput } from './documentSequence.repository.js';
import { documentSequenceService } from './documentSequence.service.js';

export function createDocumentSequenceController(service = documentSequenceService) {
  return {
    list: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.listSequences();
      res.status(200).json({
        success: true,
        data,
      });
    }),

    upsert: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const input = req.body as UpsertDocumentSequenceInput;
      const data = await service.upsertSequence(input, {
        userId: req.user.id,
        ipAddress: req.ip ?? null,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      });
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const documentSequenceController = createDocumentSequenceController();
