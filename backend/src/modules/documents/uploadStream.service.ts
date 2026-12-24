import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Request } from 'express';
import Busboy from 'busboy';
import { ApiError } from '../../utils/ApiError.js';
import { sanitizeOriginalFilename, validateUploadedContent } from './contentValidator.js';
import type { StorageProvider, StorageProviderName } from './storage/storageProvider.js';

export interface StreamedUploadResult {
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: StorageProviderName;
  storageKey: string;
  metadataFields?: Record<string, string>;
}

export interface StreamUploadOptions {
  maxFileSizeBytes: number;
  storageProvider: StorageProvider;
  maxFiles?: number;
  allowedMetadataFields?: readonly string[];
  maxMetadataFieldSizeBytes?: number;
}

/**
 * Streams a single `file` part from `multipart/form-data` directly to a private
 * temporary file while hashing SHA-256 and enforcing size/count/field bounds.
 * Inspects file signatures and structural content before atomic storage promotion.
 */
export async function receiveAndStoreMultipartUpload(
  req: Request,
  options: StreamUploadOptions,
): Promise<StreamedUploadResult> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw ApiError.badRequest('Content-Type must be multipart/form-data');
  }

  const maxFiles = options.maxFiles ?? 1;
  const allowedFieldSet = options.allowedMetadataFields
    ? new Set(options.allowedMetadataFields)
    : null;
  const maxFieldCount = allowedFieldSet ? allowedFieldSet.size : 0;
  const tempHandle = await options.storageProvider.createTempFile();
  let committed = false;

  try {
    const parsedFile = await new Promise<{
      originalFilename: string;
      claimedMimeType: string | null;
      fileSizeBytes: number;
      sha256Checksum: string;
      metadataFields: Record<string, string>;
    }>((resolve, reject) => {
      let settled = false;
      let fileSeen = false;
      let activeFileStream:
        | (NodeJS.ReadableStream & {
            destroyed?: boolean;
            unpipe: (destination?: NodeJS.WritableStream) => unknown;
            destroy: (error?: Error) => unknown;
          })
        | null = null;
      let resolveWriteFinish!: () => void;
      let rejectWriteFinish!: (err: Error) => void;
      const fileWritePromise = new Promise<void>((res, rej) => {
        resolveWriteFinish = res;
        rejectWriteFinish = rej;
      });
      // Guard against unhandled rejection when the stream is aborted/destroyed before busboy 'finish'.
      fileWritePromise.catch(() => {});
      let fileSizeBytes = 0;
      let truncatedByLimit = false;
      const hash = crypto.createHash('sha256');
      let rawFilename = '';
      let claimedMimeType: string | null = null;
      const metadataFields: Record<string, string> = {};

      let busboy: Busboy.Busboy;
      try {
        busboy = Busboy({
          headers: req.headers,
          limits: {
            files: maxFiles,
            fields: maxFieldCount,
            fieldNameSize: 64,
            fieldSize: options.maxMetadataFieldSizeBytes ?? 4096,
            fileSize: options.maxFileSizeBytes,
          },
        });
      } catch (err) {
        reject(ApiError.badRequest(err instanceof Error ? err.message : 'Invalid multipart header'));
        return;
      }

      const writeStream = fs.createWriteStream(tempHandle.tempPath, {
        flags: 'w',
        mode: 0o600,
      });
      writeStream.once('finish', () => resolveWriteFinish());
      const writeClosedPromise = new Promise<void>((res) => {
        if (writeStream.closed) {
          res();
          return;
        }
        writeStream.once('close', () => res());
      });

      const failOnce = (err: Error) => {
        if (settled) return;
        settled = true;
        req.removeListener('aborted', onAborted);
        req.removeListener('close', onClose);
        req.unpipe(busboy);
        if (activeFileStream) {
          activeFileStream.unpipe(writeStream);
          if (!activeFileStream.destroyed) {
            activeFileStream.destroy();
          }
          activeFileStream = null;
        }
        if (!busboy.destroyed) {
          busboy.destroy();
        }
        if (!writeStream.destroyed) {
          writeStream.destroy();
        }
        rejectWriteFinish(err);
        void writeClosedPromise.finally(() => reject(err));
      };

      const onAborted = () => {
        failOnce(ApiError.badRequest('Upload aborted by client'));
      };

      const onClose = () => {
        if (!settled && !req.complete) {
          failOnce(ApiError.badRequest('Upload connection closed prematurely'));
        }
      };

      req.once('aborted', onAborted);
      req.once('close', onClose);
      req.on('error', (err) => {
        if (settled) return;
        failOnce(err);
      });

      writeStream.on('error', (err) => {
        if (settled) return;
        failOnce(err);
      });

      busboy.on('field', (fieldName, value, info) => {
        if (settled) return;
        if (!allowedFieldSet || !allowedFieldSet.has(fieldName)) {
          failOnce(ApiError.badRequest(`Unexpected multipart field "${fieldName}"`));
          return;
        }
        if (info.valueTruncated) {
          failOnce(ApiError.badRequest(`Multipart field "${fieldName}" exceeds maximum length`));
          return;
        }
        if (Object.prototype.hasOwnProperty.call(metadataFields, fieldName)) {
          failOnce(ApiError.badRequest(`Duplicate multipart field "${fieldName}"`));
          return;
        }
        metadataFields[fieldName] = value;
      });

      busboy.on('fieldsLimit', () => {
        failOnce(ApiError.badRequest('Unexpected multipart fields are not permitted'));
      });

      busboy.on('filesLimit', () => {
        failOnce(ApiError.badRequest(`At most ${maxFiles} file may be uploaded per request`));
      });

      busboy.on('file', (fieldName, fileStream, info) => {
        if (settled) {
          fileStream.on('error', () => {});
          fileStream.destroy();
          return;
        }
        if (fieldName !== 'file') {
          fileStream.on('error', () => {});
          fileStream.resume();
          failOnce(ApiError.badRequest(`Multipart file field must be named "file", got "${fieldName}"`));
          return;
        }
        if (fileSeen) {
          fileStream.on('error', () => {});
          fileStream.resume();
          failOnce(ApiError.badRequest('Multiple files are not permitted'));
          return;
        }

        fileSeen = true;
        activeFileStream = fileStream;
        rawFilename = info.filename || '';
        claimedMimeType = info.mimeType || null;

        fileStream.on('data', (chunk: Buffer) => {
          if (settled) return;
          fileSizeBytes += chunk.length;
          hash.update(chunk);
        });

        fileStream.once('limit', () => {
          truncatedByLimit = true;
          fileStream.unpipe(writeStream);
          fileStream.destroy();
          failOnce(
            new ApiError(
              413,
              `Uploaded file exceeds maximum allowed size of ${options.maxFileSizeBytes} bytes`,
              'PAYLOAD_TOO_LARGE',
            ),
          );
        });

        fileStream.on('error', (err) => {
          if (settled) return;
          failOnce(
            err instanceof ApiError
              ? err
              : ApiError.badRequest(err instanceof Error ? err.message : 'Malformed multipart file stream'),
          );
        });

        fileStream.pipe(writeStream);
      });

      busboy.on('error', (err) => {
        if (settled) return;
        failOnce(ApiError.badRequest(err instanceof Error ? err.message : 'Malformed multipart upload'));
      });

      busboy.once('finish', () => {
        req.removeListener('aborted', onAborted);
        req.removeListener('close', onClose);

        if (settled) return;
        if (truncatedByLimit) return;
        if (!fileSeen) {
          failOnce(ApiError.badRequest('Multipart field "file" is required'));
          return;
        }

        Promise.all([fileWritePromise, writeClosedPromise])
          .then(() => {
            if (settled) return;
            if (fileSizeBytes === 0) {
              failOnce(ApiError.badRequest('Uploaded file must not be empty'));
              return;
            }
            settled = true;
            resolve({
              originalFilename: sanitizeOriginalFilename(rawFilename),
              claimedMimeType,
              fileSizeBytes,
              sha256Checksum: hash.digest('hex'),
              metadataFields,
            });
          })
          .catch((err) => failOnce(err instanceof Error ? err : new Error('Failed flushing upload')));
      });

      req.pipe(busboy);
    });

    const validated = await validateUploadedContent({
      filePath: tempHandle.tempPath,
      fileSizeBytes: parsedFile.fileSizeBytes,
      originalFilename: parsedFile.originalFilename,
      claimedMimeType: parsedFile.claimedMimeType,
    });

    const storageKey = options.storageProvider.generateStorageKey();
    let pendingCreated = false;
    await options.storageProvider.createPendingMarker(storageKey);
    pendingCreated = true;

    try {
      await options.storageProvider.commitTempFile(tempHandle.tempPath, storageKey);
      committed = true;
    } catch (commitErr) {
      if (pendingCreated && !committed) {
        await options.storageProvider.removePendingMarker(storageKey).catch(() => {});
      }
      throw commitErr;
    }

    return {
      originalFilename: parsedFile.originalFilename,
      mimeType: validated.canonicalMimeType,
      fileSizeBytes: parsedFile.fileSizeBytes,
      sha256Checksum: parsedFile.sha256Checksum,
      storageProvider: options.storageProvider.providerName,
      storageKey,
      ...(allowedFieldSet ? { metadataFields: parsedFile.metadataFields } : {}),
    };
  } finally {
    if (!committed) {
      await tempHandle.cleanup().catch(() => {});
    }
  }
}
