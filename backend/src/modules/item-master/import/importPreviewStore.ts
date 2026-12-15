import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ApiError } from '../../../utils/ApiError.js';

export interface StoredImportPreview<TData = unknown> {
  token: string;
  userId: string;
  workbookSha256: string;
  originalFilename: string;
  createdAt: Date;
  expiresAt: Date;
  data: TData;
}

interface SerializedPreviewRecord<TData> {
  token: string;
  userId: string;
  workbookSha256: string;
  originalFilename: string;
  createdAt: string;
  expiresAt: string;
  data: TData;
}

export interface ImportPreviewStoreOptions {
  now?: () => Date;
  storageDir?: string;
  maxStoredPreviews?: number;
  maxPayloadBytes?: number;
}

export interface ImportPreviewStoreContract<TData = unknown> {
  save(input: {
    userId: string;
    workbookSha256: string;
    originalFilename: string;
    data: TData;
    ttlMs?: number;
  }): StoredImportPreview<TData>;
  getForUser(token: string, userId: string): StoredImportPreview<TData>;
  updateForUser?(token: string, userId: string, data: TData): StoredImportPreview<TData>;
  consumeForUser(token: string, userId: string): StoredImportPreview<TData>;
  invalidate(token: string): void;
}

const DEFAULT_PREVIEW_TTL_MS = 15 * 60 * 1000;
const DEFAULT_MAX_STORED_PREVIEWS = 50;
const DEFAULT_MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;
const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/;

/**
 * Disk-backed, bounded, user-scoped preview store.
 * Survives single-process restarts and avoids unbounded V8 heap growth without requiring Redis.
 */
export function createImportPreviewStore<TData = unknown>(
  optionsOrNow: ImportPreviewStoreOptions | (() => Date) = {},
): ImportPreviewStoreContract<TData> {
  const opts: ImportPreviewStoreOptions =
    typeof optionsOrNow === 'function' ? { now: optionsOrNow } : optionsOrNow;

  const nowFn = opts.now ?? (() => new Date());
  const storageDir =
    opts.storageDir ?? path.join(os.tmpdir(), 'rollamo-erp-import-previews');
  const maxStoredPreviews = opts.maxStoredPreviews ?? DEFAULT_MAX_STORED_PREVIEWS;
  const maxPayloadBytes = opts.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;

  function ensureDir(): void {
    fs.mkdirSync(storageDir, { recursive: true, mode: 0o700 });
  }

  function filePathForToken(token: string): string {
    if (!TOKEN_HEX_REGEX.test(token)) {
      throw ApiError.badRequest('Invalid preview token format');
    }
    return path.join(storageDir, `${token}.json`);
  }

  function readRecordFromFile(filePath: string): StoredImportPreview<TData> | null {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as SerializedPreviewRecord<TData>;
      return {
        token: parsed.token,
        userId: parsed.userId,
        workbookSha256: parsed.workbookSha256,
        originalFilename: parsed.originalFilename,
        createdAt: new Date(parsed.createdAt),
        expiresAt: new Date(parsed.expiresAt),
        data: parsed.data,
      };
    } catch {
      return null;
    }
  }

  function pruneAndEnforceCapacity(now: Date): void {
    ensureDir();
    const files = fs
      .readdirSync(storageDir)
      .filter((f) => f.endsWith('.json') && TOKEN_HEX_REGEX.test(f.slice(0, -5)));

    const active: Array<{ filePath: string; createdAtMs: number }> = [];

    for (const f of files) {
      const fp = path.join(storageDir, f);
      const rec = readRecordFromFile(fp);
      if (!rec || rec.expiresAt.getTime() <= now.getTime()) {
        try {
          fs.unlinkSync(fp);
        } catch {
          // ignore concurrent unlink
        }
      } else {
        active.push({ filePath: fp, createdAtMs: rec.createdAt.getTime() });
      }
    }

    if (active.length >= maxStoredPreviews) {
      active.sort((a, b) => a.createdAtMs - b.createdAtMs);
      const toEvict = active.length - maxStoredPreviews + 1;
      for (let i = 0; i < toEvict; i++) {
        try {
          fs.unlinkSync(active[i]!.filePath);
        } catch {
          // ignore
        }
      }
    }
  }

  return {
    save(input) {
      const now = nowFn();
      pruneAndEnforceCapacity(now);

      const token = crypto.randomBytes(32).toString('hex');
      const ttlMs = input.ttlMs ?? DEFAULT_PREVIEW_TTL_MS;
      const expiresAt = new Date(now.getTime() + ttlMs);

      const serialized: SerializedPreviewRecord<TData> = {
        token,
        userId: input.userId,
        workbookSha256: input.workbookSha256,
        originalFilename: input.originalFilename,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
        data: input.data,
      };

      const json = JSON.stringify(serialized);
      if (Buffer.byteLength(json, 'utf8') > maxPayloadBytes) {
        throw ApiError.badRequest(
          `Import preview exceeds maximum allowed size (${maxPayloadBytes} bytes)`,
        );
      }

      const targetPath = filePathForToken(token);
      const tempPath = path.join(storageDir, `${token}.${crypto.randomUUID()}.tmp`);
      fs.writeFileSync(tempPath, json, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tempPath, targetPath);

      return {
        token,
        userId: input.userId,
        workbookSha256: input.workbookSha256,
        originalFilename: input.originalFilename,
        createdAt: now,
        expiresAt,
        data: input.data,
      };
    },

    getForUser(token, userId) {
      const now = nowFn();
      const targetPath = filePathForToken(token);
      if (!fs.existsSync(targetPath)) {
        throw ApiError.notFound('Import preview not found or has expired');
      }

      const record = readRecordFromFile(targetPath);
      if (!record || record.expiresAt.getTime() <= now.getTime()) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          // ignore
        }
        throw ApiError.notFound('Import preview not found or has expired');
      }

      if (record.userId !== userId) {
        throw ApiError.forbidden('You do not have access to this import preview');
      }

      return record;
    },

    updateForUser(token, userId, data) {
      const existing = this.getForUser(token, userId);
      const serialized: SerializedPreviewRecord<TData> = {
        token: existing.token,
        userId: existing.userId,
        workbookSha256: existing.workbookSha256,
        originalFilename: existing.originalFilename,
        createdAt: existing.createdAt.toISOString(),
        expiresAt: existing.expiresAt.toISOString(),
        data,
      };
      const json = JSON.stringify(serialized);
      if (Buffer.byteLength(json, 'utf8') > maxPayloadBytes) {
        throw ApiError.badRequest(
          `Import preview exceeds maximum allowed size (${maxPayloadBytes} bytes)`,
        );
      }
      const targetPath = filePathForToken(token);
      const tempPath = path.join(storageDir, `${token}.${crypto.randomUUID()}.tmp`);
      fs.writeFileSync(tempPath, json, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tempPath, targetPath);
      return { ...existing, data };
    },

    consumeForUser(token, userId) {
      const record = this.getForUser(token, userId);
      this.invalidate(token);
      return record;
    },

    invalidate(token) {
      if (!TOKEN_HEX_REGEX.test(token)) return;
      const targetPath = path.join(storageDir, `${token}.json`);
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // ignore missing
      }
    },
  };
}

export const importPreviewStore = createImportPreviewStore();
