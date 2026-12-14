import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  storedDocumentService,
  type createStoredDocumentService,
} from './storedDocument.service.js';

export const documentIdParamValidation = {
  params: z.object({
    documentId: z.string().uuid(),
  }),
};

export function createStoredDocumentController(service = storedDocumentService) {
  return {
    download: asyncHandler(async (req: Request, res: Response) => {
      const { record, buffer } = await service.getDocumentForDownload(
        String(req.params.documentId),
      );
      res.setHeader('Content-Type', record.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${record.originalFileName.replace(/"/g, '')}"`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    }),
  };
}

export const storedDocumentController = createStoredDocumentController();
