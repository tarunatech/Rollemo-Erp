import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../../../utils/ApiError.js';
import { resolveAndValidateStorageRoot } from './storagePath.js';
import type {
  ChecksumVerificationResult,
  PendingMarkerScanResult,
  StorageObjectListingEntry,
  StorageProvider,
  StoredObjectStat,
  StoredObjectWriteResult,
  TempUploadHandle,
  VerifiedObjectStreamResult,
} from './storageProvider.js';

const STORAGE_KEY_PATTERN =
  /^[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEFAULT_PENDING_MARKER_TTL_MS = 10 * 60 * 1000;
const PENDING_MARKER_SUFFIX = '.pending.json';

export interface LocalStorageProviderOptions {
  storageRoot: string;
  nodeEnv?: 'development' | 'production' | 'test';
  skipRootPolicyValidation?: boolean;
}

function isContainedInside(candidatePath: string, parentPath: string): boolean {
  const rel = path.relative(parentPath, candidatePath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function assertPathNotSymlink(targetPath: string): Promise<fs.Stats | null> {
  try {
    const lst = await fs.promises.lstat(targetPath);
    if (lst.isSymbolicLink()) {
      throw ApiError.badRequest('Symbolic links are not permitted in document storage');
    }
    return lst;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export function assertValidStorageKey(storageKey: string): void {
  if (
    typeof storageKey !== 'string' ||
    storageKey.includes('\0') ||
    storageKey.includes('..') ||
    !STORAGE_KEY_PATTERN.test(storageKey)
  ) {
    throw ApiError.badRequest('Invalid opaque document storage key');
  }
}

export class LocalStorageProvider implements StorageProvider {
  public readonly providerName = 'local' as const;
  public readonly storageRoot: string;

  private readonly objectsDir: string;
  private readonly tempDir: string;
  private readonly pendingDir: string;
  private realObjectsDir: string | null = null;
  private realPendingDir: string | null = null;

  constructor(options: LocalStorageProviderOptions) {
    this.storageRoot = options.skipRootPolicyValidation
      ? path.resolve(options.storageRoot)
      : resolveAndValidateStorageRoot(options.storageRoot, {
          nodeEnv: options.nodeEnv ?? 'development',
          explicitUploadDirProvided: true,
        });
    this.objectsDir = path.join(this.storageRoot, 'objects');
    this.tempDir = path.join(this.storageRoot, '.tmp');
    this.pendingDir = path.join(this.storageRoot, '.pending');
  }

  public generateStorageKey(): string {
    const id = crypto.randomUUID().toLowerCase();
    return `${id.slice(0, 2)}/${id}`;
  }

  public async ensureReady(): Promise<void> {
    const rootStat = await assertPathNotSymlink(this.storageRoot);
    if (rootStat && !rootStat.isDirectory()) {
      throw new Error('Document storage root exists but is not a directory');
    }

    await fs.promises.mkdir(this.storageRoot, { recursive: true, mode: 0o700 });
    const postRootStat = await assertPathNotSymlink(this.storageRoot);
    if (!postRootStat?.isDirectory()) {
      throw new Error('Failed to verify document storage root directory');
    }

    const objStat = await assertPathNotSymlink(this.objectsDir);
    if (objStat && !objStat.isDirectory()) {
      throw new Error('Document objects directory path is not a directory');
    }
    await fs.promises.mkdir(this.objectsDir, { recursive: true, mode: 0o700 });

    const tmpStat = await assertPathNotSymlink(this.tempDir);
    if (tmpStat && !tmpStat.isDirectory()) {
      throw new Error('Document temporary directory path is not a directory');
    }
    await fs.promises.mkdir(this.tempDir, { recursive: true, mode: 0o700 });

    const pendingStat = await assertPathNotSymlink(this.pendingDir);
    if (pendingStat && !pendingStat.isDirectory()) {
      throw new Error('Document pending marker directory path is not a directory');
    }
    await fs.promises.mkdir(this.pendingDir, { recursive: true, mode: 0o700 });

    const realRoot = await fs.promises.realpath(this.storageRoot);
    const realObjects = await fs.promises.realpath(this.objectsDir);
    const realTemp = await fs.promises.realpath(this.tempDir);
    const realPending = await fs.promises.realpath(this.pendingDir);

    if (
      !isContainedInside(realObjects, realRoot) ||
      !isContainedInside(realTemp, realRoot) ||
      !isContainedInside(realPending, realRoot)
    ) {
      throw new Error('Document storage subdirectories escape storage root');
    }

    this.realObjectsDir = realObjects;
    this.realPendingDir = realPending;
  }

  private async resolveSafeObjectPath(
    storageKey: string,
    opts: { requireExists?: boolean; ensureShardDir?: boolean } = {},
  ): Promise<string> {
    assertValidStorageKey(storageKey);
    await this.ensureReady();

    const [shard, fileUuid] = storageKey.split('/') as [string, string];
    const shardDir = path.resolve(this.objectsDir, shard);
    const targetPath = path.resolve(shardDir, fileUuid);

    if (!isContainedInside(shardDir, this.objectsDir) || !isContainedInside(targetPath, shardDir)) {
      throw ApiError.badRequest('Storage path traversal is forbidden');
    }

    const shardStat = await assertPathNotSymlink(shardDir);
    if (!shardStat) {
      if (opts.ensureShardDir) {
        await fs.promises.mkdir(shardDir, { recursive: true, mode: 0o700 });
      } else if (opts.requireExists) {
        throw ApiError.notFound('Document binary object not found');
      } else {
        return targetPath;
      }
    } else if (!shardStat.isDirectory()) {
      throw new Error('Storage shard path is not a directory');
    }

    if (shardStat || opts.ensureShardDir) {
      const realShard = await fs.promises.realpath(shardDir);
      if (!this.realObjectsDir || !isContainedInside(realShard, this.realObjectsDir)) {
        throw ApiError.badRequest('Storage shard escapes safe objects directory');
      }
    }

    const targetStat = await assertPathNotSymlink(targetPath);
    if (!targetStat) {
      if (opts.requireExists) {
        throw ApiError.notFound('Document binary object not found');
      }
      return targetPath;
    }

    if (!targetStat.isFile()) {
      throw new Error('Stored document path is not a regular file');
    }

    const realTarget = await fs.promises.realpath(targetPath);
    if (!this.realObjectsDir || !isContainedInside(realTarget, this.realObjectsDir)) {
      throw ApiError.badRequest('Stored document escapes safe objects directory');
    }

    return targetPath;
  }

  public async createTempFile(): Promise<TempUploadHandle> {
    await this.ensureReady();
    const tempPath = path.resolve(this.tempDir, `${crypto.randomUUID()}.part`);
    if (!isContainedInside(tempPath, this.tempDir)) {
      throw new Error('Invalid temporary upload path');
    }

    const fh = await fs.promises.open(tempPath, 'wx', 0o600);
    await fh.close();

    return {
      tempPath,
      cleanup: async () => {
        await fs.promises.unlink(tempPath).catch((err) => {
          if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
            throw err;
          }
        });
      },
    };
  }

  public async commitTempFile(tempPath: string, storageKey: string): Promise<void> {
    await this.ensureReady();
    if (!isContainedInside(path.resolve(tempPath), this.tempDir)) {
      throw ApiError.badRequest('Temporary file must reside within storage temp directory');
    }

    const tempStat = await assertPathNotSymlink(tempPath);
    if (!tempStat || !tempStat.isFile()) {
      throw new Error('Temporary upload file is missing or invalid');
    }

    const finalPath = await this.resolveSafeObjectPath(storageKey, { ensureShardDir: true });

    try {
      await fs.promises.link(tempPath, finalPath);
    } catch (err) {
      const errno = (err as NodeJS.ErrnoException)?.code;
      if (errno === 'EEXIST') {
        throw ApiError.conflict('Document storage key collision detected; retry upload');
      }
      if (
        errno === 'EXDEV' ||
        errno === 'EPERM' ||
        errno === 'ENOTSUP' ||
        errno === 'ENOSYS'
      ) {
        // Atomic O_CREAT|O_EXCL ('wx') fallback when hard links are restricted (e.g. Windows sandbox or cross-FS).
        let fh: fs.promises.FileHandle;
        try {
          fh = await fs.promises.open(finalPath, 'wx', 0o600);
        } catch (openErr) {
          if ((openErr as NodeJS.ErrnoException)?.code === 'EEXIST') {
            throw ApiError.conflict('Document storage key collision detected; retry upload');
          }
          throw openErr;
        }
        try {
          const readStream = fs.createReadStream(tempPath);
          const writeStream = fh.createWriteStream();
          await pipeline(readStream, writeStream);
        } catch (copyErr) {
          await fs.promises.unlink(finalPath).catch(() => {});
          throw copyErr;
        } finally {
          await fh.close().catch(() => {});
        }
      } else {
        throw err;
      }
    }

    await fs.promises.chmod(finalPath, 0o600).catch(() => {});
    // Ensure promoted object mtime reflects promotion time rather than temp upload start time.
    const promotedAt = new Date();
    await fs.promises.utimes(finalPath, promotedAt, promotedAt).catch(() => {});
    await fs.promises.unlink(tempPath).catch((err) => {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    });
  }

  private resolvePendingMarkerPath(storageKey: string): string {
    assertValidStorageKey(storageKey);
    const [, fileUuid] = storageKey.split('/') as [string, string];
    const markerPath = path.resolve(this.pendingDir, `${fileUuid}${PENDING_MARKER_SUFFIX}`);
    if (!isContainedInside(markerPath, this.pendingDir)) {
      throw ApiError.badRequest('Invalid pending marker path');
    }
    return markerPath;
  }

  public async createPendingMarker(
    storageKey: string,
    ttlMs: number = DEFAULT_PENDING_MARKER_TTL_MS,
  ): Promise<void> {
    await this.ensureReady();
    const markerPath = this.resolvePendingMarkerPath(storageKey);
    await assertPathNotSymlink(markerPath);

    const effectiveTtlMs = Math.max(1, Math.floor(ttlMs));
    const nowMs = Date.now();
    const payload = JSON.stringify({
      storageKey,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + effectiveTtlMs,
      ownerPid: process.pid,
    });

    let fh: fs.promises.FileHandle;
    try {
      fh = await fs.promises.open(markerPath, 'wx', 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
        throw ApiError.conflict('Active pending marker already exists for storage key');
      }
      throw err;
    }

    try {
      await fh.writeFile(payload, 'utf8');
    } catch (err) {
      await fs.promises.unlink(markerPath).catch(() => {});
      throw err;
    } finally {
      await fh.close().catch(() => {});
    }
  }

  public async removePendingMarker(storageKey: string): Promise<void> {
    await this.ensureReady();
    const markerPath = this.resolvePendingMarkerPath(storageKey);
    await assertPathNotSymlink(markerPath);
    if (this.realPendingDir) {
      const st = await fs.promises.lstat(markerPath).catch((err) => {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        throw err;
      });
      if (!st) return;
      const realMarker = await fs.promises.realpath(markerPath);
      if (!isContainedInside(realMarker, this.realPendingDir)) {
        throw ApiError.badRequest('Pending marker escapes safe pending directory');
      }
    }
    await fs.promises.unlink(markerPath).catch((err) => {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    });
  }

  public async listPendingMarkers(nowMs: number = Date.now()): Promise<PendingMarkerScanResult> {
    await this.ensureReady();
    const activeKeys = new Set<string>();
    const expiredMarkers: string[] = [];
    const files = await fs.promises.readdir(this.pendingDir);

    for (const file of files) {
      if (!file.endsWith(PENDING_MARKER_SUFFIX)) continue;
      const markerPath = path.join(this.pendingDir, file);
      const st = await assertPathNotSymlink(markerPath).catch(() => null);
      if (!st?.isFile()) continue;

      try {
        const raw = await fs.promises.readFile(markerPath, 'utf8');
        const parsed = JSON.parse(raw) as {
          storageKey?: unknown;
          expiresAtMs?: unknown;
        };
        if (
          typeof parsed.storageKey === 'string' &&
          STORAGE_KEY_PATTERN.test(parsed.storageKey) &&
          typeof parsed.expiresAtMs === 'number' &&
          Number.isFinite(parsed.expiresAtMs)
        ) {
          if (parsed.expiresAtMs > nowMs) {
            activeKeys.add(parsed.storageKey);
          } else {
            expiredMarkers.push(file);
          }
        } else if (nowMs - st.mtimeMs >= DEFAULT_PENDING_MARKER_TTL_MS) {
          expiredMarkers.push(file);
        }
      } catch {
        if (nowMs - st.mtimeMs >= DEFAULT_PENDING_MARKER_TTL_MS) {
          expiredMarkers.push(file);
        }
      }
    }

    return { activeKeys, expiredMarkers };
  }

  public async cleanupExpiredPendingMarkers(
    maxAgeMs: number,
    nowMs: number = Date.now(),
    skipStorageKeys?: ReadonlySet<string>,
  ): Promise<string[]> {
    await this.ensureReady();
    const removed: string[] = [];
    const files = await fs.promises.readdir(this.pendingDir);

    for (const file of files) {
      if (!file.endsWith(PENDING_MARKER_SUFFIX)) continue;
      const markerPath = path.join(this.pendingDir, file);
      const st = await assertPathNotSymlink(markerPath).catch(() => null);
      if (!st?.isFile()) continue;

      let shouldRemove = nowMs - st.mtimeMs >= maxAgeMs;
      let parsedStorageKey: string | null = null;
      try {
        const raw = await fs.promises.readFile(markerPath, 'utf8');
        const parsed = JSON.parse(raw) as { storageKey?: unknown; expiresAtMs?: unknown };
        if (typeof parsed.storageKey === 'string') {
          parsedStorageKey = parsed.storageKey;
        }
        if (!shouldRemove && typeof parsed.expiresAtMs === 'number' && parsed.expiresAtMs <= nowMs) {
          shouldRemove = true;
        }
      } catch {
        shouldRemove = nowMs - st.mtimeMs >= maxAgeMs;
      }

      if (parsedStorageKey && skipStorageKeys?.has(parsedStorageKey)) {
        continue;
      }

      if (shouldRemove) {
        await fs.promises.unlink(markerPath).catch(() => {});
        removed.push(file);
      }
    }

    return removed;
  }

  public async putStream(storageKey: string, source: Readable): Promise<StoredObjectWriteResult> {
    assertValidStorageKey(storageKey);
    const tempHandle = await this.createTempFile();
    const hash = crypto.createHash('sha256');
    let totalBytes = 0;

    try {
      const writeStream = fs.createWriteStream(tempHandle.tempPath, {
        flags: 'w',
        mode: 0o600,
      });

      source.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        hash.update(buf);
      });

      await pipeline(source, writeStream);
      await this.commitTempFile(tempHandle.tempPath, storageKey);

      return {
        storageProvider: this.providerName,
        storageKey,
        fileSizeBytes: totalBytes,
        sha256Checksum: hash.digest('hex'),
      };
    } catch (err) {
      await tempHandle.cleanup().catch(() => {});
      throw err;
    }
  }

  public async openReadStream(storageKey: string): Promise<Readable> {
    const safePath = await this.resolveSafeObjectPath(storageKey, { requireExists: true });
    return fs.createReadStream(safePath);
  }

  public async openVerifiedObjectStream(
    storageKey: string,
    expectedSha256: string,
    expectedSizeBytes: number,
  ): Promise<VerifiedObjectStreamResult> {
    let safePath: string;
    try {
      safePath = await this.resolveSafeObjectPath(storageKey, { requireExists: true });
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) {
        return { status: 'missing' };
      }
      throw err;
    }

    const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
    let fh: fs.promises.FileHandle;
    try {
      fh = await fs.promises.open(safePath, openFlags);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return { status: 'missing' };
      }
      if (code === 'ELOOP') {
        throw ApiError.badRequest('Symbolic links are not permitted in document storage');
      }
      throw err;
    }

    let handleTransferred = false;
    try {
      const openedStat = await fh.stat();
      if (!openedStat.isFile()) {
        throw new Error('Stored document path is not a regular file');
      }

      const hash = crypto.createHash('sha256');
      const verifyBuf = Buffer.allocUnsafe(64 * 1024);
      let verifiedBytes = 0;

      while (true) {
        const { bytesRead } = await fh.read(verifyBuf, 0, verifyBuf.length, verifiedBytes);
        if (bytesRead === 0) break;
        verifiedBytes += bytesRead;
        hash.update(verifyBuf.subarray(0, bytesRead));
      }

      const actualChecksum = hash.digest('hex');
      if (
        verifiedBytes !== expectedSizeBytes ||
        actualChecksum !== expectedSha256.toLowerCase()
      ) {
        return {
          status: 'mismatch',
          actualChecksum,
          actualSizeBytes: verifiedBytes,
        };
      }

      let streamOffset = 0;
      let handleClosed = false;
      const closeHandle = async (): Promise<void> => {
        if (handleClosed) return;
        handleClosed = true;
        await fh.close().catch(() => {});
      };

      const stream = new Readable({
        highWaterMark: 64 * 1024,
        async read(size) {
          if (handleClosed) {
            return;
          }
          try {
            const readSize = Math.min(Math.max(size || 64 * 1024, 1), 64 * 1024);
            const buf = Buffer.allocUnsafe(readSize);
            const { bytesRead } = await fh.read(buf, 0, buf.length, streamOffset);
            if (handleClosed) {
              return;
            }
            if (bytesRead === 0) {
              await closeHandle();
              this.push(null);
            } else {
              streamOffset += bytesRead;
              this.push(buf.subarray(0, bytesRead));
            }
          } catch (err) {
            await closeHandle();
            if (!this.destroyed) {
              this.destroy(err instanceof Error ? err : new Error(String(err)));
            }
          }
        },
        destroy(err, callback) {
          void closeHandle().finally(() => callback(err));
        },
      });

      handleTransferred = true;
      return {
        status: 'ok',
        fileSizeBytes: verifiedBytes,
        actualChecksum,
        stream,
        closeHandle,
      };
    } finally {
      if (!handleTransferred) {
        await fh.close().catch(() => {});
      }
    }
  }

  public async deleteObject(storageKey: string): Promise<boolean> {
    try {
      const safePath = await this.resolveSafeObjectPath(storageKey, { requireExists: false });
      const stat = await assertPathNotSymlink(safePath);
      if (!stat) {
        return false;
      }
      await fs.promises.unlink(safePath);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }

  public async exists(storageKey: string): Promise<boolean> {
    try {
      const stat = await this.statObject(storageKey);
      return stat !== null;
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) {
        return false;
      }
      throw err;
    }
  }

  public async statObject(storageKey: string): Promise<StoredObjectStat | null> {
    assertValidStorageKey(storageKey);
    await this.ensureReady();

    const [shard, fileUuid] = storageKey.split('/') as [string, string];
    const shardDir = path.resolve(this.objectsDir, shard);
    const targetPath = path.resolve(shardDir, fileUuid);
    if (!isContainedInside(shardDir, this.objectsDir) || !isContainedInside(targetPath, shardDir)) {
      throw ApiError.badRequest('Storage path traversal is forbidden');
    }

    const shardStat = await assertPathNotSymlink(shardDir);
    if (!shardStat) return null;
    if (!shardStat.isDirectory()) {
      throw new Error('Storage shard path is not a directory');
    }

    const realShard = await fs.promises.realpath(shardDir);
    if (!this.realObjectsDir || !isContainedInside(realShard, this.realObjectsDir)) {
      throw ApiError.badRequest('Storage shard escapes safe objects directory');
    }

    const st = await assertPathNotSymlink(targetPath);
    if (!st) return null;
    if (!st.isFile()) return null;

    const realTarget = await fs.promises.realpath(targetPath);
    if (!this.realObjectsDir || !isContainedInside(realTarget, this.realObjectsDir)) {
      throw ApiError.badRequest('Stored document escapes safe objects directory');
    }

    return {
      storageKey,
      sizeBytes: st.size,
      mtime: st.mtime,
    };
  }

  public async verifyChecksum(
    storageKey: string,
    expectedSha256: string,
  ): Promise<ChecksumVerificationResult> {
    const safePath = await this.resolveSafeObjectPath(storageKey, { requireExists: true });
    const hash = crypto.createHash('sha256');
    let fileSizeBytes = 0;

    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(safePath);
      stream.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        fileSizeBytes += buf.length;
        hash.update(buf);
      });
      stream.on('error', reject);
      stream.on('end', resolve);
    });

    const actualChecksum = hash.digest('hex');
    return {
      verified: actualChecksum === expectedSha256.toLowerCase(),
      actualChecksum,
      fileSizeBytes,
    };
  }

  public async listStoredObjects(): Promise<StorageObjectListingEntry[]> {
    await this.ensureReady();
    const entries: StorageObjectListingEntry[] = [];
    const shardNames = await fs.promises.readdir(this.objectsDir);

    for (const shard of shardNames) {
      if (!/^[0-9a-f]{2}$/.test(shard)) continue;
      const shardDir = path.join(this.objectsDir, shard);
      const shardStat = await assertPathNotSymlink(shardDir);
      if (!shardStat?.isDirectory()) continue;

      const files = await fs.promises.readdir(shardDir);
      for (const file of files) {
        const storageKey = `${shard}/${file}`;
        if (!STORAGE_KEY_PATTERN.test(storageKey)) continue;
        const fullPath = path.join(shardDir, file);
        const st = await assertPathNotSymlink(fullPath);
        if (!st?.isFile()) continue;
        entries.push({
          storageKey,
          sizeBytes: st.size,
          mtime: st.mtime,
        });
      }
    }

    return entries;
  }

  public async cleanupStaleTempFiles(maxAgeMs: number): Promise<string[]> {
    await this.ensureReady();
    const now = Date.now();
    const removed: string[] = [];
    const files = await fs.promises.readdir(this.tempDir);

    for (const file of files) {
      const fullPath = path.join(this.tempDir, file);
      const st = await assertPathNotSymlink(fullPath).catch(() => null);
      if (!st?.isFile()) continue;
      if (now - st.mtimeMs >= maxAgeMs) {
        await fs.promises.unlink(fullPath).catch(() => {});
        removed.push(file);
      }
    }

    return removed;
  }
}
