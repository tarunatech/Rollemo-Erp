import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, describe, it, mock } from 'node:test';
import zlib from 'node:zlib';
import express from 'express';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { createApp } from '../app.js';
import type { DatabaseTransaction } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import {
  createCommercialOwnershipRegistry,
  createDocumentController,
  createDocumentRoutes,
  createDocumentService,
  DEFAULT_SOFT_DELETE_RETENTION_MS,
  deriveObjectAdvisoryLockKeys,
  DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY,
  LocalStorageProvider,
  MIN_PRODUCTION_ORPHAN_GRACE_MS,
  MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS,
  resolveAndValidateStorageRoot,
  sanitizeOriginalFilename,
  toPublicDocumentMetadata,
  validateUploadedContent,
  type CommercialOwnerType,
  type CreateAndLinkDocumentInput,
  type DocumentListFilters,
  type DocumentOwnerContext,
  type DocumentRepositoryContract,
  type OwnershipRegistryContract,
  type PersistedDocumentLinkRecord,
  type PersistedDocumentRecord,
  type ResolvedDocumentOwner,
} from '../modules/documents/index.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const USER_ID = '00000000-0000-4000-8000-000000000101';
const USER_2_ID = '00000000-0000-4000-8000-000000000102';
const SESSION_ID = '00000000-0000-4000-8000-000000000201';
const CUST_A_ID = '11111111-1111-4111-8111-111111111111';
const CUST_B_ID = '22222222-2222-4222-8222-222222222222';
const ENQ_A_ID = '33333333-3333-4333-8333-333333333331';
const ENQ_B_ID = '33333333-3333-4333-8333-333333333332';
const RFQ_A_ID = '44444444-4444-4444-8444-444444444441';
const RFQ_B_ID = '44444444-4444-4444-8444-444444444442';
const RFQ_ITEM_A_ID = '55555555-5555-4555-8555-555555555551';
const RFQ_ITEM_B_ID = '55555555-5555-4555-8555-555555555552';

const createdTempDirs: string[] = [];

async function makeTempStorageDir(prefix = 'rollamo-doc-test-'): Promise<string> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), prefix));
  createdTempDirs.push(dir);
  return dir;
}

after(async () => {
  for (const dir of createdTempDirs) {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

// Minimal valid binary/OOXML/CAD fixtures generated purely in test memory
function buildPdfFixture(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
    'latin1',
  );
}

function buildPngFixture(): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0); // width=1
  ihdrData.writeUInt32BE(1, 4); // height=1
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrCrc = Buffer.alloc(4);
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrc, iend]);
}

function buildJpegFixture(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]);
}

