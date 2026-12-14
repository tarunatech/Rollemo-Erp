import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { DocumentListFilters } from './document.repository.js';
import { documentService } from './document.service.js';
import type { CommercialOwnerType, DocumentOwnerContext } from './ownershipAdapter.js';
import { receiveAndStoreMultipartUpload } from './uploadStream.service.js';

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

function buildOwnerContext(
  req: Request,
  ownerType: CommercialOwnerType,
  ownerIdParamName = 'ownerId',
): DocumentOwnerContext {
  const ownerId = String(req.params[ownerIdParamName]);
  const queryCustomerId =
    typeof req.query.customerId === 'string' && req.query.customerId.length > 0
      ? req.query.customerId
      : undefined;
  const queryRfqId =
    typeof req.query.rfqId === 'string' && req.query.rfqId.length > 0
      ? req.query.rfqId
      : undefined;

  return {
    ownerType,
    ownerId,
    expectedCustomerId: queryCustomerId,
    expectedRfqId: queryRfqId,
  };
}

type DocumentServiceInstance = typeof documentService;

export function createDocumentController(
  service: DocumentServiceInstance = documentService,
  maxFileSizeBytes: () => number = () => env.MAX_FILE_SIZE,
) {
  return {
    listForOwner(ownerType: CommercialOwnerType, ownerIdParamName = 'ownerId') {
      return asyncHandler(async (req: Request, res: Response) => {
        const ownerCtx = buildOwnerContext(req, ownerType, ownerIdParamName);
        const query = req.query as unknown as DocumentListFilters;
        const result = await service.listDocumentsForOwner(ownerCtx, {
          page: query.page ?? 1,
          limit: query.limit ?? 25,
        });
        res.status(200).json({
          success: true,
          data: result.items,
          meta: result.meta,
        });
      });
    },

    getMetadataForOwner(ownerType: CommercialOwnerType, ownerIdParamName = 'ownerId') {
      return asyncHandler(async (req: Request, res: Response) => {
        const ownerCtx = buildOwnerContext(req, ownerType, ownerIdParamName);
        const data = await service.getDocumentMetadataForOwner(
          ownerCtx,
          String(req.params.documentId),
        );
        res.status(200).json({
          success: true,
          data,
        });
      });
    },

    uploadForOwner(ownerType: CommercialOwnerType, ownerIdParamName = 'ownerId') {
      return asyncHandler(async (req: Request, res: Response) => {
        const actor = getActor(req);
        const ownerCtx = buildOwnerContext(req, ownerType, ownerIdParamName);

        // Verify ownership and target entity existence before accepting upload bytes.
        await service.verifyOwnerBeforeUpload(ownerCtx);

        const uploaded = await receiveAndStoreMultipartUpload(req, {
          maxFileSizeBytes: maxFileSizeBytes(),
          storageProvider: service.getUploadStorageProvider(),
        });

        const data = await service.persistUploadedDocument(ownerCtx, uploaded, actor);
        res.status(201).json({
          success: true,
          data,
        });
      });
    },

    downloadForOwner(ownerType: CommercialOwnerType, ownerIdParamName = 'ownerId') {
      return asyncHandler(async (req: Request, res: Response) => {
        const actor = getActor(req);
        const ownerCtx = buildOwnerContext(req, ownerType, ownerIdParamName);
        const result = await service.prepareDocumentDownload(
          ownerCtx,
          String(req.params.documentId),
          actor,
        );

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
      });
    },

    softDeleteForOwner(ownerType: CommercialOwnerType, ownerIdParamName = 'ownerId') {
      return asyncHandler(async (req: Request, res: Response) => {
        const actor = getActor(req);
        const ownerCtx = buildOwnerContext(req, ownerType, ownerIdParamName);
        const data = await service.softDeleteDocument(
          ownerCtx,
          String(req.params.documentId),
          actor,
        );
        res.status(200).json({
          success: true,
          data,
        });
      });
    },
  };
}

export const documentController = createDocumentController();
