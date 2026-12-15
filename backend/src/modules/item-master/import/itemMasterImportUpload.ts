import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request } from 'express';
import Busboy from 'busboy';
import { ApiError } from '../../../utils/ApiError.js';
import { sanitizeOriginalFilename } from '../../documents/contentValidator.js';

export interface UploadedWorkbookResult {
  originalFilename: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  buffer: Buffer;
}

const ZIP_MAGIC_BYTES = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * Receives a single `.xlsx` file from `multipart/form-data` into a private temp file,
 * verifies size/extension/ZIP magic bytes, reads the buffer, and always deletes the temp file.
 */
export async function receiveUploadedXlsx(
  req: Request,
  maxFileSizeBytes: number,
): Promise<UploadedWorkbookResult> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw ApiError.badRequest('Content-Type must be multipart/form-data');
  }

  const tempPath = path.join(os.tmpdir(), `rollamo-im-import-${crypto.randomUUID()}.xlsx.tmp`);

  try {
    const parsed = await new Promise<{
      originalFilename: string;
      fileSizeBytes: number;
      sha256Checksum: string;
    }>((resolve, reject) => {
      let settled = false;
      let fileSeen = false;
      let truncated = false;
      let fileSizeBytes = 0;
      let originalFilename = 'workbook.xlsx';
      let writePromise: Promise<void> | null = null;
      const hash = crypto.createHash('sha256');

      const finishError = (err: ApiError) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      let busboy: Busboy.Busboy;
      try {
        busboy = Busboy({
          headers: req.headers,
          limits: {
            files: 1,
            fields: 0,
            fileSize: maxFileSizeBytes,
          },
        });
      } catch (err) {
        finishError(ApiError.badRequest(err instanceof Error ? err.message : 'Invalid multipart header'));
        return;
      }

      busboy.on('file', (_fieldName, fileStream, info) => {
        if (fileSeen) {
          fileStream.resume();
          finishError(ApiError.badRequest('Only one .xlsx file may be uploaded at a time'));
          return;
        }
        fileSeen = true;
        originalFilename = sanitizeOriginalFilename(info.filename || 'workbook.xlsx');
        if (!originalFilename.toLowerCase().endsWith('.xlsx')) {
          fileStream.resume();
          finishError(ApiError.badRequest('Only .xlsx Excel workbooks are supported'));
          return;
        }

        const outStream = fs.createWriteStream(tempPath, { flags: 'wx', mode: 0o600 });
        writePromise = new Promise<void>((resWrite, rejWrite) => {
          outStream.on('error', rejWrite);
          outStream.on('finish', resWrite);
        });

        fileStream.on('limit', () => {
          truncated = true;
        });

        fileStream.on('data', (chunk: Buffer) => {
          fileSizeBytes += chunk.length;
          hash.update(chunk);
        });

        fileStream.on('error', (err) => {
          outStream.destroy(err);
          finishError(ApiError.badRequest('Failed reading uploaded file stream'));
        });

        fileStream.pipe(outStream);
      });

      busboy.on('filesLimit', () => {
        finishError(ApiError.badRequest('Only one file upload is permitted'));
      });

      busboy.on('fieldsLimit', () => {
        finishError(ApiError.badRequest('Unexpected form fields in upload'));
      });

      busboy.on('error', (err) => {
        finishError(ApiError.badRequest(err instanceof Error ? err.message : 'Malformed multipart payload'));
      });

      busboy.on('finish', () => {
        void (async () => {
          if (settled) return;
          if (!fileSeen) {
            finishError(ApiError.badRequest('Missing .xlsx file in upload'));
            return;
          }
          if (writePromise) {
            await writePromise;
          }
          if (truncated) {
            finishError(
              ApiError.badRequest(
                `Uploaded workbook exceeds maximum allowed size of ${maxFileSizeBytes} bytes`,
              ),
            );
            return;
          }
          if (fileSizeBytes === 0) {
            finishError(ApiError.badRequest('Uploaded .xlsx file is empty'));
            return;
          }
          settled = true;
          resolve({
            originalFilename,
            fileSizeBytes,
            sha256Checksum: hash.digest('hex'),
          });
        })().catch((err) => {
          finishError(
            err instanceof ApiError
              ? err
              : new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Failed processing uploaded workbook'),
          );
        });
      });

      req.pipe(busboy);
    });

    const buffer = await fs.promises.readFile(tempPath);
    if (buffer.length < 4 || !buffer.subarray(0, 4).equals(ZIP_MAGIC_BYTES)) {
      throw ApiError.badRequest('Uploaded file is not a valid .xlsx (ZIP) workbook');
    }

    return {
      originalFilename: parsed.originalFilename,
      fileSizeBytes: parsed.fileSizeBytes,
      sha256Checksum: parsed.sha256Checksum,
      buffer,
    };
  } finally {
    await fs.promises.unlink(tempPath).catch(() => undefined);
  }
}
