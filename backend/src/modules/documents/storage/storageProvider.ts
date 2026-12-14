import type { Readable } from 'node:stream';

export type StorageProviderName = 'local' | 's3';

export interface StoredObjectStat {
  storageKey: string;
  sizeBytes: number;
  mtime: Date;
}

export interface StoredObjectWriteResult {
  storageProvider: StorageProviderName;
  storageKey: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export interface TempUploadHandle {
  tempPath: string;
  cleanup: () => Promise<void>;
}

export interface StorageObjectListingEntry {
  storageKey: string;
  sizeBytes: number;
  mtime: Date;
}

export interface ChecksumVerificationResult {
  verified: boolean;
  actualChecksum: string;
  fileSizeBytes: number;
}

export interface PendingMarkerScanResult {
  activeKeys: Set<string>;
  expiredMarkers: string[];
}

export type VerifiedObjectStreamResult =
  | { status: 'missing' }
  | { status: 'mismatch'; actualChecksum: string; actualSizeBytes: number }
  | {
      status: 'ok';
      fileSizeBytes: number;
      actualChecksum: string;
      stream: Readable;
      closeHandle: () => Promise<void>;
    };

export interface StorageProvider {
  readonly providerName: StorageProviderName;
  readonly storageRoot: string;

  ensureReady(): Promise<void>;
  generateStorageKey(): string;

  createTempFile(): Promise<TempUploadHandle>;
  commitTempFile(tempPath: string, storageKey: string): Promise<void>;

  createPendingMarker(storageKey: string, ttlMs?: number): Promise<void>;
  removePendingMarker(storageKey: string): Promise<void>;
  listPendingMarkers(nowMs?: number): Promise<PendingMarkerScanResult>;
  cleanupExpiredPendingMarkers(
    maxAgeMs: number,
    nowMs?: number,
    skipStorageKeys?: ReadonlySet<string>,
  ): Promise<string[]>;

  putStream(storageKey: string, source: Readable): Promise<StoredObjectWriteResult>;
  openReadStream(storageKey: string): Promise<Readable>;
  openVerifiedObjectStream(
    storageKey: string,
    expectedSha256: string,
    expectedSizeBytes: number,
  ): Promise<VerifiedObjectStreamResult>;
  deleteObject(storageKey: string): Promise<boolean>;
  exists(storageKey: string): Promise<boolean>;
  statObject(storageKey: string): Promise<StoredObjectStat | null>;
  verifyChecksum(storageKey: string, expectedSha256: string): Promise<ChecksumVerificationResult>;

  listStoredObjects(): Promise<StorageObjectListingEntry[]>;
  cleanupStaleTempFiles(maxAgeMs: number): Promise<string[]>;
}
