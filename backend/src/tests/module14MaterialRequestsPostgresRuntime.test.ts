import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
} from '../modules/document-sequences/documentSequence.service.js';

const { Pool } = pg;
const TEST_ORIGIN = 'http://localhost:5173';
const TEST_PASSWORD = 'Rollamo#Module14!2026';

interface IsolatedCtx {
  baseTempDir: string;
  pgDir: string;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  server: http.Server;
  closeAppPool: () => Promise<void>;
  baseUrl: string;
}

interface HttpSession {
  accessToken: string;
  csrfCookie: string;
  refreshCookie: string;
}

let ctx: IsolatedCtx | null = null;
let orgId = '';
let adminUserId = '';
let partId = '';
let partCfgId = '';
let secondPartId = '';
let secondPartCfgId = '';
let issueId = '';
let secondIssueId = '';
let raceIssueId = '';
let adminSess: HttpSession;
let requesterSess: HttpSession;
let approverSess: HttpSession;
let unauthorizedSess: HttpSession;
let mrId = '';
let mrLineId = '';

async function findFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed allocating free port')));
        return;
      }
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

function parseSetCookies(res: Response): Record<string, string> {
  const cookies: Record<string, string> = {};
  const headers =
    (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const raw of headers) {
    const first = raw.split(';')[0] ?? '';
    const idx = first.indexOf('=');
    if (idx > 0) {
      cookies[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
    }
  }
  return cookies;
}

async function loginSession(baseUrl: string, email: string): Promise<HttpSession> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const cookies = parseSetCookies(res);
  const json = (await res.json()) as { data: { accessToken: string } };
  return {
    accessToken: json.data.accessToken,
    csrfCookie: cookies.rollamo_csrf!,
    refreshCookie: cookies.rollamo_rt!,
  };
}

