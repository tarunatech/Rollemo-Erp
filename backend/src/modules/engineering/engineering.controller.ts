import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveAndStoreMultipartUpload } from '../documents/uploadStream.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import { engineeringService, type EngineeringService } from './engineering.service.js';
import {
  registerDrawingRevisionMetadataSchema,
  type AssignDfmReviewInput,
  type CreateDfmObservationInput,
  type ListDfmQueueQuery,
  type OptionalNoteInput,
  type ReasonRequiredInput,
  type RegisterExistingDocRevisionInput,
  type ReopenDfmReviewInput,
  type ResolveDfmObservationInput,
  type StartDfmReviewInput,
  type UpdateDfmAssessmentInput,
  type UpdateDfmObservationInput,
} from './engineering.validation.js';

function getActor(req: Request): ActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    isSuperAdmin: req.user.roles.some((role) => role.code === 'SUPER_ADMIN'),
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function getValidatedQuery<T>(req: Request, res: Response): T {
  return (res.locals.validatedQuery ?? req.query) as unknown as T;
}

const ALLOWED_REVISION_UPLOAD_FIELDS = [
  'seriesKey',
  'drawingType',
  'revisionCode',
  'changeSummary',
  'isCustomerSupplied',
] as const;

export function createEngineeringController(
  service: EngineeringService = engineeringService,
  maxFileSizeBytes: () => number = () => env.MAX_FILE_SIZE,
) {
  return {
    listQueue: asyncHandler(async (req: Request, res: Response) => {
      const query = getValidatedQuery<ListDfmQueueQuery>(req, res);
      const result = await service.listDfmQueue(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getItemContext: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getItemDfmContext(String(req.params.rfqItemId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    getReviewById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getReviewById(String(req.params.reviewId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    startReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqItemId = String(req.params.rfqItemId);
      const input = req.body as StartDfmReviewInput;
      const data = await service.startDfmReview(rfqItemId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    assignReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as AssignDfmReviewInput;
      const data = await service.assignDfmReview(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateAssessment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as UpdateDfmAssessmentInput;
      const data = await service.updateDfmAssessment(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    startReviewExecution: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as OptionalNoteInput;
      const data = await service.startReviewExecution(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    requestClarification: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as ReasonRequiredInput;
      const data = await service.requestClarification(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    resumeReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as OptionalNoteInput;
      const data = await service.resumeReviewAfterClarification(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    submitReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as OptionalNoteInput;
      const data = await service.submitDfmReview(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    approveReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as OptionalNoteInput;
      const data = await service.approveDfmReview(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    rejectReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as ReasonRequiredInput;
      const data = await service.rejectDfmReview(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    cancelReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as ReasonRequiredInput;
      const data = await service.cancelDfmReview(reviewId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    reopenReview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as ReopenDfmReviewInput;
      const data = await service.reopenDfmReview(reviewId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    listObservations: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.listObservations(String(req.params.reviewId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    createObservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const input = req.body as CreateDfmObservationInput;
      const data = await service.createObservation(reviewId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    updateObservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const observationId = String(req.params.observationId);
      const input = req.body as UpdateDfmObservationInput;
      const data = await service.updateObservation(reviewId, observationId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    resolveObservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const reviewId = String(req.params.reviewId);
      const observationId = String(req.params.observationId);
      const input = req.body as ResolveDfmObservationInput;
      const data = await service.resolveObservation(reviewId, observationId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listDrawingRevisions: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.listDrawingRevisions(String(req.params.rfqItemId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    registerExistingRevision: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqItemId = String(req.params.rfqItemId);
      const input = req.body as RegisterExistingDocRevisionInput;
      const data = await service.registerExistingDocumentAsRevision(rfqItemId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    uploadDrawingRevision: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqItemId = String(req.params.rfqItemId);

      await service.verifyBeforeDrawingUpload(rfqItemId);

      const uploaded = await receiveAndStoreMultipartUpload(req, {
        maxFileSizeBytes: maxFileSizeBytes(),
        storageProvider: service.getUploadStorageProvider(),
        allowedMetadataFields: ALLOWED_REVISION_UPLOAD_FIELDS,
      });

      const rawMeta = {
        ...(typeof req.query === 'object' && req.query ? req.query : {}),
        ...(uploaded.metadataFields ?? {}),
      };

      const parsedMeta = registerDrawingRevisionMetadataSchema.safeParse(rawMeta);
      if (!parsedMeta.success) {
        await service.compensateAbortedDrawingUpload(uploaded).catch(() => {});
        throw ApiError.badRequest('Validation failed', parsedMeta.error.flatten());
      }

      const data = await service.persistUploadedDrawingRevision(
        rfqItemId,
        uploaded,
        parsedMeta.data,
        actor,
      );
      res.status(201).json({
        success: true,
        data,
      });
    }),

    downloadDrawingRevision: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqItemId = String(req.params.rfqItemId);
      const revisionId = String(req.params.revisionId);
      const result = await service.prepareDrawingRevisionDownload(rfqItemId, revisionId, actor);

      const closeStreamAndHandle = () => {
        result.stream.destroy();
        void result.closeHandle().catch(() => {});
      };
      const onAbort = () => {
        closeStreamAndHandle();
      };
      const onResClose = () => {
        if (!res.writableEnded) {
          closeStreamAndHandle();
        }
      };

      try {
        res.setHeader('Content-Type', result.metadata.mimeType);
        res.setHeader('Content-Disposition', result.contentDisposition);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Length', String(result.metadata.fileSizeBytes));

        req.once('aborted', onAbort);
        res.once('close', onResClose);

        res.status(200);
        await pipeline(result.stream, res);
      } catch (err) {
        closeStreamAndHandle();
        if (!res.headersSent) {
          throw err;
        }
        res.destroy();
      } finally {
        req.removeListener('aborted', onAbort);
        res.removeListener('close', onResClose);
        await result.closeHandle().catch(() => {});
      }
    }),

    voidDrawingRevision: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqItemId = String(req.params.rfqItemId);
      const revisionId = String(req.params.revisionId);
      const input = req.body as ReasonRequiredInput;
      const data = await service.voidDrawingRevision(rfqItemId, revisionId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const engineeringController = createEngineeringController();
