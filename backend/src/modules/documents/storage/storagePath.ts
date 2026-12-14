import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/modules/documents/storage and dist/modules/documents/storage.
export const BACKEND_ROOT = path.resolve(__dirname, '../../../..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

export interface StorageRootValidationOptions {
  nodeEnv: 'development' | 'production' | 'test';
  backendRoot?: string;
  repoRoot?: string;
  explicitUploadDirProvided?: boolean;
}

function isSameOrInside(candidate: string, boundary: string): boolean {
  const rel = path.relative(boundary, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function normalizeForComparison(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Resolves and validates the local document storage root directory.
 * - Production requires an explicit absolute path.
 * - Development/test allow relative paths resolved against BACKEND_ROOT.
 * - Rejects paths inside frontend, backend source, build/dist, or root repo folders.
 */
export function resolveAndValidateStorageRoot(
  rawUploadDir: string | undefined,
  options: StorageRootValidationOptions,
): string {
  const backendRoot = path.resolve(options.backendRoot ?? BACKEND_ROOT);
  const repoRoot = path.resolve(options.repoRoot ?? path.resolve(backendRoot, '..'));

  const trimmed = rawUploadDir?.trim() ?? '';
  if (options.nodeEnv === 'production') {
    if (!options.explicitUploadDirProvided || !trimmed) {
      throw new Error('UPLOAD_DIR must be explicitly set as an absolute path in production');
    }
    if (!path.isAbsolute(trimmed)) {
      throw new Error('UPLOAD_DIR must be an absolute path in production');
    }
  }

  const effectiveInput = trimmed || 'uploads';
  if (effectiveInput.includes('\0')) {
    throw new Error('UPLOAD_DIR must not contain null bytes');
  }

  const resolved = path.isAbsolute(effectiveInput)
    ? path.resolve(effectiveInput)
    : path.resolve(backendRoot, effectiveInput);

  const normResolved = normalizeForComparison(resolved);
  const normRepo = normalizeForComparison(repoRoot);
  const normBackend = normalizeForComparison(backendRoot);
  const normFrontend = normalizeForComparison(path.join(repoRoot, 'frontend'));
  const normBackendSrc = normalizeForComparison(path.join(backendRoot, 'src'));
  const normBackendDist = normalizeForComparison(path.join(backendRoot, 'dist'));

  if (normResolved === normRepo || normResolved === normBackend) {
    throw new Error('UPLOAD_DIR cannot point directly to the repository or backend root');
  }

  if (isSameOrInside(normResolved, normFrontend)) {
    throw new Error('UPLOAD_DIR cannot reside inside the frontend directory');
  }

  if (isSameOrInside(normResolved, normBackendSrc)) {
    throw new Error('UPLOAD_DIR cannot reside inside backend source directory');
  }

  if (isSameOrInside(normResolved, normBackendDist)) {
    throw new Error('UPLOAD_DIR cannot reside inside backend build/dist directory');
  }

  const segments = resolved.split(/[\\/]+/).filter(Boolean).map((s) => s.toLowerCase());
  if (segments.includes('public') || segments.includes('static')) {
    throw new Error('UPLOAD_DIR cannot reside inside a public or static asset directory');
  }

  return resolved;
}