async function apiJson(
  baseUrl: string,
  session: HttpSession,
  method: string,
  routePath: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: {
      Origin: TEST_ORIGIN,
      Authorization: `Bearer ${session.accessToken}`,
      'X-CSRF-Token': session.csrfCookie,
      Cookie: `rollamo_csrf=${encodeURIComponent(session.csrfCookie)}; rollamo_rt=${encodeURIComponent(session.refreshCookie)}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m14-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const pgPort = await findFreeLoopbackPort();

  execFileSync('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], {
    stdio: 'pipe',
  });
  execFileSync(
    'pg_ctl',
    ['-D', pgDir, '-l', pgLog, '-o', `-p ${pgPort} -h 127.0.0.1`, '-w', 'start'],
    { stdio: 'ignore' },
  );

  const pgUrl = `postgresql://postgres@127.0.0.1:${pgPort}/postgres`;
  const pool = new Pool({
    host: '127.0.0.1',
    port: pgPort,
    user: 'postgres',
    database: 'postgres',
    max: 16,
  });

  const migrationsDir = path.resolve('src/database/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));
  assert.ok(files.includes('0036_phase14_material_requests.sql'));

  for (const file of files) {
    const rawSql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const stmts = rawSql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const stmt of stmts) {
        await client.query(stmt);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    } finally {
      client.release();
    }
  }

  const db = drizzle(pool, { schema });
  await db
    .insert(schema.permissions)
    .values(
      INITIAL_PERMISSIONS.map((p) => ({
        key: p.key,
        module: p.module,
        resource: p.resource,
        action: p.action,
        description: p.description,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  const roleRows = await db
    .insert(schema.roles)
    .values(
      INITIAL_ROLES.map((r) => ({
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: true,
        isActive: true,
      })),
    )
    .onConflictDoNothing()
    .returning();

  const allPerms = await db.select().from(schema.permissions);
  const permIdByKey = new Map(allPerms.map((p) => [p.key, p.id]));
  for (const r of INITIAL_ROLES) {
    const roleRow = roleRows.find((x) => x.code === r.code);
    if (!roleRow) continue;
    const keys = r.permissionKeys === '*' ? INITIAL_PERMISSIONS.map((p) => p.key) : r.permissionKeys;
    const links = keys
      .map((k) => permIdByKey.get(k))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: roleRow.id, permissionId }));
    if (links.length > 0) {
      await db.insert(schema.rolePermissions).values(links).onConflictDoNothing();
    }
  }

  await db
    .insert(schema.documentSequences)
    .values(
      DEFAULT_DOCUMENT_SEQUENCES.map((d) => ({
        documentType: d.documentType,
        prefix: d.prefix,
        padding: d.padding,
        resetCycle: d.resetCycle,
        currentPeriod: computePeriodLabel(d.resetCycle, new Date()),
        nextNumber: 1,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: 'Rollamo Engineering Pvt Ltd',
      legalName: 'Rollamo Engineering Pvt Ltd',
      code: 'ROL-14',
      country: 'India',
      timezone: 'Asia/Kolkata',
      isActive: true,
    })
    .returning();
  orgId = org!.id;

  const pwHash = await argon2.hash(TEST_PASSWORD);
  const [adminUser, reqUser, apprUser, noPermUser] = await db
    .insert(schema.users)
    .values([
      { email: 'admin.m14@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'req.m14@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'appr.m14@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
      { email: 'viewer.m14@rollamo.in', passwordHash: pwHash, status: 'ACTIVE' },
    ])
    .returning();

  const superRole = roleRows.find((r) => r.code === 'SUPER_ADMIN')!;
  const prodMgrRole = roleRows.find((r) => r.code === 'PRODUCTION_MANAGER')!;
  await db.insert(schema.userRoles).values([
    { userId: adminUser!.id, roleId: superRole.id },
    { userId: reqUser!.id, roleId: prodMgrRole.id },
    { userId: apprUser!.id, roleId: prodMgrRole.id },
  ]);

  const [part, secondPart] = await db
    .insert(schema.parts)
    .values([
      {
        partNumber: 'BLT-M14-10',
        partDescription: 'Hex Bolt M14',
        itemType: 'BOUGHT_OUT',
        uom: 'NOS',
        isActive: true,
        createdBy: adminUser!.id,
      },
      {
        partNumber: 'NUT-M14-20',
        partDescription: 'Hex Nut M14',
        itemType: 'BOUGHT_OUT',
        uom: 'NOS',
        isActive: true,
        createdBy: adminUser!.id,
      },
    ])
    .returning();
  adminUserId = adminUser!.id;
  partId = part!.id;
  secondPartId = secondPart!.id;

  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.API_PREFIX = '/api/v1';
  process.env.UPLOAD_DIR = path.join(baseTempDir, 'uploads');
  process.env.STORAGE_TYPE = 'local';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.NODE_ENV = 'test';

  const dbMod = await import('../database/index.js');
  const { createApp } = await import('../app.js');
  const app = createApp();
  const appPort = await findFreeLoopbackPort();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(appPort, '127.0.0.1', resolve));

  ctx = {
    baseTempDir,
    pgDir,
    pool,
    db,
    server,
    closeAppPool: () => dbMod.closeDatabasePool(),
    baseUrl: `http://127.0.0.1:${appPort}`,
  };

  adminSess = await loginSession(ctx.baseUrl, 'admin.m14@rollamo.in');
  requesterSess = await loginSession(ctx.baseUrl, 'req.m14@rollamo.in');
  approverSess = await loginSession(ctx.baseUrl, 'appr.m14@rollamo.in');
  unauthorizedSess = await loginSession(ctx.baseUrl, 'viewer.m14@rollamo.in');

  // Seed Inventory item + receipt + issue for fulfilment integration test
  const cfg = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/items', {
    itemKind: 'PART',
    partId,
    allowFractionalQty: false,
  });
  assert.equal(cfg.status, 201);
  partCfgId = cfg.json.data.id;

  const rcpt = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/receipts', {
    receiptType: 'MANUAL_RECEIPT',
    lines: [{ itemConfigId: partCfgId, stockStage: 'BOUGHT_OUT', enteredQty: '20', unitCostInr: '10.0000' }],
  });
  assert.equal(rcpt.status, 201);

  const iss = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/issues', {
    itemConfigId: partCfgId,
    issueType: 'FIFO_GENERAL',
    requestedQty: '6',
    reason: 'Issue for MR fulfilment test',
  });
  assert.equal(iss.status, 201);
  issueId = iss.json.data.issue.id;

  const raceIss = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/issues', {
    itemConfigId: partCfgId,
    issueType: 'FIFO_GENERAL',
    requestedQty: '4',
    reason: 'Issue for concurrent MR fulfilment race test',
  });
  assert.equal(raceIss.status, 201);
  raceIssueId = raceIss.json.data.issue.id;

  // Seed second item + issue for M14-01 wrong-item mismatch verification
  const cfg2 = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/items', {
    itemKind: 'PART',
    partId: secondPartId,
    allowFractionalQty: false,
  });
  assert.equal(cfg2.status, 201);
  secondPartCfgId = cfg2.json.data.id;

  const rcpt2 = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/receipts', {
    receiptType: 'MANUAL_RECEIPT',
    lines: [
      { itemConfigId: secondPartCfgId, stockStage: 'BOUGHT_OUT', enteredQty: '10', unitCostInr: '5.0000' },
    ],
  });
  assert.equal(rcpt2.status, 201);

  const iss2 = await apiJson(ctx.baseUrl, adminSess, 'POST', '/api/v1/inventory/issues', {
    itemConfigId: secondPartCfgId,
    issueType: 'FIFO_GENERAL',
    requestedQty: '5',
    reason: 'Second item issue for mismatch test',
  });
  assert.equal(iss2.status, 201);
  secondIssueId = iss2.json.data.issue.id;
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool().catch(() => {});
  await ctx.pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore stop failure during teardown
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 14 Material Requests — PostgreSQL Runtime & Integration', () => {
  it('enforces RBAC (403) and runs full create -> submit -> SoD block -> partial approve -> fulfill lifecycle without extra stock mutations', async () => {
    const denied = await apiJson(ctx!.baseUrl, unauthorizedSess, 'GET', '/api/v1/material-requests');
    assert.equal(denied.status, 403);

    const ledgerBefore = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM inventory_stock_ledger WHERE organization_id = ${orgId}`,
    );
    const ledgerBeforeCnt = (ledgerBefore.rows[0] as any).cnt;

    const idemKey = `mr-m14-${Date.now()}`;
    const created = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests', {
      requestingDepartment: 'Tool Room',
      requiredByDate: '2027-01-20',
      purpose: 'Assembly bolt requirement',
      idempotencyKey: idemKey,
      lines: [{ itemKind: 'PART', partId, requestedQty: '10', uom: 'NOS' }],
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    mrId = created.json.data.request.id;
    mrLineId = created.json.data.lines[0].id;
    assert.match(created.json.data.request.requestNumber, /^MR-/);
    assert.equal(
      created.json.data.request.procurementIntegrationStatus,
      'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
    );

    // Idempotency replay
    const replay = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests', {
      requestingDepartment: 'Tool Room',
      requiredByDate: '2027-01-20',
      purpose: 'Assembly bolt requirement',
      idempotencyKey: idemKey,
      lines: [{ itemKind: 'PART', partId, requestedQty: '10', uom: 'NOS' }],
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json.data.request.id, mrId);

    // Submit
    const submitted = await apiJson(
      ctx!.baseUrl,
      requesterSess,
      'POST',
      `/api/v1/material-requests/${mrId}/submit`,
      { notes: 'Ready for review' },
    );
    assert.equal(submitted.status, 200);
    assert.equal(submitted.json.data.request.status, 'SUBMITTED');

    // Separation of duties: requester cannot approve own MR
    const selfAppr = await apiJson(
      ctx!.baseUrl,
      requesterSess,
      'POST',
      `/api/v1/material-requests/${mrId}/review`,
      { lineDecisions: [{ lineId: mrLineId, approvedQty: '6', decision: 'APPROVE' }] },
    );
    assert.equal(selfAppr.status, 403);

    // Separate approver partially approves 6 of 10
    const approved = await apiJson(
      ctx!.baseUrl,
      approverSess,
      'POST',
      `/api/v1/material-requests/${mrId}/review`,
      { lineDecisions: [{ lineId: mrLineId, approvedQty: '6', decision: 'APPROVE' }] },
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.json.data.request.status, 'PARTIALLY_APPROVED');

    // Fulfill linked to existing Inventory issue (does NOT create extra ledger movements)
    const fulfilled = await apiJson(
      ctx!.baseUrl,
      approverSess,
      'POST',
      `/api/v1/material-requests/${mrId}/fulfill`,
      { lines: [{ lineId: mrLineId, fulfillQty: '6', inventoryIssueId: issueId }] },
    );
    assert.equal(fulfilled.status, 200);
    assert.equal(fulfilled.json.data.request.status, 'FULFILLED');

    // Over-fulfilment blocked (409)
    const overFulfill = await apiJson(
      ctx!.baseUrl,
      approverSess,
      'POST',
      `/api/v1/material-requests/${mrId}/fulfill`,
      { lines: [{ lineId: mrLineId, fulfillQty: '1', inventoryIssueId: issueId }] },
    );
    assert.equal(overFulfill.status, 409);

    // Cancel after FULFILLED blocked (409)
    const badCancel = await apiJson(
      ctx!.baseUrl,
      approverSess,
      'POST',
      `/api/v1/material-requests/${mrId}/cancel`,
      { reason: 'Too late to cancel' },
    );
    assert.equal(badCancel.status, 409);

    // Zero additional Inventory ledger movements
    const ledgerAfter = await ctx!.db.execute(
      sql`SELECT count(*)::int AS cnt FROM inventory_stock_ledger WHERE organization_id = ${orgId}`,
    );
    assert.equal((ledgerAfter.rows[0] as any).cnt, ledgerBeforeCnt);

    // Append-only history trigger rejects direct SQL UPDATE
    const histId = fulfilled.json.data.history[0].id;
    await assert.rejects(
      () =>
        ctx!.pool.query(`UPDATE material_request_history SET action = 'TAMPERED' WHERE id = $1`, [
          histId,
        ]),
      /append-only/i,
    );
  });

  it('M14-01: rejects wrong-item inventory issue linking (400), cross-MR over-linking (409), and serializes concurrent fulfilment races', async () => {
    const mrA = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests', {
      requestingDepartment: 'Assembly',
      requiredByDate: '2027-01-25',
      purpose: 'M14-01 race test A',
      lines: [{ itemKind: 'PART', partId, requestedQty: '3', uom: 'NOS' }],
    });
    assert.equal(mrA.status, 201);
    const mrAId = mrA.json.data.request.id;
    const mrALineId = mrA.json.data.lines[0].id;

    const mrB = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests', {
      requestingDepartment: 'Assembly',
      requiredByDate: '2027-01-25',
      purpose: 'M14-01 race test B',
      lines: [{ itemKind: 'PART', partId, requestedQty: '3', uom: 'NOS' }],
    });
    assert.equal(mrB.status, 201);
    const mrBId = mrB.json.data.request.id;
    const mrBLineId = mrB.json.data.lines[0].id;

    for (const [id, lineId] of [
      [mrAId, mrALineId],
      [mrBId, mrBLineId],
    ]) {
      const sub = await apiJson(ctx!.baseUrl, requesterSess, 'POST', `/api/v1/material-requests/${id}/submit`, {});
      assert.equal(sub.status, 200);
      const rev = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${id}/review`, {
        lineDecisions: [{ lineId, approvedQty: '3', decision: 'APPROVE' }],
      });
      assert.equal(rev.status, 200);
    }

    // Wrong-item issue linking rejected with 400
    const wrongItem = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${mrAId}/fulfill`, {
      lines: [{ lineId: mrALineId, fulfillQty: '1', inventoryIssueId: secondIssueId }],
    });
    assert.equal(wrongItem.status, 400, JSON.stringify(wrongItem.json));

    // Over-linking already fully-linked issueId from first test rejected with 409
    const crossOverlink = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${mrAId}/fulfill`, {
      lines: [{ lineId: mrALineId, fulfillQty: '1', inventoryIssueId: issueId }],
    });
    assert.equal(crossOverlink.status, 409, JSON.stringify(crossOverlink.json));

    // Concurrent fulfilment race against raceIssueId (netIssuedQty = 4): two requests for 3 each
    const [raceResA, raceResB] = await Promise.all([
      apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${mrAId}/fulfill`, {
        lines: [{ lineId: mrALineId, fulfillQty: '3', inventoryIssueId: raceIssueId }],
      }),
      apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${mrBId}/fulfill`, {
        lines: [{ lineId: mrBLineId, fulfillQty: '3', inventoryIssueId: raceIssueId }],
      }),
    ]);
    const statuses = [raceResA.status, raceResB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);
  });

  it('M14-02: rejects incomplete multi-line review (400) and duplicate lineId (400), then accepts full explicit review', async () => {
    const created = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests', {
      requestingDepartment: 'Tool Room',
      requiredByDate: '2027-01-28',
      purpose: 'M14-02 multi-line review check',
      lines: [
        { itemKind: 'PART', partId, requestedQty: '4', uom: 'NOS' },
        { itemKind: 'PART', partId: secondPartId, requestedQty: '2', uom: 'NOS' },
      ],
    });
    assert.equal(created.status, 201);
    const multiId = created.json.data.request.id;
    const line1Id = created.json.data.lines[0].id;
    const line2Id = created.json.data.lines[1].id;

    const submitted = await apiJson(ctx!.baseUrl, requesterSess, 'POST', `/api/v1/material-requests/${multiId}/submit`, {});
    assert.equal(submitted.status, 200);

    // Incomplete review (only 1 of 2 lines) rejected
    const incomplete = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${multiId}/review`, {
      lineDecisions: [{ lineId: line1Id, approvedQty: '4', decision: 'APPROVE' }],
    });
    assert.equal(incomplete.status, 400, JSON.stringify(incomplete.json));

    // Duplicate lineId rejected
    const dup = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${multiId}/review`, {
      lineDecisions: [
        { lineId: line1Id, approvedQty: '4', decision: 'APPROVE' },
        { lineId: line1Id, approvedQty: '4', decision: 'APPROVE' },
      ],
    });
    assert.equal(dup.status, 400, JSON.stringify(dup.json));

    // Complete explicit review (1 approve, 1 reject) -> PARTIALLY_APPROVED
    const complete = await apiJson(ctx!.baseUrl, approverSess, 'POST', `/api/v1/material-requests/${multiId}/review`, {
      lineDecisions: [
        { lineId: line1Id, approvedQty: '4', decision: 'APPROVE' },
        { lineId: line2Id, approvedQty: '0', decision: 'REJECT' },
      ],
    });
    assert.equal(complete.status, 200, JSON.stringify(complete.json));
    assert.equal(complete.json.data.request.status, 'PARTIALLY_APPROVED');
  });

  it('M14-04 & M14-05: converts MRP shortages via POST /from-mrp with partial conversion, remaining ceiling, and concurrent locking', async () => {
    const [plan] = await ctx!.db
      .insert(schema.mrpPlans)
      .values({
        organizationId: orgId,
        planNumber: `MRP-M14-TEST-${Date.now()}`,
        planName: 'Module 14 Conversion Test Plan',
        status: 'COMPLETED',
        currentRunNumber: 1,
        createdBy: adminUserId,
        updatedBy: adminUserId,
      })
      .returning();

    const [run] = await ctx!.db
      .insert(schema.mrpPlanRuns)
      .values({
        organizationId: orgId,
        planId: plan!.id,
        runNumber: 1,
        asOfDate: '2027-01-10',
        timezone: 'Asia/Kolkata',
        status: 'COMPLETED',
        inputSnapshotJson: {
          horizonStartDate: '2027-01-10',
          horizonEndDate: '2027-02-10',
          includeActiveWorkOrders: false,
          includeSafetyStock: false,
          maxBomDepth: 5,
          selectedSalesOrderIds: [],
          selectedWorkOrderIds: [],
          itemMappings: [],
          manualIncomingSupplies: [],
        },
        summaryJson: {
          demandLineCount: 0,
          salesOrderDemandCount: 0,
          workOrderDemandCount: 0,
          explosionLineCount: 0,
          requirementItemCount: 2,
          shortageItemCount: 2,
          warningCount: 0,
          totalGrossQtySum: '15.0000',
          totalShortageQtySum: '15.0000',
          unmappedDemandCount: 0,
          missingBomCount: 0,
          procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
        },
        warningsJson: [],
        executedBy: adminUserId,
      })
      .returning();

    const [req1, req2] = await ctx!.db
      .insert(schema.mrpRequirements)
      .values([
        {
          organizationId: orgId,
          planRunId: run!.id,
          itemConfigId: partCfgId,
          itemKind: 'PART',
          itemKey: `PART:${partId}`,
          partId,
          itemCodeSnapshot: 'BLT-M14-10',
          itemNameSnapshot: 'Hex Bolt M14',
          baseUom: 'NOS',
          grossRequirementQty: '10.0000',
          shortageQty: '10.0000',
          netRequirementQty: '10.0000',
          recommendedProcurementQty: '10.0000',
          isInventoryConfigured: true,
        },
        {
          organizationId: orgId,
          planRunId: run!.id,
          itemConfigId: secondPartCfgId,
          itemKind: 'PART',
          itemKey: `PART:${secondPartId}`,
          partId: secondPartId,
          itemCodeSnapshot: 'NUT-M14-20',
          itemNameSnapshot: 'Hex Nut M14',
          baseUom: 'NOS',
          grossRequirementQty: '5.0000',
          shortageQty: '5.0000',
          netRequirementQty: '5.0000',
          recommendedProcurementQty: '5.0000',
          isInventoryConfigured: true,
        },
      ])
      .returning();

    const [sh1, sh2] = await ctx!.db
      .insert(schema.mrpShortages)
      .values([
        {
          organizationId: orgId,
          planId: plan!.id,
          planRunId: run!.id,
          requirementId: req1!.id,
          itemConfigId: partCfgId,
          itemKey: `PART:${partId}`,
          itemCodeSnapshot: 'BLT-M14-10',
          itemNameSnapshot: 'Hex Bolt M14',
          baseUom: 'NOS',
          requiredQty: '10.0000',
          eligibleAvailableQty: '0.0000',
          shortageQty: '10.0000',
          sourceSummaryJson: [],
          status: 'OPEN',
        },
        {
          organizationId: orgId,
          planId: plan!.id,
          planRunId: run!.id,
          requirementId: req2!.id,
          itemConfigId: secondPartCfgId,
          itemKey: `PART:${secondPartId}`,
          itemCodeSnapshot: 'NUT-M14-20',
          itemNameSnapshot: 'Hex Nut M14',
          baseUom: 'NOS',
          requiredQty: '5.0000',
          eligibleAvailableQty: '0.0000',
          shortageQty: '5.0000',
          sourceSummaryJson: [],
          status: 'OPEN',
        },
      ])
      .returning();

    // First partial conversion: 6 of 10
    const conv1 = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests/from-mrp', {
      mrpPlanRunId: run!.id,
      requestingDepartment: 'Production Planning',
      requiredByDate: '2027-02-01',
      purpose: 'MRP partial shortage conversion 1',
      shortageSelections: [{ mrpShortageId: sh1!.id, requestedQty: '6' }],
    });
    assert.equal(conv1.status, 201, JSON.stringify(conv1.json));
    assert.equal(conv1.json.data.request.sourceType, 'MRP_SHORTAGE');
    assert.equal(conv1.json.data.lines[0].mrpShortageId, sh1!.id);

    // Second conversion within remaining qty: 4 of 4 remaining
    const conv2 = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests/from-mrp', {
      mrpPlanRunId: run!.id,
      requestingDepartment: 'Production Planning',
      requiredByDate: '2027-02-01',
      purpose: 'MRP partial shortage conversion 2',
      shortageSelections: [{ mrpShortageId: sh1!.id, requestedQty: '4' }],
    });
    assert.equal(conv2.status, 201, JSON.stringify(conv2.json));

    // Over-request beyond remaining 0 rejected with 409
    const convOver = await apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests/from-mrp', {
      mrpPlanRunId: run!.id,
      requestingDepartment: 'Production Planning',
      requiredByDate: '2027-02-01',
      purpose: 'MRP over-request',
      shortageSelections: [{ mrpShortageId: sh1!.id, requestedQty: '1' }],
    });
    assert.equal(convOver.status, 409, JSON.stringify(convOver.json));

    // Concurrent conversion race on sh2 (shortageQty = 5): two simultaneous requests of 4 each
    const [mrpRaceA, mrpRaceB] = await Promise.all([
      apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests/from-mrp', {
        mrpPlanRunId: run!.id,
        requestingDepartment: 'Production Planning',
        requiredByDate: '2027-02-01',
        purpose: 'MRP race A',
        shortageSelections: [{ mrpShortageId: sh2!.id, requestedQty: '4' }],
      }),
      apiJson(ctx!.baseUrl, requesterSess, 'POST', '/api/v1/material-requests/from-mrp', {
        mrpPlanRunId: run!.id,
        requestingDepartment: 'Production Planning',
        requiredByDate: '2027-02-01',
        purpose: 'MRP race B',
        shortageSelections: [{ mrpShortageId: sh2!.id, requestedQty: '4' }],
      }),
    ]);
    const mrpStatuses = [mrpRaceA.status, mrpRaceB.status].sort((a, b) => a - b);
    assert.deepEqual(mrpStatuses, [201, 409], `Expected [201, 409], got ${JSON.stringify(mrpStatuses)}`);
  });
});
