import type { Request, Response } from 'express';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import { receiveUploadedXlsx } from './itemMasterImportUpload.js';
import {
  itemMasterImportCommitService,
} from './itemMasterImportCommit.service.js';
import {
  itemMasterImportPreviewService,
  type PreviewDecisionInput,
} from './itemMasterImportPreview.service.js';

function getActor(req: Request) {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createItemMasterImportController(
  previewService = itemMasterImportPreviewService,
  getMaxFileSizeBytes: () => number = () => env.MAX_FILE_SIZE,
  commitService = itemMasterImportCommitService,
) {
  return {
    preview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const uploaded = await receiveUploadedXlsx(req, getMaxFileSizeBytes());
      const data = await previewService.previewWorkbook({
        buffer: uploaded.buffer,
        originalFilename: uploaded.originalFilename,
        sha256Checksum: uploaded.sha256Checksum,
        userId: actor.userId,
      });
      res.status(200).json({ success: true, data });
    }),

    getPreviewSlice: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = req.query as unknown as {
        section: 'materials' | 'sizes' | 'suppliers' | 'parts';
        page: number;
        limit: number;
      };
      const result = previewService.getStoredPreviewSlice({
        token: String(req.params.token),
        userId: actor.userId,
        section: query.section,
        page: query.page,
        limit: query.limit,
      });
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    updateDecisions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const body = req.body as { decisions: PreviewDecisionInput[] };
      const data = previewService.updatePreviewDecisions({
        token: String(req.params.token),
        userId: actor.userId,
        decisions: body.decisions,
      });
      res.status(200).json({ success: true, data });
    }),

    commit: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const body = req.body as {
        previewToken: string;
        decisions?: PreviewDecisionInput[];
      };
      const data = await commitService.commitImport({
        previewToken: body.previewToken,
        decisions: body.decisions,
        actor,
      });
      res.status(200).json({ success: true, data });
    }),
  };
}

export const itemMasterImportController = createItemMasterImportController();
