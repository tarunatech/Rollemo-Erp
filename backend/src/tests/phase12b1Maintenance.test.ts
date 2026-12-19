import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { describe, it } from 'node:test';
import express from 'express';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { notFoundMiddleware } from '../middleware/notFound.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import type { RecordAuditLogInput } from '../modules/audit/auditLog.repository.js';
import { createMachineRoutes } from '../modules/machines/machines.routes.js';
import type {
  AppendMachineStatusHistoryInput,
  CreateMachineRowInput,
  MachineRepositoryContract,
  UpdateMachineRowInput,
} from '../modules/machines/machines.repository.js';
import { createMachineService } from '../modules/machines/machines.service.js';
import {
  DEFAULT_MACHINE_CATEGORIES,
  type MachineCategoryRecord,
  type MachineRowRecord,
  type MachineStatusHistoryRecord,
} from '../modules/machines/machines.types.js';
import type {
  AppendMaintenanceEventInput,
  CreateMaintenanceOrderRowInput,
  CreateMaintenancePlanRowInput,
  MaintenanceRepositoryContract,
} from '../modules/machines/maintenance.repository.js';
import {
  computeNextNominalDatePreservingAnchor,
  computeNominalDateForCycle,
  createMaintenanceController,
  createMaintenanceService,
  getTodayIsoDateInTimezone,
  type EligibleEmployeeRecord,
  type MaintenanceOrderEventRecord,
  type MaintenanceOrderRowRecord,
  type MaintenancePlanRecord,
  type MaintenancePostponementRecord,
} from '../modules/machines/index.js';
import type { StreamedUploadResult } from '../modules/documents/uploadStream.service.js';
import { createMachineController } from '../modules/machines/machines.controller.js';
import type { AuthenticatedUser } from '../types/api.types.js';

function buildAuthUser(id: string, permissions: readonly string[]): AuthenticatedUser {
  return {
    id,
    email: `${id}@rollamo.test`,
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-test', code: 'TEST_ROLE', name: 'Test Role' }],
    permissions: [...permissions],
  };
}

function rolePerms(roleCode: string): string[] {
  const role = INITIAL_ROLES.find((r) => r.code === roleCode);
  assert.ok(role, `Missing role ${roleCode}`);
  if (role.permissionKeys === '*') {
    return INITIAL_PERMISSIONS.map((p) => p.key);
  }
  return [...role.permissionKeys];
}