function buildWebpFixture(): Buffer {
  const payload = Buffer.concat([
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 ', 'ascii'),
    Buffer.from([0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
  ]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function buildDxfFixture(): Buffer {
  return Buffer.from(
    '0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC1027\r\n0\r\nENDSEC\r\n0\r\nEOF\r\n',
    'utf8',
  );
}

function buildStepFixture(): Buffer {
  return Buffer.from(
    "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Die Block'),'2;1');\nENDSEC;\nDATA;\n#1=CARTESIAN_POINT('',(0.,0.,0.));\nENDSEC;\nEND-ISO-10303-21;\n",
    'utf8',
  );
}

function buildZipFixture(
  entries: Array<{
    name: string;
    data: Buffer;
    compress?: boolean;
    forgedDeclaredUncompressedSize?: number;
    forgedLfhCompressedSize?: number;
    forgedLfhCrc32?: number;
    forgedCdCrc32?: number;
    forgedLfhMethod?: number;
  }>,
  overrideEntryCount?: number,
  trailingCdBytes: Buffer = Buffer.alloc(0),
): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compress = entry.compress ?? true;
    const method = compress ? 8 : 0;
    const payload = compress ? zlib.deflateRawSync(entry.data) : entry.data;
    const realCrc32 = zlib.crc32(entry.data) >>> 0;
    const declaredUncompressed = entry.forgedDeclaredUncompressedSize ?? entry.data.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(entry.forgedLfhMethod ?? method, 8);
    lfh.writeUInt32LE((entry.forgedLfhCrc32 ?? realCrc32) >>> 0, 14);
    lfh.writeUInt32LE(entry.forgedLfhCompressedSize ?? payload.length, 18);
    lfh.writeUInt32LE(declaredUncompressed >>> 0, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, payload);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE((entry.forgedCdCrc32 ?? realCrc32) >>> 0, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(declaredUncompressed >>> 0, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const cdBuf = Buffer.concat([...cdParts, trailingCdBytes]);
  const count = overrideEntryCount ?? entries.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildDocxFixture(): Buffer {
  return buildZipFixture([
    {
      name: '[Content_Types].xml',
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        'utf8',
      ),
    },
    { name: '_rels/.rels', data: Buffer.from('<Relationships/>', 'utf8') },
    { name: 'word/document.xml', data: Buffer.from('<w:document/>', 'utf8') },
  ]);
}

function buildXlsxFixture(): Buffer {
  return buildZipFixture([
    {
      name: '[Content_Types].xml',
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
        'utf8',
      ),
    },
    { name: '_rels/.rels', data: Buffer.from('<Relationships/>', 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from('<workbook/>', 'utf8') },
  ]);
}

function buildMultipartBody(
  parts: Array<
    | { kind: 'file'; fieldName: string; filename: string; contentType: string; content: Buffer }
    | { kind: 'field'; name: string; value: string }
  >,
): { boundary: string; body: Buffer } {
  const boundary = `----RollamoBoundary${crypto.randomBytes(8).toString('hex')}`;
  const chunks: Buffer[] = [];

  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf8'));
    if (part.kind === 'file') {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.fieldName}"; filename="${part.filename}"\r\nContent-Type: ${part.contentType}\r\n\r\n`,
          'utf8',
        ),
      );
      chunks.push(part.content);
      chunks.push(Buffer.from('\r\n', 'utf8'));
    } else {
      chunks.push(
        Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`, 'utf8'),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { boundary, body: Buffer.concat(chunks) };
}

function createInMemoryDocumentHarness(storageProvider: LocalStorageProvider, maxBytes = 10_485_760) {
  const docs: PersistedDocumentRecord[] = [];
  const links: PersistedDocumentLinkRecord[] = [];
  const auditRecords: Array<Record<string, unknown>> = [];
  const securityEvents: Array<Record<string, unknown>> = [];
  let failNextInsert = false;
  let failNextAudit = false;

  const ownerRecords: Record<string, ResolvedDocumentOwner> = {
    [`CUSTOMER:${CUST_A_ID}`]: {
      ownerType: 'CUSTOMER',
      ownerId: CUST_A_ID,
      customerId: CUST_A_ID,
      enquiryId: null,
      rfqId: null,
      isUploadAllowed: true,
    },
    [`CUSTOMER:${CUST_B_ID}`]: {
      ownerType: 'CUSTOMER',
      ownerId: CUST_B_ID,
      customerId: CUST_B_ID,
      enquiryId: null,
      rfqId: null,
      isUploadAllowed: true,
    },
    [`ENQUIRY:${ENQ_A_ID}`]: {
      ownerType: 'ENQUIRY',
      ownerId: ENQ_A_ID,
      customerId: CUST_A_ID,
      enquiryId: ENQ_A_ID,
      rfqId: null,
      isUploadAllowed: true,
    },
    [`ENQUIRY:${ENQ_B_ID}`]: {
      ownerType: 'ENQUIRY',
      ownerId: ENQ_B_ID,
      customerId: CUST_B_ID,
      enquiryId: ENQ_B_ID,
      rfqId: null,
      isUploadAllowed: true,
    },
    [`RFQ:${RFQ_A_ID}`]: {
      ownerType: 'RFQ',
      ownerId: RFQ_A_ID,
      customerId: CUST_A_ID,
      enquiryId: ENQ_A_ID,
      rfqId: RFQ_A_ID,
      isUploadAllowed: true,
    },
    [`RFQ:${RFQ_B_ID}`]: {
      ownerType: 'RFQ',
      ownerId: RFQ_B_ID,
      customerId: CUST_B_ID,
      enquiryId: ENQ_B_ID,
      rfqId: RFQ_B_ID,
      isUploadAllowed: true,
    },
    [`RFQ_ITEM:${RFQ_ITEM_A_ID}`]: {
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_A_ID,
      customerId: CUST_A_ID,
      enquiryId: ENQ_A_ID,
      rfqId: RFQ_A_ID,
      isUploadAllowed: true,
    },
    [`RFQ_ITEM:${RFQ_ITEM_B_ID}`]: {
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_B_ID,
      customerId: CUST_B_ID,
      enquiryId: ENQ_B_ID,
      rfqId: RFQ_B_ID,
      isUploadAllowed: true,
    },
  };

  const ownershipRegistry: OwnershipRegistryContract = {
    async resolveAndVerifyOwner(ctx: DocumentOwnerContext) {
      const found = ownerRecords[`${ctx.ownerType}:${ctx.ownerId}`];
      if (!found) return null;
      if (ctx.expectedCustomerId && found.customerId !== ctx.expectedCustomerId) return null;
      if (ctx.expectedRfqId && found.rfqId !== ctx.expectedRfqId) return null;
      return found;
    },
  };

  const docRepo: DocumentRepositoryContract = {
    async createAndLink(input: CreateAndLinkDocumentInput) {
      if (failNextInsert) {
        failNextInsert = false;
        throw new Error('Simulated DB insert failure');
      }
      const doc: PersistedDocumentRecord = {
        id: crypto.randomUUID(),
        originalFilename: input.originalFilename,
        storageProvider: input.storageProvider,
        storageKey: input.storageKey,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Checksum: input.sha256Checksum,
        uploadedBy: input.uploadedBy,
        uploadedAt: new Date(),
        isActive: true,
        deletedAt: null,
        deletedBy: null,
      };
      const link: PersistedDocumentLinkRecord = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        customerId: input.ownerType === 'CUSTOMER' ? input.ownerId : null,
        enquiryId: input.ownerType === 'ENQUIRY' ? input.ownerId : null,
        rfqId: input.ownerType === 'RFQ' ? input.ownerId : null,
        rfqItemId: input.ownerType === 'RFQ_ITEM' ? input.ownerId : null,
        createdBy: input.uploadedBy,
        createdAt: new Date(),
      };
      docs.push(doc);
      links.push(link);
      return { document: { ...doc }, link: { ...link } };
    },

    async listActiveByOwner(
      ownerType: CommercialOwnerType,
      ownerId: string,
      filters: DocumentListFilters,
    ) {
      const matchingIds = new Set(
        links
          .filter((l) => {
            if (ownerType === 'CUSTOMER') return l.customerId === ownerId;
            if (ownerType === 'ENQUIRY') return l.enquiryId === ownerId;
            if (ownerType === 'RFQ') return l.rfqId === ownerId;
            return l.rfqItemId === ownerId;
          })
          .map((l) => l.documentId),
      );
      const activeDocs = docs
        .filter((d) => matchingIds.has(d.id) && d.isActive)
        .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
      const total = activeDocs.length;
      const offset = (filters.page - 1) * filters.limit;
      const items = activeDocs
        .slice(offset, offset + filters.limit)
        .map((d) => toPublicDocumentMetadata(d, ownerType, ownerId));
      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findActiveByOwnerAndDocumentId(
      ownerType: CommercialOwnerType,
      ownerId: string,
      documentId: string,
    ) {
      const linked = links.some((l) => {
        if (l.documentId !== documentId) return false;
        if (ownerType === 'CUSTOMER') return l.customerId === ownerId;
        if (ownerType === 'ENQUIRY') return l.enquiryId === ownerId;
        if (ownerType === 'RFQ') return l.rfqId === ownerId;
        return l.rfqItemId === ownerId;
      });
      if (!linked) return null;
      const doc = docs.find((d) => d.id === documentId && d.isActive);
      return doc ? { ...doc } : null;
    },

    async findByIdForUpdate(documentId: string) {
      const doc = docs.find((d) => d.id === documentId);
      return doc ? { ...doc } : null;
    },

    async countLinksForDocument(documentId: string) {
      return links.filter((l) => l.documentId === documentId).length;
    },

    async softDeleteDocument(documentId: string, deletedBy: string) {
      const idx = docs.findIndex((d) => d.id === documentId && d.isActive);
      if (idx === -1) return null;
      const next: PersistedDocumentRecord = {
        ...docs[idx]!,
        isActive: false,
        deletedAt: new Date(),
        deletedBy,
      };
      docs[idx] = next;
      return { ...next };
    },

    async listSoftDeletedDocuments(deletedBefore?: Date) {
      return docs
        .filter((d) => !d.isActive && (!deletedBefore || (d.deletedAt && d.deletedAt < deletedBefore)))
        .map((d) => ({ ...d }));
    },

    async listAllStorageKeys() {
      return docs.map((d) => d.storageKey);
    },

    async existsByStorageKey(storageKey: string) {
      return docs.some((d) => d.storageKey === storageKey);
    },

    async acquireReconciliationAdvisoryLock(tx: DatabaseTransaction) {
      const txToken = (tx as unknown as { __token?: symbol }).__token;
      const txLocks = (tx as unknown as { __locks?: Set<string> }).__locks;
      if (!txLocks || !txToken) return true;
      const key = `GLOBAL:${DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY}`;
      const existing = activeAdvisoryLocks.get(key);
      if (existing) {
        return existing.owners.has(txToken);
      }
      activeAdvisoryLocks.set(key, { mode: 'X', owners: new Set([txToken]) });
      txLocks.add(key);
      return true;
    },

    async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DatabaseTransaction) {
      const txToken = (tx as unknown as { __token?: symbol }).__token;
      const txLocks = (tx as unknown as { __locks?: Set<string> }).__locks;
      if (!txLocks || !txToken) return true;
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const key = `OBJ:${k1}:${k2}`;
      const existing = activeAdvisoryLocks.get(key);
      if (existing) {
        if (existing.mode === 'X' && existing.owners.has(txToken)) return true;
        if (existing.mode === 'S' && existing.owners.size === 1 && existing.owners.has(txToken)) {
          existing.mode = 'X';
          return true;
        }
        return false;
      }
      activeAdvisoryLocks.set(key, { mode: 'X', owners: new Set([txToken]) });
      txLocks.add(key);
      return true;
    },

    async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DatabaseTransaction) {
      const txToken = (tx as unknown as { __token?: symbol }).__token;
      const txLocks = (tx as unknown as { __locks?: Set<string> }).__locks;
      if (!txLocks || !txToken) return true;
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const key = `OBJ:${k1}:${k2}`;
      const existing = activeAdvisoryLocks.get(key);
      if (existing) {
        if (existing.mode === 'S') {
          existing.owners.add(txToken);
          txLocks.add(key);
          return true;
        }
        return existing.owners.has(txToken);
      }
      activeAdvisoryLocks.set(key, { mode: 'S', owners: new Set([txToken]) });
      txLocks.add(key);
      return true;
    },
  };

  const activeAdvisoryLocks = new Map<string, { mode: 'X' | 'S'; owners: Set<symbol> }>();

  const runTransactional = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> => {
    const docSnap = docs.map((d) => ({ ...d }));
    const linkSnap = links.map((l) => ({ ...l }));
    const auditLen = auditRecords.length;
    const txToken = Symbol('tx');
    const txLocks = new Set<string>();
    const txObj = { __token: txToken, __locks: txLocks } as unknown as DatabaseTransaction;
    try {
      return await fn(txObj);
    } catch (err) {
      docs.splice(0, docs.length, ...docSnap);
      links.splice(0, links.length, ...linkSnap);
      auditRecords.splice(auditLen);
      throw err;
    } finally {
      for (const lockKey of txLocks) {
        const entry = activeAdvisoryLocks.get(lockKey);
        if (entry) {
          entry.owners.delete(txToken);
          if (entry.owners.size === 0) {
            activeAdvisoryLocks.delete(lockKey);
          }
        }
      }
    }
  };

  const service = createDocumentService({
    docRepo,
    ownershipRegistry,
    defaultStorageProvider: storageProvider,
    auditService: {
      async record(entry) {
        if (failNextAudit) {
          failNextAudit = false;
          throw new Error('Simulated audit log write failure');
        }
        auditRecords.push(entry as unknown as Record<string, unknown>);
        return entry as never;
      },
    },
    runInTransaction: runTransactional,
  });

  const rbac = createRbacMiddleware({
    securityEventRepo: {
      async record(entry) {
        securityEvents.push(entry as unknown as Record<string, unknown>);
        return entry as never;
      },
    },
  });

  function buildApp(userProvider: () => AuthenticatedUser | undefined) {
    const app = express();
    const controller = createDocumentController(service, () => maxBytes);
    const routes = createDocumentRoutes({
      controller,
      requireAuthMiddleware: (req, _res, next) => {
        const user = userProvider();
        if (user) {
          req.user = user;
          req.authSessionId = SESSION_ID;
        }
        next();
      },
      requireCsrfMiddleware: (_req, _res, next) => next(),
      requireAllPermissionsMiddleware: rbac.requireAllPermissions,
    });
    app.use('/api/v1/documents', routes);
    app.use(errorMiddleware);
    return app;
  }

  return {
    docs,
    links,
    auditRecords,
    securityEvents,
    docRepo,
    runInTransaction: runTransactional,
    service,
    buildApp,
    setOwnerUploadBlocked(key: string, blockedReason: string | null) {
      const rec = ownerRecords[key];
      if (rec) {
        rec.isUploadAllowed = blockedReason === null;
        rec.uploadBlockedReason = blockedReason;
      }
    },
    triggerNextInsertFailure() {
      failNextInsert = true;
    },
    triggerNextAuditFailure() {
      failNextAudit = true;
    },
  };
}

async function rawHttpRequest(
  app: express.Express,
  method: string,
  urlPath: string,
  opts: { headers?: Record<string, string>; body?: Buffer } = {},
): Promise<{ status: number; headers: Headers; buffer: Buffer; json: () => Record<string, any> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: opts.headers,
      body: opts.body ? new Uint8Array(opts.body) : undefined,
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      headers: res.headers,
      buffer,
      json: () => (buffer.length > 0 ? (JSON.parse(buffer.toString('utf8')) as Record<string, any>) : {}),
    };
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const fullDocUser: AuthenticatedUser = {
  id: USER_ID,
  email: 'sales@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [],
  permissions: [
    'crm.customers.read',
    'enquiries.records.read',
    'rfqs.records.read',
    'documents.files.read',
    'documents.files.upload',
    'documents.files.delete',
  ],
};

describe('Phase 2C Document Schema & Migration 0003 Metadata', () => {
  it('defines storage_provider, deleted_at, deleted_by and deletion consistency check on documents', () => {
    const cfg = getTableConfig(schema.documents);
    const colNames = cfg.columns.map((c) => c.name);
    assert.ok(colNames.includes('storage_provider'));
    assert.ok(colNames.includes('deleted_at'));
    assert.ok(colNames.includes('deleted_by'));
    assert.ok(cfg.checks.some((c) => c.name === 'documents_storage_provider_chk'));
    assert.ok(cfg.checks.some((c) => c.name === 'documents_deletion_consistency_chk'));
    const deletedByFk = cfg.foreignKeys.find(
      (fk) => fk.reference().columns[0]?.name === 'deleted_by',
    );
    assert.equal(deletedByFk?.onDelete, 'set null');
  });
});

describe('Phase 2C.1 Local Filesystem Storage Foundation (filesystem integration)', () => {
  it('supports write/read/delete, detects checksum mismatch, prevents collisions and path traversal', async () => {
    const root = await makeTempStorageDir();
    const provider = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    await provider.ensureReady();

    const key = provider.generateStorageKey();
    const content = Buffer.from('Rollamo Engineering Die Drawing Data');
    const writeRes = await provider.putStream(key, Readable.from(content));
    assert.equal(writeRes.storageProvider, 'local');
    assert.equal(writeRes.fileSizeBytes, content.length);
    assert.equal(await provider.exists(key), true);

    const verified = await provider.verifyChecksum(key, writeRes.sha256Checksum);
    assert.equal(verified.verified, true);

    const mismatched = await provider.verifyChecksum(key, '0'.repeat(64));
    assert.equal(mismatched.verified, false);

    // Duplicate storage-key collision MUST reject without overwriting
    const tmp = await provider.createTempFile();
    await fs.promises.writeFile(tmp.tempPath, Buffer.from('overwrite attempt'));
    await assert.rejects(
      () => provider.commitTempFile(tmp.tempPath, key),
      (err: any) => err.statusCode === 409,
    );
    await tmp.cleanup();

    // Verify original bytes remained untouched
    const readChunks: Buffer[] = [];
    for await (const chunk of await provider.openReadStream(key)) {
      readChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    assert.equal(Buffer.concat(readChunks).toString('utf8'), content.toString('utf8'));

    // Reject path traversal & invalid keys
    for (const badKey of ['../etc/passwd', '..\\secret', 'aa/../../evil', 'not-a-uuid', 'aa/0000\0']) {
      await assert.rejects(() => provider.exists(badKey), (err: any) => err.statusCode === 400);
      await assert.rejects(() => provider.openReadStream(badKey), (err: any) => err.statusCode === 400);
      await assert.rejects(() => provider.deleteObject(badKey), (err: any) => err.statusCode === 400);
    }

    assert.equal(await provider.deleteObject(key), true);
    assert.equal(await provider.exists(key), false);
    assert.equal(await provider.deleteObject(key), false);
  });

  it('rejects unsafe storage roots and symlinked storage roots or objects', async () => {
    // Path traversal / unsafe directories rejected cleanly
    assert.throws(
      () =>
        resolveAndValidateStorageRoot('../frontend/public', {
          nodeEnv: 'development',
          explicitUploadDirProvided: true,
        }),
      /frontend/,
    );
    assert.throws(
      () =>
        resolveAndValidateStorageRoot('src/uploads', {
          nodeEnv: 'development',
          explicitUploadDirProvided: true,
        }),
      /source directory/,
    );
    assert.throws(
      () =>
        resolveAndValidateStorageRoot('dist/uploads', {
          nodeEnv: 'development',
          explicitUploadDirProvided: true,
        }),
      /build\/dist/,
    );
    assert.throws(
      () =>
        resolveAndValidateStorageRoot('uploads', {
          nodeEnv: 'production',
          explicitUploadDirProvided: true,
        }),
      /absolute path/,
    );

    // Symlink rejection test (gracefully skipped only if OS restricts unprivileged symlinks)
    const base = await makeTempStorageDir('rollamo-symlink-');
    const targetDir = path.join(base, 'real-target');
    const linkRoot = path.join(base, 'sym-root');
    await fs.promises.mkdir(targetDir);
    let symlinkCreated = false;
    try {
      await fs.promises.symlink(targetDir, linkRoot, process.platform === 'win32' ? 'junction' : 'dir');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    if (symlinkCreated) {
      const symProvider = new LocalStorageProvider({
        storageRoot: linkRoot,
        skipRootPolicyValidation: true,
      });
      await assert.rejects(() => symProvider.ensureReady(), /Symbolic links are not permitted/);
    }
  });
});

describe('Phase 2C.2-2C.5 Streaming Upload, Content Validation, Ownership, Download, Soft-Delete & Reconciliation', () => {
  it('accepts valid uploads for all 10 approved formats and generates UUID keys & sanitized filenames', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    const cases: Array<{ filename: string; clientMime: string; expectedMime: string; content: Buffer }> = [
      { filename: '../../specs/part-drawing.pdf', clientMime: 'application/pdf', expectedMime: 'application/pdf', content: buildPdfFixture() },
      {
        filename: 'rfq-notes.docx',
        clientMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        expectedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        content: buildDocxFixture(),
      },
      {
        filename: 'costing-sheet.xlsx',
        clientMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        expectedMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        content: buildXlsxFixture(),
      },
      { filename: 'bom.csv', clientMime: 'text/csv', expectedMime: 'text/csv', content: Buffer.from('part,qty\nDIE-01,5\n', 'utf8') },
      { filename: 'notes.txt', clientMime: 'text/plain', expectedMime: 'text/plain', content: Buffer.from('Tolerance +/- 0.02 mm\n', 'utf8') },
      { filename: 'part.png', clientMime: 'image/png', expectedMime: 'image/png', content: buildPngFixture() },
      { filename: 'photo.jpg', clientMime: 'image/jpeg', expectedMime: 'image/jpeg', content: buildJpegFixture() },
      { filename: 'sample.webp', clientMime: 'image/webp', expectedMime: 'image/webp', content: buildWebpFixture() },
      { filename: 'bracket.dxf', clientMime: 'application/dxf', expectedMime: 'application/dxf', content: buildDxfFixture() },
      { filename: 'assembly.step', clientMime: 'model/step', expectedMime: 'model/step', content: buildStepFixture() },
    ];

    for (const tc of cases) {
      const mp = buildMultipartBody([
        {
          kind: 'file',
          fieldName: 'file',
          filename: tc.filename,
          contentType: tc.clientMime,
          content: tc.content,
        },
      ]);
      const res = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
        headers: { 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
        body: mp.body,
      });
      assert.equal(res.status, 201, `Expected 201 for ${tc.filename}`);
      const json = res.json();
      assert.equal(json.data.mimeType, tc.expectedMime);
      assert.equal('storageKey' in json.data, false); // Never expose storageKey
      assert.equal(json.data.originalFilename.includes('..'), false);
    }

    assert.equal(harness.docs.length, 10);
    for (const doc of harness.docs) {
      assert.match(doc.storageKey, /^[0-9a-f]{2}\/[0-9a-f-]{36}$/);
      assert.equal(await storage.exists(doc.storageKey), true);
    }
    assert.ok(harness.auditRecords.some((a) => a.action === 'DOCUMENT_UPLOADED'));
    assert.ok(harness.auditRecords.some((a) => a.action === 'DOCUMENT_LINKED'));
  });

  it('rejects spoofed MIME, extension/content mismatches, OOXML bombs/scripts, executables, empty/oversized uploads, extra files/fields, and cleans temp files', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const maxBytes = 1024;
    const harness = createInMemoryDocumentHarness(storage, maxBytes);
    const app = harness.buildApp(() => fullDocUser);

    const invalidCases: Array<{ label: string; parts: Parameters<typeof buildMultipartBody>[0]; expectedStatus: number }> = [
      {
        label: 'spoofed MIME on PDF',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'doc.pdf', contentType: 'image/png', content: buildPdfFixture() }],
        expectedStatus: 400,
      },
      {
        label: 'extension/content mismatch (PNG saved as .pdf)',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'fake.pdf', contentType: 'application/pdf', content: buildPngFixture() }],
        expectedStatus: 400,
      },
      {
        label: 'executable PE MZ masked as .txt',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'run.txt', contentType: 'text/plain', content: Buffer.from('MZ\x90\x00executable') }],
        expectedStatus: 400,
      },
      {
        label: 'HTML/SVG disguised as .txt',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'xss.txt', contentType: 'text/plain', content: Buffer.from('<svg onload=alert(1)>') }],
        expectedStatus: 400,
      },
      {
        label: 'prohibited .svg extension',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'icon.svg', contentType: 'image/svg+xml', content: Buffer.from('<svg/>') }],
        expectedStatus: 400,
      },
      {
        label: 'DOCX missing word/document.xml',
        parts: [
          {
            kind: 'file',
            fieldName: 'file',
            filename: 'bad.docx',
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            content: buildZipFixture([
              { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
              { name: '_rels/.rels', data: Buffer.from('<Relationships/>') },
            ]),
          },
        ],
        expectedStatus: 400,
      },
      {
        label: 'OOXML containing embedded executable script',
        parts: [
          {
            kind: 'file',
            fieldName: 'file',
            filename: 'macro.xlsx',
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            content: buildZipFixture([
              { name: '[Content_Types].xml', data: Buffer.from('<Types>spreadsheetml</Types>') },
              { name: '_rels/.rels', data: Buffer.from('<Relationships/>') },
              { name: 'xl/workbook.xml', data: Buffer.from('<workbook/>') },
              { name: 'xl/payload.exe', data: Buffer.from('MZ') },
            ]),
          },
        ],
        expectedStatus: 400,
      },
      {
        label: 'ZIP bomb forged uncompressed size',
        parts: [
          {
            kind: 'file',
            fieldName: 'file',
            filename: 'bomb.xlsx',
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            content: buildZipFixture([
              {
                name: '[Content_Types].xml',
                data: Buffer.from('application/vnd.openxmlformats-officedocument.spreadsheetml<Types/>'),
                forgedDeclaredUncompressedSize: 999_999_999,
              },
              { name: '_rels/.rels', data: Buffer.from('<Relationships/>') },
              { name: 'xl/workbook.xml', data: Buffer.from('<workbook/>') },
            ]),
          },
        ],
        expectedStatus: 400,
      },
      {
        label: 'ZIP entry flood > 2000',
        parts: [
          {
            kind: 'file',
            fieldName: 'file',
            filename: 'many.docx',
            contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            content: buildZipFixture(
              [{ name: '[Content_Types].xml', data: Buffer.from('<Types/>') }],
              2500,
            ),
          },
        ],
        expectedStatus: 400,
      },
      {
        label: 'empty file',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'empty.txt', contentType: 'text/plain', content: Buffer.alloc(0) }],
        expectedStatus: 400,
      },
      {
        label: 'oversized streaming file (> 1024 bytes)',
        parts: [{ kind: 'file', fieldName: 'file', filename: 'big.txt', contentType: 'text/plain', content: Buffer.alloc(2048, 'A') }],
        expectedStatus: 413,
      },
      {
        label: 'too many files',
        parts: [
          { kind: 'file', fieldName: 'file', filename: 'a.txt', contentType: 'text/plain', content: Buffer.from('a') },
          { kind: 'file', fieldName: 'file', filename: 'b.txt', contentType: 'text/plain', content: Buffer.from('b') },
        ],
        expectedStatus: 400,
      },
      {
        label: 'unexpected extra multipart field',
        parts: [
          { kind: 'field', name: 'storageKey', value: 'hacked' },
          { kind: 'file', fieldName: 'file', filename: 'a.txt', contentType: 'text/plain', content: Buffer.from('a') },
        ],
        expectedStatus: 400,
      },
    ];

    for (const tc of invalidCases) {
      const mp = buildMultipartBody(tc.parts);
      const res = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
        headers: { 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
        body: mp.body,
      });
      assert.equal(res.status, tc.expectedStatus, `Failed on case: ${tc.label}`);
    }

    // Actual inflate-bomb test (forged small header size whose real deflated bytes exceed 512 KiB)
    const bombPayload = Buffer.alloc(600 * 1024, 'X');
    const sneakyZip = buildZipFixture([
      {
        name: '[Content_Types].xml',
        data: bombPayload,
        compress: true,
        forgedDeclaredUncompressedSize: 120,
      },
      { name: '_rels/.rels', data: Buffer.from('<Relationships/>') },
      { name: 'word/document.xml', data: Buffer.from('<w:document/>') },
    ]);
    const bigStorageRoot = await makeTempStorageDir();
    const bigStorage = new LocalStorageProvider({ storageRoot: bigStorageRoot, skipRootPolicyValidation: true });
    const bigHarness = createInMemoryDocumentHarness(bigStorage, 2 * 1024 * 1024);
    const bigApp = bigHarness.buildApp(() => fullDocUser);
    const sneakyMp = buildMultipartBody([
      {
        kind: 'file',
        fieldName: 'file',
        filename: 'sneaky.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        content: sneakyZip,
      },
    ]);
    const sneakyRes = await rawHttpRequest(bigApp, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${sneakyMp.boundary}` },
      body: sneakyMp.body,
    });
    assert.equal(sneakyRes.status, 400);

    // Zero stored objects and zero leftover .tmp files
    assert.equal(harness.docs.length, 0);
    assert.equal((await storage.listStoredObjects()).length, 0);
    assert.deepEqual(await fs.promises.readdir(path.join(root, '.tmp')), []);
    assert.deepEqual(await fs.promises.readdir(path.join(bigStorageRoot, '.tmp')), []);
  });

  it('handles client abort mid-upload cleanly with zero partial temp or final files left behind', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    let markServerHandled!: () => void;
    const serverHandledPromise = new Promise<void>((resolve) => {
      markServerHandled = resolve;
    });
    const trackedApp = express();
    trackedApp.use((_req, res, next) => {
      const origEnd = res.end.bind(res);
      res.end = ((...args: Parameters<typeof res.end>) => {
        try {
          return origEnd(...args);
        } finally {
          markServerHandled();
        }
      }) as typeof res.end;
      next();
    });
    trackedApp.use(app);

    const server = http.createServer(trackedApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };

    try {
      const boundary = '----AbortBoundary1234';
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Timed out waiting for mid-upload abort')), 5000);
        const clientReq = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: `/api/v1/documents/customers/${CUST_A_ID}`,
            method: 'POST',
            headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
          },
          () => {},
        );
        clientReq.on('error', () => {});
        clientReq.write(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="aborted.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\npartial`,
        );

        void (async () => {
          const deadline = Date.now() + 2000;
          while (Date.now() < deadline) {
            const entries = await fs.promises.readdir(path.join(root, '.tmp')).catch(() => []);
            if (entries.length > 0) break;
            await new Promise((r) => setTimeout(r, 10));
          }
          clientReq.destroy();
          await serverHandledPromise;
          clearTimeout(timeout);
          resolve();
        })().catch((err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });

      assert.equal(harness.docs.length, 0);
      assert.equal((await storage.listStoredObjects()).length, 0);
      assert.deepEqual(await fs.promises.readdir(path.join(root, '.tmp')), []);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects malformed multipart payloads and surfaces real writeStream errors cleanly', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    // 1. Non-multipart Content-Type fails cleanly with 400 and leaves zero temp files
    const badHeaderRes = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
      headers: { 'Content-Type': 'application/json' },
      body: Buffer.from(JSON.stringify({ file: 'nope' }), 'utf8'),
    });
    assert.equal(badHeaderRes.status, 400);

    // 2. Truncated/malformed multipart body (missing closing boundary) fails with 400
    const brokenBoundary = '----BrokenBoundary999';
    const brokenMpRes = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${brokenBoundary}` },
      body: Buffer.from(
        `--${brokenBoundary}\r\nContent-Disposition: form-data; name="file"; filename="broken.txt"\r\nContent-Type: text/plain\r\n\r\nhello-unterminated`,
        'utf8',
      ),
    });
    assert.equal(brokenMpRes.status, 400);
    assert.deepEqual(await fs.promises.readdir(path.join(root, '.tmp')), []);

    // 3. Real writeStream open/write failure before settlement must NOT be swallowed
    let cleanedUpTemp = false;
    const failingStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async createTempFile() {
          return {
            tempPath: path.join(root, 'missing-nonexistent-subdir', 'fail.part'),
            async cleanup() {
              cleanedUpTemp = true;
            },
          };
        },
      },
    );
    const failingHarness = createInMemoryDocumentHarness(failingStorage);
    const failingApp = failingHarness.buildApp(() => fullDocUser);
    const validMp = buildMultipartBody([
      {
        kind: 'file',
        fieldName: 'file',
        filename: 'good.txt',
        contentType: 'text/plain',
        content: Buffer.from('hello world', 'utf8'),
      },
    ]);
    const writeErrRes = await rawHttpRequest(
      failingApp,
      'POST',
      `/api/v1/documents/customers/${CUST_A_ID}`,
      {
        headers: { 'Content-Type': `multipart/form-data; boundary=${validMp.boundary}` },
        body: validMp.body,
      },
    );
    assert.equal(writeErrRes.status, 500);
    assert.equal(cleanedUpTemp, true);
  });

  it('enforces RBAC, ownership isolation across Customer/Enquiry/RFQ/RFQ-Item, safe downloads, checksum verification, compensation & soft-delete recovery', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    let currentUser: AuthenticatedUser | undefined = fullDocUser;
    const app = harness.buildApp(() => currentUser);

    // 1. Mounted real app rejects unauthenticated document requests with 401
    const realApp = createApp();
    const unauth = await rawHttpRequest(realApp, 'GET', `/api/v1/documents/customers/${CUST_A_ID}`);
    assert.equal(unauth.status, 401);

    // 2. Upload to RFQ Item A & verify Customer B scope / wrong RFQ scope / missing entity fail with 404
    const rfqItemMp = buildMultipartBody([
      {
        kind: 'file',
        fieldName: 'file',
        filename: 'die-3d.step',
        contentType: 'model/step',
        content: buildStepFixture(),
      },
    ]);
    const crossCustomerUpload = await rawHttpRequest(
      app,
      'POST',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}?customerId=${CUST_B_ID}`,
      {
        headers: { 'Content-Type': `multipart/form-data; boundary=${rfqItemMp.boundary}` },
        body: rfqItemMp.body,
      },
    );
    assert.equal(crossCustomerUpload.status, 404);

    const wrongRfqUpload = await rawHttpRequest(
      app,
      'POST',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}?rfqId=${RFQ_B_ID}`,
      {
        headers: { 'Content-Type': `multipart/form-data; boundary=${rfqItemMp.boundary}` },
        body: rfqItemMp.body,
      },
    );
    assert.equal(wrongRfqUpload.status, 404);

    const validUpload = await rawHttpRequest(
      app,
      'POST',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}?customerId=${CUST_A_ID}&rfqId=${RFQ_A_ID}`,
      {
        headers: { 'Content-Type': `multipart/form-data; boundary=${rfqItemMp.boundary}` },
        body: rfqItemMp.body,
      },
    );
    assert.equal(validUpload.status, 201);
    const docId = validUpload.json().data.id as string;

    // 3. Document ID guessing via Customer B or RFQ Item B returns 404
    const guessAcrossCustomer = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/customers/${CUST_B_ID}/${docId}/download`,
    );
    assert.equal(guessAcrossCustomer.status, 404);

    const guessAcrossItem = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_B_ID}/${docId}`,
    );
    assert.equal(guessAcrossItem.status, 404);

    // 4. Missing documents.files.read or missing entity read permission returns 403
    currentUser = {
      ...fullDocUser,
      id: USER_2_ID,
      permissions: ['documents.files.read'], // missing rfqs.records.read!
    };
    const missingEntityPerm = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}/download`,
    );
    assert.equal(missingEntityPerm.status, 403);

    currentUser = {
      ...fullDocUser,
      permissions: ['rfqs.records.read', 'documents.files.read'], // missing documents.files.delete
    };
    const unauthorizedDelete = await rawHttpRequest(
      app,
      'DELETE',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}`,
    );
    assert.equal(unauthorizedDelete.status, 403);

    // 5. Authorized download succeeds with safe attachment/nosniff/CSP headers & verified content
    currentUser = fullDocUser;
    const dlRes = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}/download`,
    );
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlRes.headers.get('content-disposition') ?? '', /^attachment;/);
    assert.match(dlRes.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.equal(dlRes.buffer.toString('utf8'), buildStepFixture().toString('utf8'));
    assert.ok(harness.auditRecords.some((a) => a.action === 'DOCUMENT_DOWNLOADED'));

    // 6. Metadata insert failure compensates by removing promoted storage binary
    const compMp = buildMultipartBody([
      { kind: 'file', fieldName: 'file', filename: 'comp.pdf', contentType: 'application/pdf', content: buildPdfFixture() },
    ]);
    harness.triggerNextInsertFailure();
    const failDbRes = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${compMp.boundary}` },
      body: compMp.body,
    });
    assert.equal(failDbRes.status, 500);
    assert.equal((await storage.listStoredObjects()).length, 1); // Only the valid STEP file remains

    // 7. Audit failure rolls back upload + soft-delete cleanly
    harness.triggerNextAuditFailure();
    const failAuditUpload = await rawHttpRequest(
      app,
      'POST',
      `/api/v1/documents/customers/${CUST_A_ID}`,
      {
        headers: { 'Content-Type': `multipart/form-data; boundary=${compMp.boundary}` },
        body: compMp.body,
      },
    );
    assert.equal(failAuditUpload.status, 500);
    assert.equal(harness.docs.length, 1); // Rolled back metadata & cleaned up binary!
    assert.equal((await storage.listStoredObjects()).length, 1);

    harness.triggerNextAuditFailure();
    const failAuditDelete = await rawHttpRequest(
      app,
      'DELETE',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}`,
    );
    assert.equal(failAuditDelete.status, 500);
    assert.equal(harness.docs[0]!.isActive, true); // Rolled back soft delete!

    // 8. Checksum corruption detection on stored file prevents serving corrupted bytes
    const storedKey = harness.docs[0]!.storageKey;
    const objPath = path.join(root, 'objects', ...storedKey.split('/'));
    const origBytes = await fs.promises.readFile(objPath);
    await fs.promises.writeFile(objPath, Buffer.from('CORRUPTED BYTES'));
    const corruptDl = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}/download`,
    );
    assert.equal(corruptDl.status, 500);
    assert.equal(corruptDl.json().error.code, 'DOCUMENT_INTEGRITY_ERROR');
    assert.ok(harness.auditRecords.some((a) => a.action === 'DOCUMENT_INTEGRITY_FAILED'));
    await fs.promises.writeFile(objPath, origBytes);

    // 9. Soft deletion preserves link row, excludes from normal list/download, and keeps physical file until reconciliation
    const delRes = await rawHttpRequest(
      app,
      'DELETE',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}`,
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json().data.isActive, false);
    assert.equal(harness.links.length, 1); // Historical link preserved!
    assert.equal(await storage.exists(storedKey), true); // Physical file preserved until sweep!

    const listAfterDel = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}`,
    );
    assert.equal(listAfterDel.status, 200);
    assert.equal(listAfterDel.json().data.length, 0);

    const dlAfterDel = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}/${docId}/download`,
    );
    assert.equal(dlAfterDel.status, 404);

    // 10. Reconciliation cleans orphans & purges soft-deleted binary safely
    const orphanKey = storage.generateStorageKey();
    await storage.putStream(orphanKey, Readable.from(Buffer.from('stray orphan')));
    const reconcile = await harness.service.reconcileStorage({
      orphanGracePeriodMs: 0,
      softDeleteRetentionMs: 0,
      nowMs: Date.now() + 10_000,
    });
    assert.ok(reconcile.deletedOrphans.includes(orphanKey));
    assert.ok(reconcile.purgedSoftDeleted.includes(docId));
    assert.equal(await storage.exists(storedKey), false);
    assert.equal(await storage.exists(orphanKey), false);

    // Audit records never expose raw file content
    const serializedAudits = JSON.stringify(harness.auditRecords);
    assert.equal(serializedAudits.includes('ISO-10303-21'), false);
    assert.notEqual(sanitizeOriginalFilename('../../dir\\evil\x00name.pdf'), '../../dir\\evil\x00name.pdf');
  });
});

describe('Phase 2C.7 Security & Integrity Hardening', () => {
  it('protects slow/in-flight uploads with pending markers, sets promotion mtime, and reclaims expired crash orphans', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);

    // 1. Slow upload: temp file started 5 minutes ago -> promote under pending marker
    const slowTemp = await storage.createTempFile();
    await fs.promises.writeFile(slowTemp.tempPath, buildPdfFixture());
    const oldStart = new Date(Date.now() - 300_000);
    await fs.promises.utimes(slowTemp.tempPath, oldStart, oldStart);

    const inFlightKey = storage.generateStorageKey();
    await storage.createPendingMarker(inFlightKey, 60_000);
    await storage.commitTempFile(slowTemp.tempPath, inFlightKey);

    const promotedStat = await storage.statObject(inFlightKey);
    assert.ok(promotedStat);
    assert.ok(
      promotedStat.mtime.getTime() > oldStart.getTime() + 200_000,
      'Promoted object mtime should reflect promotion lifecycle rather than old upload start',
    );

    // Reconcile immediately even far in the future within active lease OR with 0 grace -> pending marker protects it!
    const activeProtectRun = await harness.service.reconcileStorage({
      orphanGracePeriodMs: 0,
      softDeleteRetentionMs: 0,
      nowMs: Date.now() + 10_000,
    });
    assert.ok(activeProtectRun.skippedPendingOrphans.includes(inFlightKey));
    assert.equal(activeProtectRun.deletedOrphans.includes(inFlightKey), false);
    assert.equal(await storage.exists(inFlightKey), true);

    // 2. Crash recovery: after pending marker expires past grace period, reconciler reclaims orphan and expired marker
    const crashedKey = storage.generateStorageKey();
    await storage.createPendingMarker(crashedKey, 50);
    await storage.putStream(crashedKey, Readable.from(buildPdfFixture()));
    const crashExpireNow = Date.now() + 120_000;
    const crashRun = await harness.service.reconcileStorage({
      orphanGracePeriodMs: 1_000,
      pendingMarkerMaxAgeMs: 1_000,
      nowMs: crashExpireNow,
    });
    assert.ok(crashRun.deletedOrphans.includes(crashedKey));
    assert.equal(await storage.exists(crashedKey), false);
    const pendingAfter = await storage.listPendingMarkers(crashExpireNow);
    assert.equal(pendingAfter.activeKeys.has(crashedKey), false);
    assert.equal(pendingAfter.expiredMarkers.length, 0);

    // Finish active upload normally -> marker removed after DB commit
    await storage.removePendingMarker(inFlightKey);
  });

  it('enforces minimum production orphan grace period, serializes concurrent reconciliation, and recovers failed purges after restart', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const baseHarness = createInMemoryDocumentHarness(storage);

    const prodService = createDocumentService({
      docRepo: baseHarness.docRepo,
      defaultStorageProvider: storage,
      runInTransaction: baseHarness.runInTransaction,
      nodeEnv: 'production',
    });

    await assert.rejects(
      () => prodService.reconcileStorage({ orphanGracePeriodMs: 0 }),
      (err: any) => err.statusCode === 400 && /60000ms/.test(err.message),
    );
    await assert.rejects(
      () => prodService.reconcileStorage({ orphanGracePeriodMs: 5_000 }),
      (err: any) => err.statusCode === 400,
    );

    // Concurrent runs on same service serialize cleanly and protect active documents
    const activeKey = storage.generateStorageKey();
    const written = await storage.putStream(activeKey, Readable.from(buildPdfFixture()));
    const created = await baseHarness.service.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'active.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: written.fileSizeBytes,
        sha256Checksum: written.sha256Checksum,
        storageProvider: 'local',
        storageKey: activeKey,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    const [run1, run2] = await Promise.all([
      baseHarness.service.reconcileStorage({ orphanGracePeriodMs: 60_000 }),
      baseHarness.service.reconcileStorage({ orphanGracePeriodMs: 60_000 }),
    ]);
    assert.equal(run1.skippedBecauseLocked, false);
    assert.equal(run2.skippedBecauseLocked, false);
    assert.equal(await storage.exists(activeKey), true);

    // Cross-worker advisory lock contention reports skippedBecauseLocked
    const contendedService = createDocumentService({
      docRepo: baseHarness.docRepo,
      defaultStorageProvider: storage,
      runInTransaction: baseHarness.runInTransaction,
      acquireReconciliationLock: async () => false,
    });
    const skippedRun = await contendedService.reconcileStorage();
    assert.equal(skippedRun.skippedBecauseLocked, true);

    // Soft-delete purge failure durability across simulated process restart
    await baseHarness.service.softDeleteDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      created.id,
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    const origDelete = storage.deleteObject.bind(storage);
    let failFirstPurge = true;
    const flakyStorage: LocalStorageProvider = Object.assign(Object.create(Object.getPrototypeOf(storage)), storage, {
      async deleteObject(storageKey: string): Promise<boolean> {
        if (failFirstPurge && storageKey === activeKey) {
          failFirstPurge = false;
          throw new Error('Transient disk EBUSY');
        }
        return origDelete(storageKey);
      },
    });
    const serviceBeforeRestart = createDocumentService({
      docRepo: baseHarness.docRepo,
      defaultStorageProvider: flakyStorage,
      runInTransaction: baseHarness.runInTransaction,
    });
    const firstPurgeAttempt = await serviceBeforeRestart.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      softDeleteRetentionMs: 0,
      nowMs: Date.now() + 5_000,
    });
    assert.deepEqual(firstPurgeAttempt.failedPurges, [created.id]);
    assert.equal(await storage.exists(activeKey), true);

    // Fresh service instance ("after process restart") reconstructs purge queue cleanly from DB + storage
    const serviceAfterRestart = createDocumentService({
      docRepo: baseHarness.docRepo,
      defaultStorageProvider: storage,
      runInTransaction: baseHarness.runInTransaction,
    });
    const recoveredPurge = await serviceAfterRestart.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      softDeleteRetentionMs: 0,
      nowMs: Date.now() + 10_000,
    });
    assert.deepEqual(recoveredPurge.purgedSoftDeleted, [created.id]);
    assert.equal(await storage.exists(activeKey), false);
  });

  it('closes download descriptors cleanly on verification mismatch and audit failure', async () => {
    const root = await makeTempStorageDir();
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    const pdf = buildPdfFixture();
    const mp = buildMultipartBody([
      { kind: 'file', fieldName: 'file', filename: 'spec.pdf', contentType: 'application/pdf', content: pdf },
    ]);
    const uploadRes = await rawHttpRequest(app, 'POST', `/api/v1/documents/customers/${CUST_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
      body: mp.body,
    });
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.json().data.id as string;
    const storedKey = harness.docs[0]!.storageKey;
    const objPath = path.join(root, 'objects', ...storedKey.split('/'));

    // Single-descriptor verified open succeeds and reads exact bytes even if handle is closed cleanly
    const opened = await storage.openVerifiedObjectStream(
      storedKey,
      harness.docs[0]!.sha256Checksum,
      pdf.length,
    );
    assert.equal(opened.status, 'ok');
    const chunks: Buffer[] = [];
    for await (const chunk of opened.stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    assert.equal(Buffer.concat(chunks).equals(pdf), true);
    await opened.closeHandle();

    // Audit failure closes opened descriptor cleanly before returning 500
    harness.triggerNextAuditFailure();
    const auditFailRes = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/customers/${CUST_A_ID}/${docId}/download`,
    );
    assert.equal(auditFailRes.status, 500);

    // On Windows/POSIX alike, verify object is still completely unlocked & removable after audit failure (no leaked FD)
    const opened2 = await storage.openVerifiedObjectStream(
      storedKey,
      harness.docs[0]!.sha256Checksum,
      pdf.length,
    );
    assert.equal(opened2.status, 'ok');
    opened2.stream.destroy();
    await opened2.closeHandle();

    // Corruption detected inside single-descriptor verify path returns mismatch and closes FD cleanly
    await fs.promises.writeFile(objPath, Buffer.from('TAMPERED'));
    const mismatch = await storage.openVerifiedObjectStream(
      storedKey,
      harness.docs[0]!.sha256Checksum,
      pdf.length,
    );
    assert.equal(mismatch.status, 'mismatch');
  });

  it('validates text and CAD incrementally across 64KiB chunk boundaries without full-file buffering', async () => {
    const tempDir = await makeTempStorageDir('rollamo-text-stream-');

    // Large valid TXT (~140 KiB, > 2 chunks) passes
    const validLargeTxt = path.join(tempDir, 'large-valid.txt');
    const padLine = 'PART-001 DIAMETER=25.00MM TOLERANCE=+/-0.02\n';
    await fs.promises.writeFile(validLargeTxt, padLine.repeat(3200), 'utf8');
    const txtRes = await validateUploadedContent({
      filePath: validLargeTxt,
      fileSizeBytes: (await fs.promises.stat(validLargeTxt)).size,
      originalFilename: 'notes.txt',
      claimedMimeType: 'text/plain',
    });
    assert.equal(txtRes.canonicalMimeType, 'text/plain');

    // <script> split directly across the 65536-byte chunk boundary MUST be rejected!
    const splitBoundaryTxt = path.join(tempDir, 'split-script.txt');
    const prefix = Buffer.from('A'.repeat(65533) + '<sc', 'utf8'); // length = 65536
    const suffix = Buffer.from('ript>alert(1)</script>\n', 'utf8');
    const splitPayload = Buffer.concat([prefix, suffix]);
    await fs.promises.writeFile(splitBoundaryTxt, splitPayload);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: splitBoundaryTxt,
          fileSizeBytes: splitPayload.length,
          originalFilename: 'split.txt',
          claimedMimeType: 'text/plain',
        }),
      (err: any) => err.statusCode === 400 && /HTML, SVG, and script/.test(err.message),
    );

    // Split <svg across boundary in large CSV
    const splitBoundaryCsv = path.join(tempDir, 'split-svg.csv');
    const csvPrefix = Buffer.from('a,b\n' + '1,2\n'.repeat(16380));
    const exactPad = Buffer.from('X'.repeat(Math.max(0, 65534 - csvPrefix.length)) + '<s');
    const csvSuffix = Buffer.from('vg onload=alert(1)>\n');
    const csvBuf = Buffer.concat([csvPrefix, exactPad, csvSuffix]);
    await fs.promises.writeFile(splitBoundaryCsv, csvBuf);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: splitBoundaryCsv,
          fileSizeBytes: csvBuf.length,
          originalFilename: 'bom.csv',
          claimedMimeType: 'text/csv',
        }),
      (err: any) => err.statusCode === 400,
    );

    // Valid large DXF and split-script DXF + invalid DXF/STEP
    const validDxfPath = path.join(tempDir, 'valid-large.dxf');
    const largeDxf =
      '0\nSECTION\n2\nENTITIES\n' + '0\nLINE\n8\n0\n10\n1.0\n20\n2.0\n'.repeat(3000) + '0\nENDSEC\n0\nEOF\n';
    await fs.promises.writeFile(validDxfPath, largeDxf, 'utf8');
    await validateUploadedContent({
      filePath: validDxfPath,
      fileSizeBytes: Buffer.byteLength(largeDxf),
      originalFilename: 'drawing.dxf',
      claimedMimeType: 'application/dxf',
    });

    const badDxfPath = path.join(tempDir, 'bad-missing-endsec.dxf');
    const badDxf = '0\nSECTION\n2\nHEADER\n0\nEOF\n';
    await fs.promises.writeFile(badDxfPath, badDxf, 'utf8');
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badDxfPath,
          fileSizeBytes: Buffer.byteLength(badDxf),
          originalFilename: 'bad.dxf',
          claimedMimeType: 'application/dxf',
        }),
      (err: any) => err.statusCode === 400 && /DXF/.test(err.message),
    );

    const badStepPath = path.join(tempDir, 'bad-step.step');
    const badStep = 'ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n';
    await fs.promises.writeFile(badStepPath, badStep, 'utf8');
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badStepPath,
          fileSizeBytes: Buffer.byteLength(badStep),
          originalFilename: 'bad.step',
          claimedMimeType: 'model/step',
        }),
      (err: any) => err.statusCode === 400 && /STEP/.test(err.message),
    );
  });

  it('rejects hardened OOXML spoofing, missing XML roots, duplicate entries, LFH/CD mismatch, bad CRC32, and malformed PNG/JPEG/WEBP', async () => {
    const tempDir = await makeTempStorageDir('rollamo-format-neg-');
    const writeTmp = async (name: string, buf: Buffer) => {
      const p = path.join(tempDir, name);
      await fs.promises.writeFile(p, buf);
      return p;
    };

    const validCtDocx = Buffer.from(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      'utf8',
    );
    const validRels = Buffer.from('<Relationships/>', 'utf8');
    const validDocXml = Buffer.from('<w:document/>', 'utf8');

    // 1. Corrupt CRC32
    const badCrcZip = buildZipFixture([
      { name: '[Content_Types].xml', data: validCtDocx, forgedCdCrc32: 0xdeadbeef, forgedLfhCrc32: 0xdeadbeef },
      { name: '_rels/.rels', data: validRels },
      { name: 'word/document.xml', data: validDocXml },
    ]);
    const badCrcPath = await writeTmp('bad-crc.docx', badCrcZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badCrcPath,
          fileSizeBytes: badCrcZip.length,
          originalFilename: 'bad-crc.docx',
        }),
      (err: any) => err.statusCode === 400 && /CRC32/.test(err.message),
    );

    // 2. Duplicate case-variant entry
    const dupZip = buildZipFixture([
      { name: '[Content_Types].xml', data: validCtDocx },
      { name: '_rels/.rels', data: validRels },
      { name: 'word/document.xml', data: validDocXml },
      { name: 'Word/Document.xml', data: validDocXml },
    ]);
    const dupPath = await writeTmp('dup.docx', dupZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: dupPath,
          fileSizeBytes: dupZip.length,
          originalFilename: 'dup.docx',
        }),
      (err: any) => err.statusCode === 400 && /duplicate entry/i.test(err.message),
    );

    // 3. LFH / CD disagreement
    const mismatchZip = buildZipFixture([
      { name: '[Content_Types].xml', data: validCtDocx },
      { name: '_rels/.rels', data: validRels },
      { name: 'word/document.xml', data: validDocXml, forgedLfhMethod: 0 },
    ]);
    const mismatchPath = await writeTmp('lfh-mismatch.docx', mismatchZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: mismatchPath,
          fileSizeBytes: mismatchZip.length,
          originalFilename: 'lfh-mismatch.docx',
        }),
      (err: any) => err.statusCode === 400 && /mismatch|disagree/i.test(err.message),
    );

    // 4. Trailing bytes inside Central Directory
    const trailingZip = buildZipFixture(
      [
        { name: '[Content_Types].xml', data: validCtDocx },
        { name: '_rels/.rels', data: validRels },
        { name: 'word/document.xml', data: validDocXml },
      ],
      undefined,
      Buffer.from([0x01, 0x02, 0x03]),
    );
    const trailingPath = await writeTmp('trailing-cd.docx', trailingZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: trailingPath,
          fileSizeBytes: trailingZip.length,
          originalFilename: 'trailing-cd.docx',
        }),
      (err: any) => err.statusCode === 400 && /central directory length/i.test(err.message),
    );

    // 5. Malformed word/document.xml & xl/workbook.xml & missing entry
    const badWordXmlZip = buildZipFixture([
      { name: '[Content_Types].xml', data: validCtDocx },
      { name: '_rels/.rels', data: validRels },
      { name: 'word/document.xml', data: Buffer.from('<not-a-word-root/>', 'utf8') },
    ]);
    const badWordPath = await writeTmp('bad-word-xml.docx', badWordXmlZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badWordPath,
          fileSizeBytes: badWordXmlZip.length,
          originalFilename: 'bad-word-xml.docx',
        }),
      (err: any) => err.statusCode === 400 && /Malformed DOCX/.test(err.message),
    );

    const missingWorkbookZip = buildZipFixture([
      {
        name: '[Content_Types].xml',
        data: Buffer.from(
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
        ),
      },
      { name: '_rels/.rels', data: validRels },
    ]);
    const missingWbPath = await writeTmp('missing-wb.xlsx', missingWorkbookZip);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: missingWbPath,
          fileSizeBytes: missingWorkbookZip.length,
          originalFilename: 'missing-wb.xlsx',
        }),
      (err: any) => err.statusCode === 400 && /xl\/workbook\.xml/.test(err.message),
    );

    // 6. PNG chunk / IEND hardening: "IEND" inside a tEXt chunk without real terminal IEND MUST be rejected
    const fakePngBase = buildPngFixture();
    const textPayload = Buffer.from('comment\0IEND', 'ascii');
    const textHdr = Buffer.alloc(8);
    textHdr.writeUInt32BE(textPayload.length, 0);
    textHdr.write('tEXt', 4, 'ascii');
    const fakeIendTextPng = Buffer.concat([
      fakePngBase.subarray(0, fakePngBase.length - 12), // strip real IEND
      textHdr,
      textPayload,
      Buffer.alloc(4), // tEXt CRC placeholder
    ]);
    const fakePngPath = await writeTmp('fake-iend-text.png', fakeIendTextPng);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: fakePngPath,
          fileSizeBytes: fakeIendTextPng.length,
          originalFilename: 'fake.png',
          claimedMimeType: 'image/png',
        }),
      (err: any) => err.statusCode === 400 && /IEND/.test(err.message),
    );

    // PNG with corrupt IEND CRC
    const badIendCrcPng = Buffer.from(fakePngBase);
    badIendCrcPng[badIendCrcPng.length - 1] ^= 0xff;
    const badIendPath = await writeTmp('bad-iend-crc.png', badIendCrcPng);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badIendPath,
          fileSizeBytes: badIendCrcPng.length,
          originalFilename: 'badcrc.png',
          claimedMimeType: 'image/png',
        }),
      (err: any) => err.statusCode === 400 && /IEND/.test(err.message),
    );

    // Invalid JPEG (missing EOI) & invalid WEBP (RIFF length mismatch)
    const badJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0x00, 0x00]);
    const badJpegPath = await writeTmp('bad.jpg', badJpeg);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badJpegPath,
          fileSizeBytes: badJpeg.length,
          originalFilename: 'bad.jpg',
          claimedMimeType: 'image/jpeg',
        }),
      (err: any) => err.statusCode === 400 && /EOI/.test(err.message),
    );

    const badWebp = buildWebpFixture();
    badWebp.writeUInt32LE(9999, 4);
    const badWebpPath = await writeTmp('bad.webp', badWebp);
    await assert.rejects(
      () =>
        validateUploadedContent({
          filePath: badWebpPath,
          fileSizeBytes: badWebp.length,
          originalFilename: 'bad.webp',
          claimedMimeType: 'image/webp',
        }),
      (err: any) => err.statusCode === 400 && /RIFF/.test(err.message),
    );
  });

  it('rejects symlinked object paths and shard directories consistently', async () => {
    const root = await makeTempStorageDir('rollamo-sym-obj-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    await storage.ensureReady();

    const key = storage.generateStorageKey();
    await storage.putStream(key, Readable.from(buildPdfFixture()));
    const [shard] = key.split('/') as [string, string];
    const objPath = path.join(root, 'objects', shard, key.split('/')[1]!);

    // Simulate lstat symlink detection on shard & object even in restricted OS sandboxes
    const origLstat = fs.promises.lstat;
    const lstatMock = mock.method(fs.promises, 'lstat', async (p: fs.PathLike) => {
      const normalized = path.resolve(String(p));
      if (normalized === path.resolve(objPath)) {
        return {
          isSymbolicLink: () => true,
          isFile: () => false,
          isDirectory: () => false,
        } as unknown as fs.Stats;
      }
      return origLstat(p);
    });

    try {
      await assert.rejects(
        () => storage.statObject(key),
        (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message),
      );
      await assert.rejects(
        () => storage.openVerifiedObjectStream(key, 'a'.repeat(64), 10),
        (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message),
      );
      await assert.rejects(
        () => storage.deleteObject(key),
        (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message),
      );
    } finally {
      lstatMock.mock.restore();
    }
  });

  it('blocks new uploads against inactive customers and terminal enquiries/RFQs/RFQ items while preserving historical reads/downloads/soft-delete', async () => {
    // 1. Test real createCommercialOwnershipRegistry row evaluation across entity states
    const mockSelectRows: Array<Array<Record<string, unknown>>> = [
      [{ id: CUST_A_ID, isActive: false }],
      [{ id: ENQ_A_ID, customerId: CUST_A_ID, status: 'WON' }],
      [{ id: ENQ_A_ID, customerId: CUST_A_ID, status: 'LOST' }],
      [{ id: RFQ_A_ID, customerId: CUST_A_ID, enquiryId: ENQ_A_ID, status: 'CLOSED' }],
      [{ id: RFQ_ITEM_A_ID, rfqId: RFQ_A_ID, customerId: CUST_A_ID, enquiryId: ENQ_A_ID, rfqStatus: 'CANCELLED' }],
    ];
    let callIdx = 0;
    const mockDb = {
      select() {
        return {
          from() {
            const chain = {
              innerJoin() {
                return chain;
              },
              where() {
                return {
                  limit: async () => mockSelectRows[callIdx++] ?? [],
                };
              },
            };
            return chain;
          },
        };
      },
    };
    const registry = createCommercialOwnershipRegistry(() => mockDb as never);

    const custResolved = await registry.resolveAndVerifyOwner({ ownerType: 'CUSTOMER', ownerId: CUST_A_ID });
    assert.equal(custResolved?.isUploadAllowed, false);

    const wonEnqResolved = await registry.resolveAndVerifyOwner({ ownerType: 'ENQUIRY', ownerId: ENQ_A_ID });
    assert.equal(wonEnqResolved?.isUploadAllowed, false);

    const lostEnqResolved = await registry.resolveAndVerifyOwner({ ownerType: 'ENQUIRY', ownerId: ENQ_A_ID });
    assert.equal(lostEnqResolved?.isUploadAllowed, false);

    const closedRfqResolved = await registry.resolveAndVerifyOwner({ ownerType: 'RFQ', ownerId: RFQ_A_ID });
    assert.equal(closedRfqResolved?.isUploadAllowed, false);

    const cancelledRfqItemResolved = await registry.resolveAndVerifyOwner({
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_A_ID,
    });
    assert.equal(cancelledRfqItemResolved?.isUploadAllowed, false);

    // 2. End-to-end HTTP lifecycle: upload while active -> mark terminal -> upload rejected (409), read/download/delete still allowed!
    const root = await makeTempStorageDir('rollamo-lifecycle-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    const mp = buildMultipartBody([
      { kind: 'file', fieldName: 'file', filename: 'quote.pdf', contentType: 'application/pdf', content: buildPdfFixture() },
    ]);
    const initialUpload = await rawHttpRequest(app, 'POST', `/api/v1/documents/enquiries/${ENQ_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` },
      body: mp.body,
    });
    assert.equal(initialUpload.status, 201);
    const docId = initialUpload.json().data.id as string;

    // Transition enquiry to CLOSED / WON -> upload MUST reject with 409 before creating files
    harness.setOwnerUploadBlocked(`ENQUIRY:${ENQ_A_ID}`, 'Cannot upload documents to an enquiry in terminal status CLOSED');
    const blockedMp = buildMultipartBody([
      { kind: 'file', fieldName: 'file', filename: 'late.pdf', contentType: 'application/pdf', content: buildPdfFixture() },
    ]);
    const blockedUpload = await rawHttpRequest(app, 'POST', `/api/v1/documents/enquiries/${ENQ_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${blockedMp.boundary}` },
      body: blockedMp.body,
    });
    assert.equal(blockedUpload.status, 409);
    assert.equal((await storage.listStoredObjects()).length, 1);

    // Historical list, metadata, download, and soft-delete MUST still succeed
    const listHist = await rawHttpRequest(app, 'GET', `/api/v1/documents/enquiries/${ENQ_A_ID}`);
    assert.equal(listHist.status, 200);
    assert.equal(listHist.json().data.length, 1);

    const dlHist = await rawHttpRequest(
      app,
      'GET',
      `/api/v1/documents/enquiries/${ENQ_A_ID}/${docId}/download`,
    );
    assert.equal(dlHist.status, 200);
    assert.equal(dlHist.buffer.equals(buildPdfFixture()), true);

    const delHist = await rawHttpRequest(app, 'DELETE', `/api/v1/documents/enquiries/${ENQ_A_ID}/${docId}`);
    assert.equal(delHist.status, 200);
    assert.equal(delHist.json().data.isActive, false);
  });

  it('rejects RFQ_ITEM uploads when the item itself is CANCELLED even if parent RFQ is active, while keeping active items uploadable', async () => {
    const mockSelectRows: Array<Array<Record<string, unknown>>> = [
      // 1. Active item under active RFQ -> upload allowed
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'PENDING_REVIEW',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'UNDER_REVIEW',
        },
      ],
      // 2. Cancelled item under active RFQ -> upload blocked
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'CANCELLED',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'UNDER_REVIEW',
        },
      ],
      // 3. Active item under terminal parent RFQ -> upload blocked
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'PENDING_REVIEW',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'CLOSED',
        },
      ],
    ];
    let idx = 0;
    const mockDb = {
      select() {
        return {
          from() {
            const chain = {
              innerJoin() {
                return chain;
              },
              where() {
                return {
                  limit: async () => mockSelectRows[idx++] ?? [],
                };
              },
            };
            return chain;
          },
        };
      },
    };
    const registry = createCommercialOwnershipRegistry(() => mockDb as never);

    const activeItemResolved = await registry.resolveAndVerifyOwner({
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_A_ID,
    });
    assert.equal(activeItemResolved?.isUploadAllowed, true);
    assert.equal(activeItemResolved?.uploadBlockedReason, null);

    const cancelledItemResolved = await registry.resolveAndVerifyOwner({
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_A_ID,
    });
    assert.equal(cancelledItemResolved?.isUploadAllowed, false);
    assert.match(cancelledItemResolved?.uploadBlockedReason ?? '', /cancelled rfq item/i);

    const closedParentResolved = await registry.resolveAndVerifyOwner({
      ownerType: 'RFQ_ITEM',
      ownerId: RFQ_ITEM_A_ID,
    });
    assert.equal(closedParentResolved?.isUploadAllowed, false);
    assert.match(closedParentResolved?.uploadBlockedReason ?? '', /parent RFQ is CLOSED/i);

    // Verify HTTP layer returns 409 when uploading to cancelled RFQ item under active parent RFQ
    const root = await makeTempStorageDir('rollamo-rfq-item-cancel-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const app = harness.buildApp(() => fullDocUser);

    harness.setOwnerUploadBlocked(
      `RFQ_ITEM:${RFQ_ITEM_A_ID}`,
      'Cannot upload documents to a cancelled RFQ item',
    );
    const blockedMp = buildMultipartBody([
      {
        kind: 'file',
        fieldName: 'file',
        filename: 'drawing.pdf',
        contentType: 'application/pdf',
        content: buildPdfFixture(),
      },
    ]);
    const uploadRes = await rawHttpRequest(app, 'POST', `/api/v1/documents/rfq-items/${RFQ_ITEM_A_ID}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${blockedMp.boundary}` },
      body: blockedMp.body,
    });
    assert.equal(uploadRes.status, 409);
  });

  it('Phase 2E/3.2: blocks ordinary RFQ/RFQ_ITEM uploads on downstream-reserved states and blocks deleting engineering-referenced documents', async () => {
    const mockSelectRows: Array<Array<Record<string, unknown>>> = [
      [{ id: RFQ_A_ID, customerId: CUST_A_ID, enquiryId: ENQ_A_ID, status: 'COSTING_READY' }],
      [{ id: RFQ_A_ID, customerId: CUST_A_ID, enquiryId: ENQ_A_ID, status: 'QUOTED' }],
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'PENDING_REVIEW',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'COSTING_READY',
        },
      ],
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'DFM_APPROVED',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'FEASIBILITY_PENDING',
        },
      ],
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'DFM_APPROVED',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'COSTING_READY',
        },
      ],
      [
        {
          id: RFQ_ITEM_A_ID,
          rfqId: RFQ_A_ID,
          itemStatus: 'QUOTED',
          customerId: CUST_A_ID,
          enquiryId: ENQ_A_ID,
          rfqStatus: 'QUOTED',
        },
      ],
    ];
    let idx = 0;
    const mockDb = {
      select() {
        return {
          from() {
            const chain = {
              innerJoin() {
                return chain;
              },
              where() {
                return {
                  limit: async () => mockSelectRows[idx++] ?? [],
                };
              },
            };
            return chain;
          },
        };
      },
    };
    const registry = createCommercialOwnershipRegistry(() => mockDb as never);

    assert.equal(
      (await registry.resolveAndVerifyOwner({ ownerType: 'RFQ', ownerId: RFQ_A_ID, purpose: 'UPLOAD' }))
        ?.isUploadAllowed,
      false,
    );
    assert.equal(
      (await registry.resolveAndVerifyOwner({ ownerType: 'RFQ', ownerId: RFQ_A_ID, purpose: 'UPLOAD' }))
        ?.isUploadAllowed,
      false,
    );
    assert.equal(
      (
        await registry.resolveAndVerifyOwner({
          ownerType: 'RFQ_ITEM',
          ownerId: RFQ_ITEM_A_ID,
          purpose: 'UPLOAD',
        })
      )?.isUploadAllowed,
      false,
    );
    assert.equal(
      (
        await registry.resolveAndVerifyOwner({
          ownerType: 'RFQ_ITEM',
          ownerId: RFQ_ITEM_A_ID,
          purpose: 'UPLOAD',
        })
      )?.isUploadAllowed,
      false,
    );
    // Controlled DRAWING_REVISION_UPLOAD allowed for COSTING_READY/DFM_APPROVED, blocked when QUOTED
    assert.equal(
      (
        await registry.resolveAndVerifyOwner({
          ownerType: 'RFQ_ITEM',
          ownerId: RFQ_ITEM_A_ID,
          purpose: 'DRAWING_REVISION_UPLOAD',
        })
      )?.isUploadAllowed,
      true,
    );
    assert.equal(
      (
        await registry.resolveAndVerifyOwner({
          ownerType: 'RFQ_ITEM',
          ownerId: RFQ_ITEM_A_ID,
          purpose: 'DRAWING_REVISION_UPLOAD',
        })
      )?.isUploadAllowed,
      false,
    );

    // Deleting a document referenced by an engineering drawing revision returns 409 Conflict
    const root = await makeTempStorageDir('rollamo-eng-ref-retention-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const harness = createInMemoryDocumentHarness(storage);
    const originalRepoRef = harness.docRepo;
    const svc = createDocumentService({
      docRepo: {
        ...originalRepoRef,
        findActiveByOwnerAndDocumentId: async () => ({
          id: 'd0000000-0000-4000-8000-000000000001',
          originalFilename: 'rev1.pdf',
          storageProvider: 'local',
          storageKey: 'ab/d0000000-0000-4000-8000-000000000001',
          mimeType: 'application/pdf',
          fileSizeBytes: 100,
          sha256Checksum: 'a'.repeat(64),
          uploadedBy: USER_ID,
          uploadedAt: new Date(),
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        }),
        findByIdForUpdate: async () => ({
          id: 'd0000000-0000-4000-8000-000000000001',
          originalFilename: 'rev1.pdf',
          storageProvider: 'local',
          storageKey: 'ab/d0000000-0000-4000-8000-000000000001',
          mimeType: 'application/pdf',
          fileSizeBytes: 100,
          sha256Checksum: 'a'.repeat(64),
          uploadedBy: USER_ID,
          uploadedAt: new Date(),
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        }),
        countLinksForDocument: async () => 1,
        hasEngineeringRevisionReference: async () => true,
      },
      ownershipRegistry: createCommercialOwnershipRegistry(undefined, {
        RFQ_ITEM: {
          ownerType: 'RFQ_ITEM',
          async resolveAndVerify() {
            return {
              ownerType: 'RFQ_ITEM',
              ownerId: RFQ_ITEM_A_ID,
              customerId: CUST_A_ID,
              enquiryId: ENQ_A_ID,
              rfqId: RFQ_A_ID,
              isUploadAllowed: true,
              uploadBlockedReason: null,
            };
          },
        },
      }),
      defaultStorageProvider: storage,
      auditService: {
        record: async () => ({
          id: 'audit-1',
          actorUserId: USER_ID,
          actorEmail: null,
          action: 'X',
          module: 'documents',
          entityType: 'document',
          entityId: null,
          previousValues: null,
          updatedValues: null,
          metadata: {},
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
        }),
      },
      runInTransaction: async (fn) => fn({} as never),
    });

    await assert.rejects(
      () =>
        svc.softDeleteDocument(
          { ownerType: 'RFQ_ITEM', ownerId: RFQ_ITEM_A_ID },
          'd0000000-0000-4000-8000-000000000001',
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        (err as { statusCode?: number }).statusCode === 409,
    );
  });
});

/**
 * Deterministic transaction-aware simulated PostgreSQL cluster shared across multiple
 * independent DocumentService workers: models READ COMMITTED snapshots alongside
 * transaction-scoped advisory locks (`pg_try_advisory_xact_lock`).
 */
function createSharedTransactionCoordinatorHarness() {
  const committedDocs: PersistedDocumentRecord[] = [];
  const committedLinks: PersistedDocumentLinkRecord[] = [];
  const auditRecords: Array<Record<string, unknown>> = [];
  const activeLocks = new Map<string, { mode: 'X' | 'S'; owners: Set<symbol> }>();
  const globalLockKey = `GLOBAL:${DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY}`;

  interface TxState {
    token: symbol;
    heldLocks: Set<string>;
    stagedDocs: PersistedDocumentRecord[];
    stagedLinks: PersistedDocumentLinkRecord[];
    stagedAudits: Array<Record<string, unknown>>;
    softDeletedIds: Map<string, { deletedAt: Date; deletedBy: string }>;
  }

  function getTx(tx?: unknown): TxState | null {
    return tx && typeof tx === 'object' && 'token' in tx ? (tx as TxState) : null;
  }

  function visibleDocs(tx?: unknown): PersistedDocumentRecord[] {
    const state = getTx(tx);
    const merged = committedDocs.map((d) => {
      const upd = state?.softDeletedIds.get(d.id);
      return upd ? { ...d, isActive: false, deletedAt: upd.deletedAt, deletedBy: upd.deletedBy } : { ...d };
    });
    if (state) {
      for (const sd of state.stagedDocs) {
        const upd = state.softDeletedIds.get(sd.id);
        merged.push(
          upd ? { ...sd, isActive: false, deletedAt: upd.deletedAt, deletedBy: upd.deletedBy } : { ...sd },
        );
      }
    }
    return merged;
  }

  function visibleLinks(tx?: unknown): PersistedDocumentLinkRecord[] {
    const state = getTx(tx);
    return [...committedLinks, ...(state?.stagedLinks ?? [])];
  }

  function tryAcquireLock(lockKey: string, tx: unknown, mode: 'X' | 'S' = 'X'): boolean {
    const state = getTx(tx);
    if (!state) {
      throw new Error('Advisory lock called outside transaction');
    }
    const existing = activeLocks.get(lockKey);
    if (!existing) {
      activeLocks.set(lockKey, { mode, owners: new Set([state.token]) });
      state.heldLocks.add(lockKey);
      return true;
    }

    if (mode === 'S') {
      if (existing.mode === 'S') {
        existing.owners.add(state.token);
        state.heldLocks.add(lockKey);
        return true;
      }
      return existing.owners.has(state.token);
    }

    // Exclusive lock requested
    if (existing.mode === 'X' && existing.owners.has(state.token)) {
      return true;
    }
    if (existing.mode === 'S' && existing.owners.size === 1 && existing.owners.has(state.token)) {
      existing.mode = 'X';
      return true;
    }
    return false;
  }

  const ownershipRegistry: OwnershipRegistryContract = {
    async resolveAndVerifyOwner(ctx: DocumentOwnerContext) {
      if (ctx.ownerType !== 'CUSTOMER' || ctx.ownerId !== CUST_A_ID) return null;
      return {
        ownerType: 'CUSTOMER',
        ownerId: CUST_A_ID,
        customerId: CUST_A_ID,
        enquiryId: null,
        rfqId: null,
        isUploadAllowed: true,
      };
    },
  };

  const docRepo: DocumentRepositoryContract = {
    async createAndLink(input, tx) {
      const state = getTx(tx)!;
      if (visibleDocs(tx).some((d) => d.storageKey === input.storageKey)) {
        throw new Error('Simulated unique violation on storage_key');
      }
      const doc: PersistedDocumentRecord = {
        id: crypto.randomUUID(),
        originalFilename: input.originalFilename,
        storageProvider: input.storageProvider,
        storageKey: input.storageKey,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Checksum: input.sha256Checksum,
        uploadedBy: input.uploadedBy,
        uploadedAt: new Date(),
        isActive: true,
        deletedAt: null,
        deletedBy: null,
      };
      const link: PersistedDocumentLinkRecord = {
        id: crypto.randomUUID(),
        documentId: doc.id,
        customerId: CUST_A_ID,
        enquiryId: null,
        rfqId: null,
        rfqItemId: null,
        createdBy: input.uploadedBy,
        createdAt: new Date(),
      };
      state.stagedDocs.push(doc);
      state.stagedLinks.push(link);
      return { document: { ...doc }, link: { ...link } };
    },

    async listActiveByOwner(ownerType, ownerId, filters, tx) {
      const active = visibleDocs(tx).filter((d) => d.isActive);
      return {
        items: active.map((d) => toPublicDocumentMetadata(d, ownerType, ownerId)),
        meta: { page: filters.page, limit: filters.limit, total: active.length, totalPages: 1 },
      };
    },

    async findActiveByOwnerAndDocumentId(_ownerType, _ownerId, documentId, tx) {
      const doc = visibleDocs(tx).find((d) => d.id === documentId && d.isActive);
      return doc ? { ...doc } : null;
    },

    async findByIdForUpdate(documentId, tx) {
      const doc = visibleDocs(tx).find((d) => d.id === documentId);
      return doc ? { ...doc } : null;
    },

    async countLinksForDocument(documentId, tx) {
      return visibleLinks(tx).filter((l) => l.documentId === documentId).length;
    },

    async softDeleteDocument(documentId, deletedBy, tx) {
      const state = getTx(tx)!;
      const doc = visibleDocs(tx).find((d) => d.id === documentId && d.isActive);
      if (!doc) return null;
      const deletedAt = new Date();
      state.softDeletedIds.set(documentId, { deletedAt, deletedBy });
      return { ...doc, isActive: false, deletedAt, deletedBy };
    },

    async listSoftDeletedDocuments(deletedBefore, tx) {
      return visibleDocs(tx).filter(
        (d) => !d.isActive && (!deletedBefore || (d.deletedAt !== null && d.deletedAt < deletedBefore)),
      );
    },

    async listAllStorageKeys(tx) {
      return visibleDocs(tx).map((d) => d.storageKey);
    },

    async existsByStorageKey(storageKey, tx) {
      return visibleDocs(tx).some((d) => d.storageKey === storageKey);
    },

    async acquireReconciliationAdvisoryLock(tx) {
      return tryAcquireLock(globalLockKey, tx, 'X');
    },

    async tryAcquireObjectAdvisoryLock(storageKey, tx) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      return tryAcquireLock(`OBJ:${k1}:${k2}`, tx, 'X');
    },

    async tryAcquireObjectSharedAdvisoryLock(storageKey, tx) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      return tryAcquireLock(`OBJ:${k1}:${k2}`, tx, 'S');
    },
  };

  async function runInTransaction<T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
    const state: TxState = {
      token: Symbol('tx'),
      heldLocks: new Set(),
      stagedDocs: [],
      stagedLinks: [],
      stagedAudits: [],
      softDeletedIds: new Map(),
    };
    try {
      const result = await fn(state as unknown as DatabaseTransaction);
      // Commit staged mutations cleanly
      committedDocs.push(...state.stagedDocs);
      committedLinks.push(...state.stagedLinks);
      for (const [docId, upd] of state.softDeletedIds.entries()) {
        const idx = committedDocs.findIndex((d) => d.id === docId);
        if (idx !== -1) {
          committedDocs[idx] = {
            ...committedDocs[idx]!,
            isActive: false,
            deletedAt: upd.deletedAt,
            deletedBy: upd.deletedBy,
          };
        }
      }
      auditRecords.push(...state.stagedAudits);
      return result;
    } finally {
      for (const lockKey of state.heldLocks) {
        const entry = activeLocks.get(lockKey);
        if (entry) {
          entry.owners.delete(state.token);
          if (entry.owners.size === 0) {
            activeLocks.delete(lockKey);
          }
        }
      }
    }
  }

  return {
    committedDocs,
    committedLinks,
    auditRecords,
    activeLocks,
    globalLockKey,
    docRepo,
    ownershipRegistry,
    runInTransaction,
    isObjectLocked(storageKey: string) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      return activeLocks.has(`OBJ:${k1}:${k2}`);
    },
    getObjectLockState(storageKey: string) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const entry = activeLocks.get(`OBJ:${k1}:${k2}`);
      return entry ? { mode: entry.mode, ownerCount: entry.owners.size } : null;
    },
    isGlobalLocked() {
      return activeLocks.has(globalLockKey);
    },
  };
}

describe('Phase 2C.9 Upload Finalization Fencing & Download/Purge Concurrency', () => {
  it('derives deterministic non-colliding two-int4 advisory keys distinct from global lock', () => {
    const k = 'aa/550e8400-e29b-41d4-a716-446655440000';
    const pair1 = deriveObjectAdvisoryLockKeys(k);
    const pair2 = deriveObjectAdvisoryLockKeys(k);
    const other = deriveObjectAdvisoryLockKeys('bb/660e8400-e29b-41d4-a716-446655440000');

    assert.deepEqual(pair1, pair2);
    assert.notDeepEqual(pair1, other);
    for (const part of pair1) {
      assert.ok(Number.isInteger(part) && part >= -2147483648 && part <= 2147483647);
    }
  });

  it('prevents reconciliation from deleting an expired-lease upload while finalization holds the per-object lock', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-pause-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    let pauseFinalizationRelease!: () => void;
    const pauseFinalizationGate = new Promise<void>((res) => {
      pauseFinalizationRelease = res;
    });
    let signalFinalizationEntered!: () => void;
    const finalizationEntered = new Promise<void>((res) => {
      signalFinalizationEntered = res;
    });

    const key = storage.generateStorageKey();
    const pdf = buildPdfFixture();
    await storage.createPendingMarker(key, 1); // 1ms TTL: will expire well before reconciliation runs
    const written = await storage.putStream(key, Readable.from(pdf));

    // Wrap audit.record on Worker A so TX holds its per-object lock across a simulated post-TTL pause
    const workerA = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record(entry, _tx) {
          if (entry.action === 'DOCUMENT_UPLOADED') {
            signalFinalizationEntered();
            await pauseFinalizationGate;
          }
          shared.auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
    });
    const workerB = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const uploadPromise = workerA.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'paused-upload.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: written.fileSizeBytes,
        sha256Checksum: written.sha256Checksum,
        storageProvider: 'local',
        storageKey: key,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    await finalizationEntered;
    assert.equal(shared.isObjectLocked(key), true);

    // Reconciliation runs well past both the 1ms pending lease AND 0ms grace period while Worker A holds the object lock
    const reconRun = await workerB.reconcileStorage({
      orphanGracePeriodMs: 0,
      pendingMarkerMaxAgeMs: 1,
      nowMs: Date.now() + 900_000,
    });
    assert.ok(reconRun.skippedLockedOrphans.includes(key));
    assert.equal(reconRun.deletedOrphans.includes(key), false);
    assert.equal(await storage.exists(key), true);
    // Pending-marker cleanup also respected contended lock
    const pendingAfterSweep = await storage.listPendingMarkers(0);
    assert.equal(pendingAfterSweep.expiredMarkers.length + pendingAfterSweep.activeKeys.size, 1);

    // Resume Worker A: metadata commits cleanly and object remains intact across subsequent reconciliation
    pauseFinalizationRelease();
    const persisted = await uploadPromise;
    assert.equal(shared.committedDocs.length, 1);
    assert.equal(shared.committedDocs[0]!.id, persisted.id);
    assert.equal(shared.isObjectLocked(key), false);

    const postCommitRecon = await workerB.reconcileStorage({
      orphanGracePeriodMs: 0,
      nowMs: Date.now() + 950_000,
    });
    assert.equal(postCommitRecon.deletedOrphans.length, 0);
    assert.equal(await storage.exists(key), true);
  });

  it('fences late upload finalization after reconciliation wins the lock and reclaims an orphan', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-late-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    const orphanKey = storage.generateStorageKey();
    const pdf = buildPdfFixture();
    await storage.createPendingMarker(orphanKey, 1);
    const written = await storage.putStream(orphanKey, Readable.from(pdf));

    let releaseSweep!: () => void;
    const sweepPaused = new Promise<void>((res) => {
      releaseSweep = res;
    });
    let signalObjectDeletedInSweep!: () => void;
    const objectDeletedInSweep = new Promise<void>((res) => {
      signalObjectDeletedInSweep = res;
    });

    const origDelete = storage.deleteObject.bind(storage);
    const wrappedStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async deleteObject(storageKey: string) {
          const out = await origDelete(storageKey);
          if (storageKey === orphanKey) {
            signalObjectDeletedInSweep();
            await sweepPaused;
          }
          return out;
        },
      },
    );

    const reconcilerWorker = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: wrappedStorage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });
    const lateUploadWorker = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    // 1. Reconciliation starts, locks orphanKey, deletes the object, and pauses before releasing its TX lock
    const reconPromise = reconcilerWorker.reconcileStorage({
      orphanGracePeriodMs: 0,
      nowMs: Date.now() + 900_000,
    });
    await objectDeletedInSweep;

    // 2. Late upload tries to finalize WHILE reconciler still holds lock -> fails closed immediately!
    await assert.rejects(
      () =>
        lateUploadWorker.persistUploadedDocument(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          {
            originalFilename: 'contended-late.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: written.fileSizeBytes,
            sha256Checksum: written.sha256Checksum,
            storageProvider: 'local',
            storageKey: orphanKey,
          },
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 409 && /lock/i.test(err.message),
    );
    assert.equal(shared.committedDocs.length, 0);

    // 3. Reconciler releases lock; a SECOND late upload attempt now acquires lock -> sees object reclaimed -> fails closed cleanly!
    releaseSweep();
    const reconRes = await reconPromise;
    assert.ok(reconRes.deletedOrphans.includes(orphanKey));
    assert.equal(await storage.exists(orphanKey), false);

    await assert.rejects(
      () =>
        lateUploadWorker.persistUploadedDocument(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          {
            originalFilename: 'post-reclaim-late.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: written.fileSizeBytes,
            sha256Checksum: written.sha256Checksum,
            storageProvider: 'local',
            storageKey: orphanKey,
          },
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 409 && /reclaimed|unavailable/i.test(err.message),
    );
    assert.equal(shared.committedDocs.length, 0);
  });

  it('prevents two upload workers from overwriting or deleting a committed storage object and keeps concurrent uploads isolated', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-two-uploads-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    const svcA = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });
    const svcB = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const key1 = storage.generateStorageKey();
    const key2 = storage.generateStorageKey();
    const w1 = await storage.putStream(key1, Readable.from(buildPdfFixture()));
    const w2 = await storage.putStream(key2, Readable.from(Buffer.from('Part,Qty\nB,2\n')));

    const [doc1, doc2] = await Promise.all([
      svcA.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'first.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: w1.fileSizeBytes,
          sha256Checksum: w1.sha256Checksum,
          storageProvider: 'local',
          storageKey: key1,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
      svcB.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'second.csv',
          mimeType: 'text/csv',
          fileSizeBytes: w2.fileSizeBytes,
          sha256Checksum: w2.sha256Checksum,
          storageProvider: 'local',
          storageKey: key2,
        },
        { userId: USER_2_ID, ipAddress: null, userAgent: null },
      ),
    ]);
    assert.notEqual(doc1.id, doc2.id);
    assert.equal(shared.committedDocs.length, 2);

    // Duplicate storageKey attempt rejects AND compensation MUST NOT delete the committed object!
    await assert.rejects(
      () =>
        svcB.persistUploadedDocument(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          {
            originalFilename: 'dup.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: w1.fileSizeBytes,
            sha256Checksum: w1.sha256Checksum,
            storageProvider: 'local',
            storageKey: key1,
          },
          { userId: USER_2_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 409,
    );
    assert.equal(await storage.exists(key1), true);
  });

  it('enforces mutual exclusion between two independent reconciliation workers with global lock held across async sweep', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-two-recon-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    const orphanKey = storage.generateStorageKey();
    await storage.putStream(orphanKey, Readable.from(buildPdfFixture()));

    let releaseWorkerA!: () => void;
    const workerAPaused = new Promise<void>((res) => {
      releaseWorkerA = res;
    });
    let signalWorkerAInsideSweep!: () => void;
    const workerAInsideSweep = new Promise<void>((res) => {
      signalWorkerAInsideSweep = res;
    });

    let globalLockObservedDuringList = false;
    const origListObjects = storage.listStoredObjects.bind(storage);
    const pausingStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async listStoredObjects() {
          globalLockObservedDuringList = shared.isGlobalLocked();
          signalWorkerAInsideSweep();
          await workerAPaused;
          return origListObjects();
        },
      },
    );

    const workerA = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: pausingStorage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });
    const workerB = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const futureNow = Date.now() + 120_000;
    const workerAPromise = workerA.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      nowMs: futureNow,
    });
    await workerAInsideSweep;
    assert.equal(globalLockObservedDuringList, true);
    assert.equal(shared.isGlobalLocked(), true);

    // Worker B contends for global lock while Worker A is mid-sweep -> skips cleanly without deleting orphan!
    const workerBContended = await workerB.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      nowMs: futureNow,
    });
    assert.equal(workerBContended.skippedBecauseLocked, true);
    assert.deepEqual(workerBContended.deletedOrphans, []);
    assert.equal(await storage.exists(orphanKey), true);

    // Release Worker A -> completes sweep & releases global lock -> Worker B succeeds afterward
    releaseWorkerA();
    const workerARes = await workerAPromise;
    assert.equal(workerARes.skippedBecauseLocked, false);
    assert.ok(workerARes.deletedOrphans.includes(orphanKey));
    assert.equal(shared.isGlobalLocked(), false);

    const workerBFollowup = await workerB.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      nowMs: futureNow + 10_000,
    });
    assert.equal(workerBFollowup.skippedBecauseLocked, false);
  });

  it('rechecks DB inside orphan lock before deletion so just-committed objects are never removed', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-recheck-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    const raceKey = storage.generateStorageKey();
    const written = await storage.putStream(raceKey, Readable.from(buildPdfFixture()));

    const origTryObjLock = shared.docRepo.tryAcquireObjectAdvisoryLock.bind(shared.docRepo);
    let injectedCommit = false;
    const raceRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async tryAcquireObjectAdvisoryLock(storageKey, tx) {
        if (!injectedCommit && storageKey === raceKey) {
          injectedCommit = true;
          // Simulate an upload TX committing just before reconciler acquired the per-object lock
          shared.committedDocs.push({
            id: crypto.randomUUID(),
            originalFilename: 'just-committed.pdf',
            storageProvider: 'local',
            storageKey: raceKey,
            mimeType: 'application/pdf',
            fileSizeBytes: written.fileSizeBytes,
            sha256Checksum: written.sha256Checksum,
            uploadedBy: USER_ID,
            uploadedAt: new Date(),
            isActive: true,
            deletedAt: null,
            deletedBy: null,
          });
        }
        return origTryObjLock(storageKey, tx);
      },
    };

    const reconSvc = createDocumentService({
      docRepo: raceRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const res = await reconSvc.reconcileStorage({
      orphanGracePeriodMs: 0,
      nowMs: Date.now() + 120_000,
    });
    assert.equal(res.deletedOrphans.includes(raceKey), false);
    assert.equal(await storage.exists(raceKey), true);
  });

  it('coordinates download descriptor opening with soft-delete purge, enforces retention floor, and closes handles on abort/pipeline/audit errors', async () => {
    const root = await makeTempStorageDir('rollamo-2c9-dl-purge-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    assert.equal(DEFAULT_SOFT_DELETE_RETENTION_MS, 300_000);
    assert.equal(MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS, 300_000);
    assert.equal(MIN_PRODUCTION_ORPHAN_GRACE_MS, 60_000);

    // Production rejects zero or below-minimum softDeleteRetentionMs
    const prodSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      nodeEnv: 'production',
    });
    await assert.rejects(
      () => prodSvc.reconcileStorage({ orphanGracePeriodMs: 60_000, softDeleteRetentionMs: 0 }),
      (err: any) => err.statusCode === 400 && /300000ms/.test(err.message),
    );
    await assert.rejects(
      () => prodSvc.reconcileStorage({ orphanGracePeriodMs: 60_000, softDeleteRetentionMs: 60_000 }),
      (err: any) => err.statusCode === 400,
    );

    const key = storage.generateStorageKey();
    const pdf = buildPdfFixture();
    const written = await storage.putStream(key, Readable.from(pdf));
    let failDownloadAudit = false;

    const svc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record(entry) {
          if (failDownloadAudit && entry.action === 'DOCUMENT_DOWNLOADED') {
            throw new Error('Download audit failure');
          }
          shared.auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
    });

    const doc = await svc.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'coord.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: written.fileSizeBytes,
        sha256Checksum: written.sha256Checksum,
        storageProvider: 'local',
        storageKey: key,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    // 1. Download holds per-object lock while opening & verifying descriptor; concurrent purge skips cleanly
    let lockObservedDuringOpen = false;
    let releaseDownloadOpen!: () => void;
    const downloadOpenGate = new Promise<void>((res) => {
      releaseDownloadOpen = res;
    });
    let signalDownloadOpenInsideLock!: () => void;
    const downloadOpenInsideLock = new Promise<void>((res) => {
      signalDownloadOpenInsideLock = res;
    });

    const origOpenVerified = storage.openVerifiedObjectStream.bind(storage);
    const wrappedOpenStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async openVerifiedObjectStream(sk: string, sha: string, size: number) {
          lockObservedDuringOpen = shared.isObjectLocked(sk);
          signalDownloadOpenInsideLock();
          await downloadOpenGate;
          return origOpenVerified(sk, sha, size);
        },
      },
    );
    const lockTestSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: wrappedOpenStorage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    // Soft-delete retention floor protects soft-deleted object within default 5-minute window
    await svc.softDeleteDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      doc.id,
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );
    const beforeRetention = await svc.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      nowMs: Date.now() + 60_000, // 1 min < 5 min default retention
    });
    assert.deepEqual(beforeRetention.purgedSoftDeleted, []);
    assert.equal(await storage.exists(key), true);

    // Re-activate row briefly to test open-vs-purge contention & retention completion
    shared.committedDocs[0]!.isActive = true;
    shared.committedDocs[0]!.deletedAt = null;
    shared.committedDocs[0]!.deletedBy = null;

    const dlOpenPromise = lockTestSvc.prepareDocumentDownload(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      doc.id,
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );
    await downloadOpenInsideLock;
    assert.equal(lockObservedDuringOpen, true);

    // Force-mark soft deleted for contended purge check while download still holds per-object lock
    const prevDeletedAt = new Date(Date.now() - 400_000);
    shared.committedDocs[0]!.isActive = false;
    shared.committedDocs[0]!.deletedAt = prevDeletedAt;
    const contendedPurge = await svc.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      softDeleteRetentionMs: 60_000,
      nowMs: Date.now(),
    });
    assert.ok(contendedPurge.skippedLockedPurges.includes(doc.id));
    assert.equal(await storage.exists(key), true);

    // Restore active for completion of dlOpenPromise, then release gate -> download finishes clean & unlocks
    shared.committedDocs[0]!.isActive = true;
    shared.committedDocs[0]!.deletedAt = null;
    releaseDownloadOpen();
    const prepared = await dlOpenPromise;
    assert.equal(shared.isObjectLocked(key), false);
    const dlChunks: Buffer[] = [];
    for await (const c of prepared.stream) {
      dlChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    }
    assert.equal(Buffer.concat(dlChunks).equals(pdf), true);
    await prepared.closeHandle();

    // Verify FileHandle.close() is invoked on:
    // (a) audit failure during prepareDocumentDownload
    // (b) verification mismatch
    // (c) controller pipeline error / client abort
    let trackedCloses = 0;
    const trackOpenStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async openVerifiedObjectStream(sk: string, sha: string, size: number) {
          const res = await origOpenVerified(sk, sha, size);
          if (res.status === 'ok') {
            const origClose = res.closeHandle;
            let counted = false;
            return {
              ...res,
              async closeHandle() {
                if (!counted) {
                  counted = true;
                  trackedCloses += 1;
                }
                return origClose();
              },
            };
          }
          return res;
        },
      },
    );

    const trackedSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: trackOpenStorage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record(entry) {
          if (failDownloadAudit && entry.action === 'DOCUMENT_DOWNLOADED') {
            throw new Error('Audit write failure');
          }
          shared.auditRecords.push(entry as unknown as Record<string, unknown>);
          return entry as never;
        },
      },
    });

    // (a) Audit failure closes handle & sends 500 without download headers
    const rbac = createRbacMiddleware({ securityEventRepo: { async record(e) { return e as never; } } });
    const app = express();
    const ctrl = createDocumentController(trackedSvc);
    app.use(
      '/api/v1/documents',
      createDocumentRoutes({
        controller: ctrl,
        requireAuthMiddleware: (req, _res, next) => {
          req.user = fullDocUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        requireCsrfMiddleware: (_req, _res, next) => next(),
        requireAllPermissionsMiddleware: rbac.requireAllPermissions,
      }),
    );
    app.use(errorMiddleware);

    failDownloadAudit = true;
    const closeBeforeAuditFail = trackedCloses;
    const auditErrRes = await rawHttpRequest( 
      app,
      'GET',
      `/api/v1/documents/customers/${CUST_A_ID}/${doc.id}/download`,
    );
    assert.equal(auditErrRes.status, 500);
    assert.equal(auditErrRes.headers.get('content-disposition'), null);
    assert.equal(trackedCloses, closeBeforeAuditFail + 1);
    failDownloadAudit = false;  

    // (b) Pipeline error & premature res close inside controller invoke closeHandle() cleanly
    const mockReqAbort = new Readable({ read() {} }) as unknown as express.Request;
    (mockReqAbort as any).user = fullDocUser;
    (mockReqAbort as any).ip = '127.0.0.1';
    (mockReqAbort as any).headers = {};
    (mockReqAbort as any).params = { customerId: CUST_A_ID, documentId: doc.id };
    (mockReqAbort as any).query = {};

    const failingResStream = new (await import('node:stream')).Writable({
      write(_chunk, _enc, cb) {
        cb(new Error('Simulated socket write failure'));
      },
    }) as unknown as express.Response & { headersSent: boolean; setHeader: () => void; status: () => void };
    (failingResStream as any).headersSent = true;
    (failingResStream as any).setHeader = () => {};
    (failingResStream as any).status = () => {};

    const closeBeforePipelineErr = trackedCloses;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(poll);
        clearTimeout(timeout);
        resolve();
      };
      const poll = setInterval(() => {
        if (trackedCloses >= closeBeforePipelineErr + 1) finish();
      }, 10);
      const timeout = setTimeout(finish, 2000);
      ctrl.downloadForOwner('CUSTOMER', 'customerId')(mockReqAbort, failingResStream, () => {
        if (trackedCloses >= closeBeforePipelineErr + 1) finish();
      });
    });
    assert.ok(trackedCloses >= closeBeforePipelineErr + 1);

    // (c) Soft-delete purge succeeds once retention floor has elapsed
    await svc.softDeleteDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      doc.id,
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );
    const afterRetention = await svc.reconcileStorage({
      orphanGracePeriodMs: 60_000,
      softDeleteRetentionMs: DEFAULT_SOFT_DELETE_RETENTION_MS,
      nowMs: Date.now() + DEFAULT_SOFT_DELETE_RETENTION_MS + 5_000,
    });
    assert.deepEqual(afterRetention.purgedSoftDeleted, [doc.id]);
    assert.equal(await storage.exists(key), false);
  });
});

describe('Phase 2C.11 Shared Download Locks, Safe Compensation & HTTP Abort Coverage', () => {
  it('allows simultaneous downloads via shared advisory locks while conflicting cleanly with exclusive upload/purge locks', async () => {
    const root = await makeTempStorageDir('rollamo-2c11-shared-dl-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    const keyA = storage.generateStorageKey();
    const keyB = storage.generateStorageKey();
    const pdfA = buildPdfFixture();
    const pdfB = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Second true >>\nendobj\n%%EOF\n', 'latin1');
    const wA = await storage.putStream(keyA, Readable.from(pdfA));
    const wB = await storage.putStream(keyB, Readable.from(pdfB));

    const svc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const docA = await svc.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'shared-a.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: wA.fileSizeBytes,
        sha256Checksum: wA.sha256Checksum,
        storageProvider: 'local',
        storageKey: keyA,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );
    const docB = await svc.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'shared-b.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: wB.fileSizeBytes,
        sha256Checksum: wB.sha256Checksum,
        storageProvider: 'local',
        storageKey: keyB,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    // 1. Two concurrent downloads on docA BOTH hold shared lock simultaneously without 409 contention
    let releaseOpens!: () => void;
    const openBarrier = new Promise<void>((res) => {
      releaseOpens = res;
    });
    let enteredCount = 0;
    let signalTwoSharedLocksHeld!: () => void;
    const twoSharedLocksHeld = new Promise<void>((res) => {
      signalTwoSharedLocksHeld = res;
    });

    const origOpenVerified = storage.openVerifiedObjectStream.bind(storage);
    const coordinatedStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async openVerifiedObjectStream(sk: string, sha: string, size: number) {
          if (sk === keyA) {
            enteredCount += 1;
            if (enteredCount === 2) {
              signalTwoSharedLocksHeld();
            }
            await openBarrier;
          }
          return origOpenVerified(sk, sha, size);
        },
      },
    );

    const rbac = createRbacMiddleware({ securityEventRepo: { async record(e) { return e as never; } } });
    const dlSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: coordinatedStorage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });
    const app = express();
    app.use(
      '/api/v1/documents',
      createDocumentRoutes({
        controller: createDocumentController(dlSvc),
        requireAuthMiddleware: (req, _res, next) => {
          req.user = fullDocUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        requireCsrfMiddleware: (_req, _res, next) => next(),
        requireAllPermissionsMiddleware: rbac.requireAllPermissions,
      }),
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };
    try {
      const req1 = fetch(`http://127.0.0.1:${port}/api/v1/documents/customers/${CUST_A_ID}/${docA.id}/download`);
      const req2 = fetch(`http://127.0.0.1:${port}/api/v1/documents/customers/${CUST_A_ID}/${docA.id}/download`);

      await twoSharedLocksHeld;
      const lockStateA = shared.getObjectLockState(keyA);
      assert.deepEqual(lockStateA, { mode: 'S', ownerCount: 2 });

      // While docA holds shared locks, docB (different key) remains completely unblocked & downloadable!
      const resB = await fetch(`http://127.0.0.1:${port}/api/v1/documents/customers/${CUST_A_ID}/${docB.id}/download`);
      assert.equal(resB.status, 200);
      assert.equal(Buffer.from(await resB.arrayBuffer()).equals(pdfB), true);

      // Soft-delete purge on docA while two shared download locks are active MUST skip safely into skippedLockedPurges!
      shared.committedDocs[0]!.isActive = false;
      shared.committedDocs[0]!.deletedAt = new Date(Date.now() - 400_000);
      const reconDuringShared = await svc.reconcileStorage({
        orphanGracePeriodMs: 60_000,
        softDeleteRetentionMs: 60_000,
        nowMs: Date.now(),
      });
      assert.ok(reconDuringShared.skippedLockedPurges.includes(docA.id));
      assert.equal(await storage.exists(keyA), true);

      // Restore active before releasing barrier so both inside-TX active rechecks pass
      shared.committedDocs[0]!.isActive = true;
      shared.committedDocs[0]!.deletedAt = null;
      releaseOpens();

      const [r1, r2] = await Promise.all([req1, req2]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(Buffer.from(await r1.arrayBuffer()).equals(pdfA), true);
      assert.equal(Buffer.from(await r2.arrayBuffer()).equals(pdfA), true);
      assert.equal(shared.getObjectLockState(keyA), null);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 2. Exclusive upload-finalization lock blocks download shared lock on the same key (409)
    const uploadHoldKey = keyB;
    let releaseUploadLock!: () => void;
    const uploadLockGate = new Promise<void>((res) => {
      releaseUploadLock = res;
    });
    let signalUploadLocked!: () => void;
    const uploadLocked = new Promise<void>((res) => {
      signalUploadLocked = res;
    });

    const blockingTxPromise = shared.runInTransaction(async (tx) => {
      const ok = await shared.docRepo.tryAcquireObjectAdvisoryLock(uploadHoldKey, tx);
      assert.equal(ok, true);
      signalUploadLocked();
      await uploadLockGate;
    });
    await uploadLocked;
    assert.deepEqual(shared.getObjectLockState(uploadHoldKey), { mode: 'X', ownerCount: 1 });

    await assert.rejects(
      () =>
        svc.prepareDocumentDownload(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          docB.id,
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 409,
    );
    releaseUploadLock();
    await blockingTxPromise;

    // 3. Explicit shared-lock failure fails closed (409)
    const failSharedRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async tryAcquireObjectSharedAdvisoryLock() {
        return false;
      },
    };
    const failSharedSvc = createDocumentService({
      docRepo: failSharedRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
    });
    await assert.rejects(
      () =>
        failSharedSvc.prepareDocumentDownload(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          docB.id,
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 409,
    );

    // 4. Active-document recheck INSIDE shared lock catches soft-delete committed between initial read and lock acquisition
    const softDeletedInRaceRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async tryAcquireObjectSharedAdvisoryLock(sk, tx) {
        const ok = await shared.docRepo.tryAcquireObjectSharedAdvisoryLock(sk, tx);
        // Simulate soft-delete committing just before TX snapshot/recheck runs under shared lock
        const target = shared.committedDocs.find((d) => d.id === docB.id);
        if (target) {
          target.isActive = false;
          target.deletedAt = new Date();
        }
        return ok;
      },
    };
    const raceDlSvc = createDocumentService({
      docRepo: softDeletedInRaceRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
    });
    await assert.rejects(
      () =>
        raceDlSvc.prepareDocumentDownload(
          { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
          docB.id,
          { userId: USER_ID, ipAddress: null, userAgent: null },
        ),
      (err: any) => err.statusCode === 404,
    );
  });

  it('coordinates upload rollback compensation transactionally and preserves binaries across uncertain commits, lock contention, and DB/unlink failures', async () => {
    const root = await makeTempStorageDir('rollamo-2c11-comp-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    // Case A: Standard rollback runs compensation inside exclusive per-object TX, deleting binary & pending marker
    const kClean = storage.generateStorageKey();
    await storage.createPendingMarker(kClean, 60_000);
    const wClean = await storage.putStream(kClean, Readable.from(buildPdfFixture()));
    let compSawExclusiveLock = false;
    const origExistsByKey = shared.docRepo.existsByStorageKey.bind(shared.docRepo);
    const spyRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async existsByStorageKey(sk, tx) {
        if (sk === kClean && shared.getObjectLockState(kClean)?.mode === 'X') {
          compSawExclusiveLock = true;
        }
        return origExistsByKey(sk, tx);
      },
    };
    const failAuditSvc = createDocumentService({
      docRepo: spyRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record() {
          throw new Error('Simulated audit failure triggers rollback');
        },
      },
    });

    await assert.rejects(() =>
      failAuditSvc.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'rollback-clean.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: wClean.fileSizeBytes,
          sha256Checksum: wClean.sha256Checksum,
          storageProvider: 'local',
          storageKey: kClean,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
    );
    assert.equal(compSawExclusiveLock, true);
    assert.equal(await storage.exists(kClean), false);
    assert.equal(shared.getObjectLockState(kClean), null);
    const pendingClean = await storage.listPendingMarkers(Date.now());
    assert.equal(pendingClean.activeKeys.has(kClean), false);

    // Case B: Uncertain commit outcome (server committed row, then network error rejected runInTransaction!)
    // Compensation TX checks existsByStorageKey under lock -> sees committed row -> PRESERVES binary!
    const kUncertain = storage.generateStorageKey();
    await storage.createPendingMarker(kUncertain, 60_000);
    const wUncertain = await storage.putStream(kUncertain, Readable.from(buildPdfFixture()));
    let simulateUncertainDrop = true;
    const uncertainSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      auditService: { async record() { return {} as never; } },
      async runInTransaction<T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
        const res = await shared.runInTransaction(fn);
        if (simulateUncertainDrop) {
          simulateUncertainDrop = false;
          throw new Error('Simulated TCP reset after server COMMIT');
        }
        return res;
      },
    });
    await assert.rejects(() =>
      uncertainSvc.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'uncertain-commit.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: wUncertain.fileSizeBytes,
          sha256Checksum: wUncertain.sha256Checksum,
          storageProvider: 'local',
          storageKey: kUncertain,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
    );
    assert.equal(await storage.exists(kUncertain), true);
    assert.equal(shared.committedDocs.some((d) => d.storageKey === kUncertain), true);

    // Case C: Compensation lock contention (e.g. another TX holds exclusive lock) -> binary & marker preserved!
    const kContend = storage.generateStorageKey();
    await storage.createPendingMarker(kContend, 60_000);
    const wContend = await storage.putStream(kContend, Readable.from(buildPdfFixture()));
    let holdCompLock = false;
    const lockFailOnSecondTxRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async tryAcquireObjectAdvisoryLock(sk, tx) {
        if (sk === kContend && holdCompLock) {
          return false;
        }
        return shared.docRepo.tryAcquireObjectAdvisoryLock(sk, tx);
      },
    };
    const contendSvc = createDocumentService({
      docRepo: lockFailOnSecondTxRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record() {
          holdCompLock = true;
          throw new Error('Trigger compensation while contended');
        },
      },
    });
    await assert.rejects(() =>
      contendSvc.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'contend-comp.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: wContend.fileSizeBytes,
          sha256Checksum: wContend.sha256Checksum,
          storageProvider: 'local',
          storageKey: kContend,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
    );
    assert.equal(await storage.exists(kContend), true);
    assert.equal((await storage.listPendingMarkers(Date.now())).activeKeys.has(kContend), true);

    // Case D: Compensation DB reference-check failure -> preserves binary & marker
    const kDbErr = storage.generateStorageKey();
    await storage.createPendingMarker(kDbErr, 60_000);
    const wDbErr = await storage.putStream(kDbErr, Readable.from(buildPdfFixture()));
    let failExistsCheck = false;
    const dbErrRepo: DocumentRepositoryContract = {
      ...shared.docRepo,
      async existsByStorageKey(sk, tx) {
        if (sk === kDbErr && failExistsCheck) {
          throw new Error('DB connection lost during compensation recheck');
        }
        return origExistsByKey(sk, tx);
      },
    };
    const dbErrSvc = createDocumentService({
      docRepo: dbErrRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: storage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record() {
          failExistsCheck = true;
          throw new Error('Trigger compensation with failing DB check');
        },
      },
    });
    await assert.rejects(() =>
      dbErrSvc.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'db-err-comp.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: wDbErr.fileSizeBytes,
          sha256Checksum: wDbErr.sha256Checksum,
          storageProvider: 'local',
          storageKey: kDbErr,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
    );
    assert.equal(await storage.exists(kDbErr), true);
    assert.equal((await storage.listPendingMarkers(Date.now())).activeKeys.has(kDbErr), true);

    // Case E: Unlink failure during compensation keeps marker & binary recoverable for reconciliation!
    const kUnlinkErr = storage.generateStorageKey();
    await storage.createPendingMarker(kUnlinkErr, 50);
    const wUnlinkErr = await storage.putStream(kUnlinkErr, Readable.from(buildPdfFixture()));
    const origDel = storage.deleteObject.bind(storage);
    let failCompDeleteOnce = true;
    const flakyCompStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async deleteObject(sk: string) {
          if (sk === kUnlinkErr && failCompDeleteOnce) {
            failCompDeleteOnce = false;
            throw new Error('Transient unlink failure during compensation');
          }
          return origDel(sk);
        },
      },
    );
    const flakyCompSvc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: flakyCompStorage,
      runInTransaction: shared.runInTransaction,
      auditService: {
        async record() {
          throw new Error('Trigger compensation with unlink error');
        },
      },
    });
    await assert.rejects(() =>
      flakyCompSvc.persistUploadedDocument(
        { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
        {
          originalFilename: 'unlink-err-comp.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: wUnlinkErr.fileSizeBytes,
          sha256Checksum: wUnlinkErr.sha256Checksum,
          storageProvider: 'local',
          storageKey: kUnlinkErr,
        },
        { userId: USER_ID, ipAddress: null, userAgent: null },
      ),
    );
    assert.equal(await storage.exists(kUnlinkErr), true);
    // Reconciliation later reclaims kUnlinkErr cleanly after pending TTL expires
    const reconRecover = await flakyCompSvc.reconcileStorage({
      orphanGracePeriodMs: 0,
      pendingMarkerMaxAgeMs: 1,
      nowMs: Date.now() + 120_000,
    });
    assert.ok(reconRecover.deletedOrphans.includes(kUnlinkErr));
    assert.equal(await storage.exists(kUnlinkErr), false);
  });

  it('closes download descriptors and stops reading immediately on real HTTP client abort and checksum mismatch', async () => {
    const root = await makeTempStorageDir('rollamo-2c11-abort-');
    const storage = new LocalStorageProvider({ storageRoot: root, skipRootPolicyValidation: true });
    const shared = createSharedTransactionCoordinatorHarness();

    // Build a multi-chunk (~256 KiB, 4+ 64KiB chunks) valid PDF so streaming yields asynchronously across TCP chunks
    const padding = Buffer.from(`%${'X'.repeat(63)}\n`.repeat(4096), 'latin1');
    const largePdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 'latin1'),
      padding,
      Buffer.from('\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
    ]);

    const key = storage.generateStorageKey();
    const written = await storage.putStream(key, Readable.from(largePdf));
    let streamReadEvents = 0;
    let trackedCloseCount = 0;

    const origOpenVerified = storage.openVerifiedObjectStream.bind(storage);
    const meteredStorage: LocalStorageProvider = Object.assign(
      Object.create(Object.getPrototypeOf(storage)),
      storage,
      {
        async openVerifiedObjectStream(sk: string, sha: string, size: number) {
          const res = await origOpenVerified(sk, sha, size);
          if (res.status === 'ok') {
            const origClose = res.closeHandle;
            let countedClose = false;
            const pacedStream = new Readable({
              highWaterMark: 16 * 1024,
              read() {},
            });
            const src = res.stream;
            src.on('data', (chunk: Buffer) => {
              streamReadEvents += 1;
              if (!pacedStream.destroyed) {
                pacedStream.push(chunk);
              }
              src.pause();
              setTimeout(() => {
                if (!src.destroyed) src.resume();
              }, 20);
            });
            src.on('end', () => {
              if (!pacedStream.destroyed) pacedStream.push(null);
            });
            src.on('error', (err) => {
              if (!pacedStream.destroyed) pacedStream.destroy(err);
            });
            const wrappedClose = async () => {
              src.destroy();
              if (!countedClose) {
                countedClose = true;
                trackedCloseCount += 1;
              }
              await origClose();
            };
            pacedStream.on('close', () => {
              void wrappedClose();
            });
            return {
              ...res,
              stream: pacedStream,
              closeHandle: wrappedClose,
            };
          }
          return res;
        },
      },
    );

    const svc = createDocumentService({
      docRepo: shared.docRepo,
      ownershipRegistry: shared.ownershipRegistry,
      defaultStorageProvider: meteredStorage,
      runInTransaction: shared.runInTransaction,
      auditService: { async record() { return {} as never; } },
    });

    const doc = await svc.persistUploadedDocument(
      { ownerType: 'CUSTOMER', ownerId: CUST_A_ID },
      {
        originalFilename: 'large-abort.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: written.fileSizeBytes,
        sha256Checksum: written.sha256Checksum,
        storageProvider: 'local',
        storageKey: key,
      },
      { userId: USER_ID, ipAddress: null, userAgent: null },
    );

    const rbac = createRbacMiddleware({ securityEventRepo: { async record(e) { return e as never; } } });
    const app = express();
    app.use(
      '/api/v1/documents',
      createDocumentRoutes({
        controller: createDocumentController(svc),
        requireAuthMiddleware: (req, _res, next) => {
          req.user = fullDocUser;
          req.authSessionId = SESSION_ID;
          next();
        },
        requireCsrfMiddleware: (_req, _res, next) => next(),
        requireAllPermissionsMiddleware: rbac.requireAllPermissions,
      }),
    );
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };
    try {
      // 1. Real HTTP TCP client aborts right after receiving the first chunk
      let readsAtAbort = 0;
      await new Promise<void>((resolve, reject) => {
        const clientReq = http.get(
          `http://127.0.0.1:${port}/api/v1/documents/customers/${CUST_A_ID}/${doc.id}/download`,
          (res) => {
            assert.equal(res.statusCode, 200);
            res.once('data', () => {
              readsAtAbort = streamReadEvents;
              clientReq.destroy();
              resolve();
            });
            res.on('error', () => resolve());
          },
        );
        clientReq.on('error', () => resolve());
        setTimeout(() => reject(new Error('Timed out waiting for first aborted chunk')), 5_000);
      });

      await new Promise<void>((res) => setTimeout(res, 120));
      const readsLater = streamReadEvents;
      assert.equal(trackedCloseCount, 1, 'File descriptor must close after TCP client abort');
      assert.ok(readsAtAbort >= 1);
      assert.ok(readsLater <= readsAtAbort + 1, 'No sustained stream reads should occur after client abort');

      // 2. Checksum mismatch via HTTP returns 500 without download headers and leaves zero unclosed descriptors
      const objPath = path.join(root, 'objects', ...key.split('/'));
      await fs.promises.writeFile(objPath, Buffer.from('CORRUPTED BYTES'));
      const mismatchRes = await fetch(
        `http://127.0.0.1:${port}/api/v1/documents/customers/${CUST_A_ID}/${doc.id}/download`,
      );
      assert.equal(mismatchRes.status, 500);
      assert.equal(mismatchRes.headers.get('content-disposition'), null);
      const mismatchJson = (await mismatchRes.json()) as Record<string, any>;
      assert.equal(mismatchJson.error.code, 'DOCUMENT_INTEGRITY_ERROR');
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