function createMemoryMaintHarness() {
  const nowRef = { value: new Date('2026-07-01T08:00:00Z') };
  const orgTzRef: { value: string | null } = { value: 'Asia/Kolkata' };
  const userPermsMap = new Map<string, string[]>();
  const cats = new Map<string, MachineCategoryRecord>();
  const machinesMap = new Map<string, MachineRowRecord>();
  const historyRows: MachineStatusHistoryRecord[] = [];
  const plansMap = new Map<string, MaintenancePlanRecord>();
  const ordersMap = new Map<string, MaintenanceOrderRowRecord>();
  const postponementsList: MaintenancePostponementRecord[] = [];
  const eventsList: MaintenanceOrderEventRecord[] = [];
  const employeesMap = new Map<string, EligibleEmployeeRecord>();
  const docsList: Array<{
    id: string;
    maintenanceOrderId: string;
    documentId: string;
    documentKind: 'BREAKDOWN_PHOTO' | 'CHECKLIST_EVIDENCE' | 'REPAIR_REPORT' | 'VERIFICATION_EVIDENCE';
    remarks: string | null;
    uploadedByUserId: string | null;
    uploadedAt: Date;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Checksum: string;
    isActive: boolean;
  }> = [];
  const auditEntries: RecordAuditLogInput[] = [];
  let seqCounter = 0;

  for (const def of DEFAULT_MACHINE_CATEGORIES) {
    const id = crypto.randomUUID();
    cats.set(id, {
      id,
      code: def.code,
      name: def.name,
      description: null,
      sortOrder: def.sortOrder,
      isSystem: def.isSystem,
      isActive: true,
      createdAt: nowRef.value,
      updatedAt: nowRef.value,
    });
  }

  const machineRepo: MachineRepositoryContract = {
    async listCategories() {
      return [...cats.values()];
    },
    async findCategoryById(id) {
      return cats.get(id) ?? null;
    },
    async findCategoryByCode(code) {
      return [...cats.values()].find((c) => c.code === code.toUpperCase()) ?? null;
    },
    async seedDefaultCategories() {},
    async listMachines() {
      return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
    },
    async findById(id) {
      const m = machinesMap.get(id);
      if (!m) return null;
      const cat = cats.get(m.categoryId)!;
      return {
        ...m,
        category: { id: cat.id, code: cat.code, name: cat.name },
        statusHistory: historyRows.filter((h) => h.machineId === id),
      };
    },
    async lockByIdForUpdate(id) {
      return machinesMap.get(id) ?? null;
    },
    async findByCode(code) {
      return [...machinesMap.values()].find((m) => m.machineCode.toLowerCase() === code.toLowerCase()) ?? null;
    },
    async findBySerialNumber(serial) {
      return [...machinesMap.values()].find((m) => m.serialNumber?.toLowerCase() === serial.toLowerCase()) ?? null;
    },
    async findByAssetTag(tag) {
      return [...machinesMap.values()].find((m) => m.assetTag?.toLowerCase() === tag.toLowerCase()) ?? null;
    },
    async createMachine(input: CreateMachineRowInput) {
      const row: MachineRowRecord = {
        ...input,
        id: crypto.randomUUID(),
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
        createdAt: nowRef.value,
        updatedAt: nowRef.value,
      };
      machinesMap.set(row.id, row);
      return row;
    },
    async updateMachineRow(id: string, patch: UpdateMachineRowInput) {
      const cur = machinesMap.get(id)!;
      const updated = { ...cur, ...patch };
      machinesMap.set(id, updated);
      return updated;
    },
    async appendStatusHistory(input: AppendMachineStatusHistoryInput) {
      const row: MachineStatusHistoryRecord = { ...input, id: crypto.randomUUID() };
      historyRows.push(row);
      return row;
    },
    async findStatusHistoryByMachineId(id) {
      return historyRows.filter((h) => h.machineId === id);
    },
    async countStatusHistoryByMachineId(id) {
      return historyRows.filter((h) => h.machineId === id).length;
    },
    async countActiveBlockingHolds(machineId: string) {
      return [...ordersMap.values()].filter(
        (o) => o.machineId === machineId && o.blockingHoldActive,
      ).length;
    },
    async countOpenMaintenanceOrders(machineId: string) {
      return [...ordersMap.values()].filter(
        (o) => o.machineId === machineId && o.status !== 'CLOSED' && o.status !== 'CANCELLED',
      ).length;
    },
  };

  const maintRepo: MaintenanceRepositoryContract = {
    async getOrganizationTimezone() {
      return orgTzRef.value;
    },
    async findUserPermissionsByUserId(uid) {
      return userPermsMap.get(uid) ?? [];
    },
    async findEmployeeProfileById(id) {
      return employeesMap.get(id) ?? null;
    },
    async findEmployeeProfileByUserId(uid) {
      return [...employeesMap.values()].find((e) => e.userId === uid) ?? null;
    },
    async findActiveUserIdsByPermission() {
      return [];
    },
    async countActiveBlockingHoldsByMachineId(machineId) {
      return [...ordersMap.values()].filter(
        (o) => o.machineId === machineId && o.blockingHoldActive,
      ).length;
    },
    async countOpenOrdersByMachineId(machineId) {
      return [...ordersMap.values()].filter(
        (o) => o.machineId === machineId && o.status !== 'CLOSED' && o.status !== 'CANCELLED',
      ).length;
    },
    async lockOrdersByMachineIdForUpdate(machineId) {
      return [...ordersMap.values()].filter((o) => o.machineId === machineId);
    },
    async createPlan(input: CreateMaintenancePlanRowInput) {
      const dup = [...plansMap.values()].find(
        (p) =>
          p.machineId === input.machineId &&
          p.planCode.toLowerCase() === input.planCode.toLowerCase(),
      );
      if (dup) throw new Error('duplicate plan code');
      const row: MaintenancePlanRecord = {
        ...input,
        id: crypto.randomUUID(),
        isActive: true,
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
        createdAt: nowRef.value,
        updatedAt: nowRef.value,
      };
      plansMap.set(row.id, row);
      return row;
    },
    async findPlanById(id) {
      const plan = plansMap.get(id);
      if (!plan) return null;
      const m = machinesMap.get(plan.machineId)!;
      return {
        ...plan,
        machine: {
          id: m.id,
          machineCode: m.machineCode,
          machineName: m.machineName,
          status: m.status,
          isActive: m.isActive,
        },
        postponements: postponementsList.filter((p) => p.planId === id),
      };
    },
    async lockPlanByIdForUpdate(id) {
      return plansMap.get(id) ?? null;
    },
    async listPlans() {
      return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
    },
    async listActivePlansForScheduleGeneration(planId) {
      return [...plansMap.values()].filter(
        (p) => p.isActive && (!planId || p.id === planId),
      );
    },
    async updatePlanRow(id, patch) {
      const cur = plansMap.get(id)!;
      const next = { ...cur, ...patch };
      plansMap.set(id, next);
      return next;
    },
    async countPostponementsForCycle(planId, nominalScheduledDate) {
      return postponementsList.filter(
        (p) => p.planId === planId && p.nominalScheduledDate === nominalScheduledDate,
      ).length;
    },
    async insertPostponement(input) {
      const row: MaintenancePostponementRecord = {
        ...input,
        id: crypto.randomUUID(),
        createdAt: nowRef.value,
      };
      postponementsList.push(row);
      return row;
    },
    async createOrder(input: CreateMaintenanceOrderRowInput) {
      const row: MaintenanceOrderRowRecord = {
        ...input,
        id: crypto.randomUUID(),
        startedByUserId: null,
        startedAt: null,
        diagnosisSummary: null,
        workNotes: null,
        downtimeStartedAt: null,
        downtimeEndedAt: null,
        downtimeMinutes: null,
        completedByUserId: null,
        completedAt: null,
        verificationNotes: null,
        verifiedByUserId: null,
        verifiedAt: null,
        releasedByUserId: null,
        releasedAt: null,
        releaseNotes: null,
        closedByUserId: null,
        closedAt: null,
        closureNotes: null,
        cancelledByUserId: null,
        cancelledAt: null,
        cancellationReason: null,
        createdAt: nowRef.value,
        updatedAt: nowRef.value,
      };
      ordersMap.set(row.id, row);
      return row;
    },
    async findOrderById(id) {
      const order = ordersMap.get(id);
      if (!order) return null;
      const m = machinesMap.get(order.machineId)!;
      const p = order.planId ? plansMap.get(order.planId) : null;
      const emp = order.assignedEmployeeId ? employeesMap.get(order.assignedEmployeeId) : null;
      return {
        ...order,
        machine: {
          id: m.id,
          machineCode: m.machineCode,
          machineName: m.machineName,
          status: m.status,
          isActive: m.isActive,
        },
        plan: p ? { id: p.id, planCode: p.planCode, planName: p.planName } : null,
        assignedEmployee: emp
          ? {
              id: emp.id,
              employeeCode: emp.employeeCode,
              firstName: emp.firstName,
              lastName: emp.lastName,
              designation: emp.designation,
            }
          : null,
        documents: docsList.filter((d) => d.maintenanceOrderId === id),
        events: eventsList.filter((e) => e.maintenanceOrderId === id),
      };
    },
    async lockOrderByIdForUpdate(id) {
      return ordersMap.get(id) ?? null;
    },
    async findActiveOrderByPlanAndNominalDate(planId, nominalScheduledDate) {
      return (
        [...ordersMap.values()].find(
          (o) =>
            o.planId === planId &&
            o.nominalScheduledDate === nominalScheduledDate &&
            o.status !== 'CANCELLED',
        ) ?? null
      );
    },
    async findCancelledOrderByPlanAndNominalDate(planId, nominalScheduledDate) {
      return (
        [...ordersMap.values()].find(
          (o) =>
            o.planId === planId &&
            o.nominalScheduledDate === nominalScheduledDate &&
            o.status === 'CANCELLED',
        ) ?? null
      );
    },
    async findOpenOrderByPlanId(planId) {
      return (
        [...ordersMap.values()].find(
          (o) => o.planId === planId && !['RELEASED', 'CLOSED', 'CANCELLED'].includes(o.status),
        ) ?? null
      );
    },
    async listOrders() {
      return { items: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
    },
    async updateOrderRow(id, patch) {
      const cur = ordersMap.get(id)!;
      const next = { ...cur, ...patch };
      ordersMap.set(id, next);
      return next;
    },
    async appendOrderEvent(input: AppendMaintenanceEventInput) {
      const row: MaintenanceOrderEventRecord = {
        ...input,
        id: crypto.randomUUID(),
        machineStatusFrom: input.machineStatusFrom ?? null,
        machineStatusTo: input.machineStatusTo ?? null,
      };
      eventsList.push(row);
      return row;
    },
    async listOrderEvents(id) {
      return eventsList.filter((e) => e.maintenanceOrderId === id);
    },
    async tryAcquireObjectAdvisoryLock() {
      return true;
    },
    async tryAcquireObjectSharedAdvisoryLock() {
      return true;
    },
    async createAndAttachDocument(input) {
      const rec = {
        id: crypto.randomUUID(),
        maintenanceOrderId: input.maintenanceOrderId,
        documentId: crypto.randomUUID(),
        documentKind: input.documentKind,
        remarks: input.remarks,
        uploadedByUserId: input.uploadedByUserId,
        uploadedAt: input.uploadedAt,
        fileName: input.originalFilename,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        sha256Checksum: input.sha256Checksum,
        isActive: true,
      };
      docsList.push(rec);
      return rec;
    },
    async listDocumentsByOrderId(orderId) {
      return docsList.filter((d) => d.maintenanceOrderId === orderId);
    },
    async findDocumentWithStorage() {
      return null;
    },
  };

  const machineSvc = createMachineService({
    machineRepo,
    auditService: {
      async record(entry) {
        auditEntries.push(entry);
        return {} as never;
      },
    },
    runInTransaction: async (fn) => fn({} as never),
    now: () => nowRef.value,
  });

  const maintSvc = createMaintenanceService({
    maintRepo,
    machineRepo,
    auditService: {
      async record(entry) {
        auditEntries.push(entry);
        return {} as never;
      },
    },
    docSequenceService: {
      async allocateNextNumber() {
        seqCounter += 1;
        return {
          documentNumber: `MNT-2026-${String(seqCounter).padStart(6, '0')}`,
          sequenceNumber: seqCounter,
          period: '2026',
        };
      },
    },
    notifyService: {
      async createNotification() {
        return {} as never;
      },
    },
    runInTransaction: async (fn) => fn({} as never),
    now: () => nowRef.value,
  });

  return {
    cats,
    machinesMap,
    employeesMap,
    ordersMap,
    docsList,
    auditEntries,
    nowRef,
    orgTzRef,
    userPermsMap,
    machineSvc,
    maintSvc,
  };
}

describe('Phase 12B.1.1 — Maintenance Unit & Service Tests', () => {
  it('computes fixed-calendar PM recurrence cleanly across month-end clamping, leap-year February, year-end rollover, and timezone boundaries', () => {
    assert.equal(computeNominalDateForCycle('2026-01-31', 'MONTHLY', 1, 1), '2026-02-28');
    assert.equal(computeNominalDateForCycle('2026-01-31', 'MONTHLY', 1, 2), '2026-03-31');
    // Leap-year February & multi-year rollover
    assert.equal(computeNominalDateForCycle('2028-01-31', 'MONTHLY', 1, 1), '2028-02-29');
    assert.equal(computeNominalDateForCycle('2028-01-31', 'MONTHLY', 1, 2), '2028-03-31');
    assert.equal(computeNominalDateForCycle('2024-02-29', 'ANNUAL', 1, 1), '2025-02-28');
    assert.equal(computeNominalDateForCycle('2024-02-29', 'ANNUAL', 1, 4), '2028-02-29');
    // December -> January year-end rollover
    assert.equal(computeNominalDateForCycle('2026-12-31', 'MONTHLY', 1, 1), '2027-01-31');
    assert.equal(computeNominalDateForCycle('2026-12-31', 'MONTHLY', 1, 2), '2027-02-28');
    assert.equal(computeNominalDateForCycle('2026-01-15', 'QUARTERLY', 1, 1), '2026-04-15');
    assert.equal(computeNominalDateForCycle('2026-01-15', 'SEMI_ANNUAL', 1, 1), '2026-07-15');
    assert.equal(computeNominalDateForCycle('2026-01-15', 'ANNUAL', 1, 1), '2027-01-15');
    assert.equal(computeNominalDateForCycle('2026-01-01', 'CUSTOM_DAYS', 14, 2), '2026-01-29');

    // Advancing strictly past a nominal date always anchors to anchorDate, not revised due date
    assert.equal(
      computeNextNominalDatePreservingAnchor('2026-01-31', '2026-02-28', 'MONTHLY', 1),
      '2026-03-31',
    );
    // UTC midnight vs positive-offset local date (IST +05:30) and negative-offset local date (America/Detroit)
    assert.equal(getTodayIsoDateInTimezone(new Date('2026-07-01T18:29:59Z'), 'Asia/Kolkata'), '2026-07-01');
    assert.equal(getTodayIsoDateInTimezone(new Date('2026-07-01T19:00:00Z'), 'Asia/Kolkata'), '2026-07-02');
    assert.equal(getTodayIsoDateInTimezone(new Date('2026-07-02T03:30:00Z'), 'America/Detroit'), '2026-07-01');
    // Invalid or blank timezone throws explicitly (zero silent UTC/IST fallback)
    assert.throws(() => getTodayIsoDateInTimezone(new Date('2026-07-01T00:00:00Z'), ''), /not configured/i);
    assert.throws(
      () => getTodayIsoDateInTimezone(new Date('2026-07-01T00:00:00Z'), 'Mars/Olympus'),
      /Unsupported or invalid IANA timezone/i,
    );
  });

  it('aborts schedule generation cleanly on missing or unsupported organization timezone and preserves anchor across year-end postponement', async () => {
    const h = createMemoryMaintHarness();
    const catId = [...h.cats.keys()][0]!;
    const manager = crypto.randomUUID();
    const machine = await h.machineSvc.createMachine(
      { machineCode: 'CNC-TZ-01', machineName: 'Timezone Check Mill', categoryId: catId },
      { userId: manager },
    );
    const plan = await h.maintSvc.createPlan(
      {
        machineId: machine.id,
        planCode: 'PM-YE-01',
        planName: 'Year-End Check',
        maintenanceCategory: 'GENERAL_PM',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-12-31',
        leadTimeDays: 3,
        checklistTemplate: [],
        requiresVerification: false,
      },
      { userId: manager },
    );

    h.orgTzRef.value = null;
    await assert.rejects(
      () => h.maintSvc.generatePmSchedules({}, { userId: manager }),
      /not configured/i,
    );

    h.orgTzRef.value = 'Invalid/Timezone_Name';
    await assert.rejects(
      () => h.maintSvc.generatePmSchedules({}, { userId: manager }),
      /Unsupported or invalid IANA timezone/i,
    );

    h.orgTzRef.value = 'Asia/Kolkata';
    const gen = await h.maintSvc.generatePmSchedules({ asOfDate: '2026-12-29' }, { userId: manager });
    assert.equal(gen.results[0]?.action, 'CREATED');

    // Postpone across calendar year boundary (2026-12-31 -> 2027-01-05) while keeping anchor & nominal intact
    const postponed = await h.maintSvc.postponePlan(
      plan.id,
      { revisedDueDate: '2027-01-05', reason: 'Year-end customer shipment priority' },
      { userId: manager },
    );
    assert.equal(postponed.anchorDate, '2026-12-31');
    assert.equal(postponed.nextNominalDate, '2026-12-31');
    assert.equal(postponed.nextDueDate, '2027-01-05');
  });

  it('enforces PM lead window, postponement nominal anchor preservation, cancelled regeneration, and check-list validation', async () => {
    const h = createMemoryMaintHarness();
    const catId = [...h.cats.keys()][0]!;
    const manager = crypto.randomUUID();
    const tech = crypto.randomUUID();
    const verifier = crypto.randomUUID();

    const machine = await h.machineSvc.createMachine(
      { machineCode: 'CNC-M-01', machineName: 'DMG Mori DMU 50', categoryId: catId },
      { userId: manager },
    );

    const plan = await h.maintSvc.createPlan(
      {
        machineId: machine.id,
        planCode: 'PM-SPINDLE-M1',
        planName: 'Monthly Spindle Inspection',
        maintenanceCategory: 'SPINDLE_SERVICE',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-07-15',
        leadTimeDays: 3,
        checklistTemplate: [
          { stepKey: 'lube_check', label: 'Check spindle lubrication pressure', isRequired: true },
        ],
        requiresVerification: false,
      },
      { userId: manager },
    );

    // Before lead window (2026-07-11 < 2026-07-12) -> nothing generated
    const earlyGen = await h.maintSvc.generatePmSchedules({ asOfDate: '2026-07-11' }, { userId: manager });
    assert.equal(earlyGen.results[0]?.action, 'NOT_YET_IN_LEAD_WINDOW');

    // Inside lead window (2026-07-12) -> generates SCHEDULED ticket
    const gen1 = await h.maintSvc.generatePmSchedules({ asOfDate: '2026-07-12' }, { userId: manager });
    assert.equal(gen1.results[0]?.action, 'CREATED');
    assert.equal(gen1.results[0]?.status, 'SCHEDULED');
    const orderId = gen1.results[0]!.orderId!;

    // Repeat call is strictly idempotent
    const genDup = await h.maintSvc.generatePmSchedules({ asOfDate: '2026-07-12' }, { userId: manager });
    assert.equal(genDup.results[0]?.action, 'ALREADY_EXISTS');

    // Postpone shifts nextDueDate + order.dueDate WITHOUT altering anchorDate or nextNominalDate
    const postponed = await h.maintSvc.postponePlan(
      plan.id,
      { revisedDueDate: '2026-07-22', reason: 'High-priority customer batch in progress' },
      { userId: manager },
    );
    assert.equal(postponed.anchorDate, '2026-07-15');
    assert.equal(postponed.nextNominalDate, '2026-07-15');
    assert.equal(postponed.nextDueDate, '2026-07-22');
    assert.equal(postponed.postponements.length, 1);

    // Cancel occurrence -> regeneration skipped unless regenerateCancelled: true
    await h.maintSvc.cancelOrder(orderId, { reason: 'Wrong date window' }, { userId: manager });
    const skipRegen = await h.maintSvc.generatePmSchedules({ asOfDate: '2026-07-20' }, { userId: manager });
    assert.equal(skipRegen.results[0]?.action, 'SKIPPED_CANCELLED_OCCURRENCE');

    const regen = await h.maintSvc.generatePmSchedules(
      { asOfDate: '2026-07-20', regenerateCancelled: true },
      { userId: manager },
    );
    assert.equal(regen.results[0]?.action, 'CREATED');
    assert.equal(regen.results[0]?.nominalScheduledDate, '2026-07-15');
    const order2Id = regen.results[0]!.orderId!;

    // PM start fails when machine is RUNNING, succeeds when IDLE
    await h.machineSvc.changeMachineStatus(
      machine.id,
      { status: 'RUNNING', reason: 'Production running' },
      { userId: manager },
    );
    await assert.rejects(
      () => h.maintSvc.startOrder(order2Id, {}, { userId: tech }),
      /currently RUNNING/i,
    );

    await h.machineSvc.changeMachineStatus(
      machine.id,
      { status: 'IDLE', reason: 'Stopped between jobs' },
      { userId: manager },
    );
    await h.maintSvc.startOrder(order2Id, {}, { userId: tech });

    // Completing without required checklist step is rejected
    await assert.rejects(
      () => h.maintSvc.completeOrder(order2Id, {}, { userId: tech }),
      /Required checklist step/i,
    );

    // Complete cleanly with checklist checked; machine stays in MAINTENANCE until released
    h.nowRef.value = new Date('2026-07-20T09:30:00Z');
    const completed = await h.maintSvc.completeOrder(
      order2Id,
      {
        checklistExecution: [
          {
            stepKey: 'lube_check',
            label: 'Check spindle lubrication pressure',
            isRequired: true,
            completed: true,
          },
        ],
      },
      { userId: tech },
    );
    assert.equal(completed.status, 'WORK_COMPLETED');
    assert.equal(completed.downtimeMinutes, 27450);
    assert.equal(h.machinesMap.get(machine.id)?.status, 'MAINTENANCE');

    // Plan had requiresVerification=false, so direct release by different user reaches RELEASED & returns machine IDLE
    const released = await h.maintSvc.releaseOrder(
      order2Id,
      { releaseNotes: 'PM verified ok' },
      { userId: verifier },
    );
    assert.equal(released.status, 'RELEASED');
    assert.equal(released.blockingHoldActive, false);
    assert.equal(released.closedAt, null);
    assert.equal(h.machinesMap.get(machine.id)?.status, 'IDLE');
    const advancedPlan = await h.maintSvc.getPlanById(plan.id);
    assert.equal(advancedPlan.nextNominalDate, '2026-08-15');
    assert.equal(advancedPlan.anchorDate, '2026-07-15');

    // Arbitrary reopening from RELEASED is blocked; explicit closure transitions RELEASED -> CLOSED
    await assert.rejects(
      () => h.maintSvc.startOrder(order2Id, {}, { userId: tech }),
      /Cannot start maintenance order from status "RELEASED"/i,
    );
    const closed = await h.maintSvc.closeOrder(
      order2Id,
      { closureNotes: 'Paperwork archived cleanly' },
      { userId: manager },
    );
    assert.equal(closed.status, 'CLOSED');
    assert.equal(closed.closedByUserId, manager);
  });

  it('enforces self-verification/self-release segregation even for SUPER_ADMIN, CRITICAL evidence, and RBAC route guards', async () => {
    const h = createMemoryMaintHarness();
    const catId = [...h.cats.keys()][0]!;
    const superAdminId = crypto.randomUUID();
    const techUserId = crypto.randomUUID();
    const qaUserId = crypto.randomUUID();

    const machine = await h.machineSvc.createMachine(
      { machineCode: 'LASER-01', machineName: 'Bystronic Fiber Laser', categoryId: catId },
      { userId: superAdminId },
    );

    const critOrder = await h.maintSvc.createCorrectiveOrder(
      {
        machineId: machine.id,
        severity: 'CRITICAL',
        title: 'Resonator cooling pump failure',
      },
      { userId: techUserId },
    );
    assert.equal(h.machinesMap.get(machine.id)?.status, 'BREAKDOWN');
    assert.equal(critOrder.blockingHoldActive, true);

    // Hold blocks direct admin status endpoint from returning BREAKDOWN -> IDLE or RUNNING
    await assert.rejects(
      () =>
        h.machineSvc.changeMachineStatus(
          machine.id,
          { status: 'IDLE', reason: 'Attempt bypass' },
          { userId: superAdminId },
        ),
      /active blocking maintenance hold/i,
    );

    await h.maintSvc.startOrder(critOrder.id, {}, { userId: superAdminId });
    await h.maintSvc.completeOrder(critOrder.id, { workNotes: 'Replaced pump seals' }, { userId: superAdminId });

    // Even SUPER_ADMIN cannot self-verify or self-release own completed repair
    await assert.rejects(
      () =>
        h.maintSvc.verifyOrder(
          critOrder.id,
          { verificationNotes: 'Self verify' },
          { userId: superAdminId },
        ),
      /Segregation violation/i,
    );

    // Independent verifier (QUALITY_HEAD) requires VERIFICATION_EVIDENCE (BREAKDOWN_PHOTO/REPAIR_REPORT/self-uploaded rejected)
    const fakeStreamUpload = (filename: string): StreamedUploadResult => ({
      storageProvider: 'local',
      storageKey: `tests/${filename}`,
      originalFilename: filename,
      mimeType: 'application/pdf',
      fileSizeBytes: 512,
      sha256Checksum: 'b'.repeat(64),
    });

    h.userPermsMap.set(superAdminId, rolePerms('SUPER_ADMIN'));
    h.userPermsMap.set(techUserId, rolePerms('MAINTENANCE_TECHNICIAN'));
    h.userPermsMap.set(qaUserId, rolePerms('QUALITY_HEAD'));

    // Technician cannot upload VERIFICATION_EVIDENCE; SUPER_ADMIN completer cannot upload VERIFICATION_EVIDENCE
    await assert.rejects(
      () =>
        h.maintSvc.registerUploadedDocument(
          critOrder.id,
          { documentKind: 'VERIFICATION_EVIDENCE' },
          fakeStreamUpload('tech-verify.pdf'),
          { userId: techUserId },
        ),
      /requires machines\.maintenance\.verify/i,
    );
    await assert.rejects(
      () =>
        h.maintSvc.registerUploadedDocument(
          critOrder.id,
          { documentKind: 'VERIFICATION_EVIDENCE' },
          fakeStreamUpload('self-verify.pdf'),
          { userId: superAdminId },
        ),
      /Segregation violation/i,
    );

    // BREAKDOWN_PHOTO and REPAIR_REPORT alone must NOT satisfy CRITICAL verification
    h.docsList.push({
      id: crypto.randomUUID(),
      maintenanceOrderId: critOrder.id,
      documentId: crypto.randomUUID(),
      documentKind: 'BREAKDOWN_PHOTO',
      remarks: 'Initial leak photo',
      uploadedByUserId: techUserId,
      uploadedAt: new Date(),
      fileName: 'leak.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 1024,
      sha256Checksum: 'c'.repeat(64),
      isActive: true,
    });
    h.docsList.push({
      id: crypto.randomUUID(),
      maintenanceOrderId: critOrder.id,
      documentId: crypto.randomUUID(),
      documentKind: 'REPAIR_REPORT',
      remarks: 'Repair summary',
      uploadedByUserId: superAdminId,
      uploadedAt: new Date(),
      fileName: 'repair.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
      sha256Checksum: 'd'.repeat(64),
      isActive: true,
    });

    await assert.rejects(
      () =>
        h.maintSvc.verifyOrder(
          critOrder.id,
          { verificationNotes: 'Pump pressure verified stable' },
          { userId: qaUserId },
        ),
      /VERIFICATION_EVIDENCE document/i,
    );

    // Attach document evidence -> verification succeeds, then SUPER_ADMIN cannot still self-release
    h.docsList.push({
      id: crypto.randomUUID(),
      maintenanceOrderId: critOrder.id,
      documentId: crypto.randomUUID(),
      documentKind: 'VERIFICATION_EVIDENCE',
      remarks: 'Pressure test log',
      uploadedByUserId: qaUserId,
      uploadedAt: new Date(),
      fileName: 'pump-pressure.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
      sha256Checksum: 'a'.repeat(64),
      isActive: true,
    });

    const verified = await h.maintSvc.verifyOrder(
      critOrder.id,
      { verificationNotes: 'Pump pressure verified within OEM spec' },
      { userId: qaUserId },
    );
    assert.equal(verified.status, 'VERIFIED');

    await assert.rejects(
      () =>
        h.maintSvc.releaseOrder(
          critOrder.id,
          { releaseNotes: 'Self release test' },
          { userId: superAdminId },
        ),
      /Segregation violation/i,
    );

    // Validate RBAC permissions and HTTP route enforcement
    const techUser = buildAuthUser(techUserId, rolePerms('MAINTENANCE_TECHNICIAN'));
    const qaUser = buildAuthUser(qaUserId, rolePerms('QUALITY_HEAD'));
    const operatorUser = buildAuthUser(crypto.randomUUID(), rolePerms('OPERATOR'));

    assert.ok(!techUser.permissions.includes('machines.maintenance.release'));
    assert.ok(!qaUser.permissions.includes('machines.maintenance.release'));
    assert.ok(!operatorUser.permissions.includes('machines.maintenance.manage'));
    assert.ok(operatorUser.permissions.includes('machines.maintenance.report'));

    let activeActor: AuthenticatedUser = qaUser;
    const app = express();
    app.use(express.json());
    const rbac = createRbacMiddleware({
      securityEventRepo: {
        async record() {
          return undefined as never;
        },
      },
    });
    app.use(
      '/api/v1/machines',
      createMachineRoutes({
        authMiddleware: (req, _res, next) => {
          req.user = activeActor;
          req.authSessionId = crypto.randomUUID();
          next();
        },
        csrfMiddleware: (_req, _res, next) => next(),
        permissionMiddleware: rbac.requirePermission,
        anyPermissionMiddleware: rbac.requireAnyPermission,
        controller: createMachineController(h.machineSvc),
        maintController: createMaintenanceController(h.maintSvc),
      }),
    );
    app.use(notFoundMiddleware);
    app.use(errorMiddleware);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const url = `http://127.0.0.1:${addr.port}/api/v1/machines`;

    try {
      // QUALITY_HEAD gets 403 on release endpoint
      const qaRelease = await fetch(`${url}/maintenance-orders/${critOrder.id}/release`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ releaseNotes: 'Attempting QA release' }),
      });
      assert.equal(qaRelease.status, 403);

      // MAINTENANCE_TECHNICIAN gets 403 on release and 403 on plan creation
      activeActor = techUser;
      const techRelease = await fetch(`${url}/maintenance-orders/${critOrder.id}/release`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ releaseNotes: 'Attempting tech release' }),
      });
      assert.equal(techRelease.status, 403);

      const techPlan = await fetch(`${url}/maintenance-plans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(techPlan.status, 403);

      // OPERATOR cannot bypass machines.maintenance.assign via createCorrectiveOrder({ assignedEmployeeId })
      activeActor = operatorUser;
      const opAssignOnCreate = await fetch(`${url}/maintenance-orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          machineId: machine.id,
          severity: 'MEDIUM',
          title: 'Unauthorized assignment attempt on report',
          assignedEmployeeId: crypto.randomUUID(),
        }),
      });
      assert.equal(opAssignOnCreate.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Cannot retire a machine via Machine Master while an open maintenance order / blocking hold exists
    await assert.rejects(
      () =>
        h.machineSvc.changeMachineStatus(
          machine.id,
          { status: 'RETIRED', reason: 'Retire while open order exists' },
          { userId: superAdminId },
        ),
      /open maintenance orders or active blocking maintenance holds/i,
    );

    // Postponing a DUE / OVERDUE PM order into the future resets its status to SCHEDULED
    const overduePlan = await h.maintSvc.createPlan(
      {
        machineId: machine.id,
        planCode: 'PM-POSTPONE-STATUS',
        planName: 'Postpone Status Sync Test',
        maintenanceCategory: 'LUBRICATION',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-07-01',
        leadTimeDays: 5,
        requiresVerification: false,
        checklistTemplate: [],
      },
      { userId: superAdminId },
    );
    h.nowRef.value = new Date('2026-07-02T06:00:00.000Z');
    const genOverdue = await h.maintSvc.generatePmSchedules(
      { planId: overduePlan.id },
      { userId: superAdminId },
    );
    assert.equal(genOverdue.results[0]?.status, 'OVERDUE');
    const overdueOrderId = genOverdue.results[0]!.orderId!;
    await h.maintSvc.postponePlan(
      overduePlan.id,
      { revisedDueDate: '2026-07-04', reason: 'Scheduled tooling changeover' },
      { userId: superAdminId },
    );
    const reloadedAfterPostpone = await h.maintSvc.getOrderById(overdueOrderId);
    assert.equal(reloadedAfterPostpone.status, 'SCHEDULED');
  });
});
