import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { CostingQueuePage } from '@/modules/costing/pages/CostingQueuePage';
import { CostingWorkspacePage } from '@/modules/costing/pages/CostingWorkspacePage';
import { costingService } from '@/modules/costing/services/costing.service';
import type {
  CostingEngineeringInvalidationRecord,
  CostingSheetDetailRecord,
  CostingSheetListItem,
} from '@/modules/costing/types/costing.types';
import { getSafeCostingErrorMessage } from '@/modules/costing/utils/costingApiError';
import { engineeringService } from '@/modules/engineering/services/engineering.service';
import type { DfmItemContextRecord, DfmQueueItemSummary } from '@/modules/engineering/types/engineering.types';
import { RfqDetailPage } from '@/modules/rfqs/pages/RfqDetailPage';
import { rfqsService } from '@/modules/rfqs/services/rfqs.service';
import type { RfqDetailRecord } from '@/modules/rfqs/types/rfqs.types';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const ITEM_ID = '66666666-6666-4666-8666-666666666666';
const DFM_ID = '77777777-7777-4777-8777-777777777777';
const REV_1_ID = '88888888-8888-4888-8888-888888888881';
const SHEET_1_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const SHEET_2_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const INV_1_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

const baseListItem: CostingSheetListItem = {
  id: SHEET_1_ID,
  costingNumber: 'CST-2026-0001',
  versionNumber: 1,
  status: 'DRAFT',
  rfqId: RFQ_ID,
  rfqNumber: 'RFQ-2026-0001',
  rfqStatus: 'COSTING_READY',
  rfqItemId: ITEM_ID,
  lineNumber: 1,
  customerPartNumber: 'PART-ST-101',
  partDescription: 'Stator Core Lamination',
  rfqItemStatus: 'DFM_APPROVED',
  customerId: CUSTOMER_ID,
  customerName: 'Bharat Precision Forgings',
  dfmReviewId: DFM_ID,
  dfmNumber: 'DFM-2026-0001',
  dfmStatus: 'APPROVED',
  drawingRevisionId: REV_1_ID,
  currencyCode: 'INR',
  baseQuantity: '1000.000',
  unitOfMeasure: 'NOS',
  recommendedSellingPricePerUnit: '48.7500',
  totalBatchSellingValue: '48750.0000',
  effectiveMarginPct: '16.6667',
  assignedToUserId: USER_ID,
  assignedToEmail: 'costing@rollamo.in',
  isEngineeringValid: true,
  invalidationCount: 0,
  hasUnacknowledgedInvalidation: false,
  calculatedAt: '2026-03-04T10:00:00.000Z',
  approvedAt: null,
  createdAt: '2026-03-04T09:00:00.000Z',
  updatedAt: '2026-03-04T10:00:00.000Z',
};

const baseInvalidation: CostingEngineeringInvalidationRecord = {
  id: INV_1_ID,
  costingSheetId: SHEET_1_ID,
  rfqItemId: ITEM_ID,
  supersededDfmReviewId: DFM_ID,
  reopenedDfmReviewId: '77777777-7777-4777-8777-777777777778',
  supersededDrawingRevisionId: REV_1_ID,
  newDrawingRevisionId: '88888888-8888-4888-8888-888888888882',
  costingStatusAtInvalidation: 'APPROVED',
  reason: 'Customer issued Rev B hole spacing update',
  invalidatedBy: OTHER_USER_ID,
  invalidatedAt: '2026-03-05T08:00:00.000Z',
  acknowledgedAt: null,
  acknowledgedBy: null,
};

const baseSheetDetail: CostingSheetDetailRecord = {
  id: SHEET_1_ID,
  costingNumber: 'CST-2026-0001',
  rfqId: RFQ_ID,
  rfqItemId: ITEM_ID,
  dfmReviewId: DFM_ID,
  drawingRevisionId: REV_1_ID,
  supersedesCostingId: null,
  versionNumber: 1,
  status: 'DRAFT',
  currencyCode: 'INR',
  exchangeRateToInr: '1.000000',
  baseQuantity: '1000.000',
  unitOfMeasure: 'NOS',
  pricingMethod: 'MARKUP_ON_COST',
  targetMarginOrMarkupPct: '20.0000',
  contingencyPct: '2.0000',
  roundingStep: '0.0100',
  roundingMode: 'HALF_UP',
  validityDays: 30,
  paymentTerms: 'Net 30 Days',
  deliveryTerms: 'Ex-Works Pune',
  leadTimeDays: 28,
  assumptions: 'Based on CRNGO strip coil availability',
  internalNotes: 'Progressive die quote v1',
  engineeringSnapshotJson: {
    dfmReviewId: DFM_ID,
    dfmNumber: 'DFM-2026-0001',
    reviewCycleNumber: 1,
    feasibilityOutcome: 'FEASIBLE',
    riskLevel: 'MEDIUM',
    recommendedMaterial: 'CRNGO M350-50A',
    recommendedProcess: 'Progressive Stamping',
    recommendedToolingType: '6-Stage Progressive Die',
    surfaceTreatment: null,
    machineClass: '110T Mechanical Press',
    cavityCount: 2,
    cycleTimeEstimateSec: '0.60',
    subcontractingRequired: false,
    conditionsSummary: null,
    technicalNotes: null,
    noDrawingWaiverReason: null,
    targetRevisionId: REV_1_ID,
    revisionCode: 'Rev A',
    revisionNumber: 1,
    drawingType: 'PART_2D_PDF',
    documentId: 'doc-1',
    capturedAt: '2026-03-04T09:00:00.000Z',
  },
  formulaVersion: '1.0.0',
  engineVersion: '2F.1.0',
  calculationHash: 'hash-abc-123',
  calculatedAt: '2026-03-04T10:00:00.000Z',
  calculatedBy: USER_ID,
  grossMaterialCostPerUnit: '25.0000',
  scrapRecoveryPerUnit: '3.0000',
  netMaterialCostPerUnit: '22.0000',
  processCostPerUnit: '10.0000',
  setupCostPerUnit: '1.5000',
  subcontractCostPerUnit: '0.0000',
  directLabourCostPerUnit: '2.5000',
  amortizedToolingPerUnit: '2.0000',
  oneTimeToolingTotal: '250000.0000',
  oneTimeChargesTotal: '5000.0000',
  conversionCostPerUnit: '14.0000',
  overheadCostPerUnit: '1.8000',
  totalMfgCostPerUnit: '39.8000',
  contingencyPerUnit: '0.7960',
  costWithContingencyPerUnit: '40.5960',
  recommendedSellingPricePerUnit: '48.7200',
  effectiveMarginPct: '16.6749',
  totalBatchSellingValue: '48720.0000',
  assignedToUserId: USER_ID,
  submittedBy: null,
  submittedAt: null,
  approvedBy: null,
  approvedAt: null,
  approvalNotes: null,
  rejectedBy: null,
  rejectedAt: null,
  rejectionReason: null,
  cancelledBy: null,
  cancelledAt: null,
  cancellationReason: null,
  supersededAt: null,
  revisionReason: null,
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-04T09:00:00.000Z',
  updatedAt: '2026-03-04T10:00:00.000Z',
  rfq: {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-0001',
    status: 'COSTING_READY',
    customerId: CUSTOMER_ID,
    customerName: 'Bharat Precision Forgings',
  },
  rfqItem: {
    id: ITEM_ID,
    lineNumber: 1,
    customerPartNumber: 'PART-ST-101',
    partName: 'Stator Core Lamination',
    description: 'High precision progressive die stamping',
    quantity: '1000.000',
    uom: 'NOS',
    status: 'DFM_APPROVED',
  },
  dfmReview: {
    id: DFM_ID,
    dfmNumber: 'DFM-2026-0001',
    status: 'APPROVED',
    reviewCycleNumber: 1,
    targetRevisionId: REV_1_ID,
  },
  assignedToUser: { id: USER_ID, email: 'costing@rollamo.in' },
  materialItems: [
    {
      id: 'mat-1',
      costingSheetId: SHEET_1_ID,
      lineOrder: 1,
      materialName: 'CRNGO Steel',
      materialGrade: 'M350-50A',
      materialSpec: 'EN 10106',
      materialForm: 'Slit Coil',
      inputBasis: 'GROSS_AND_NET_WEIGHT',
      netWeightKg: '0.1800',
      grossInputWeightKg: '0.2500',
      scrapAllowancePct: null,
      effectiveGrossWeightKg: '0.2500',
      recoverableScrapWeightKg: '0.0700',
      materialRatePerKg: '100.0000',
      scrapRecoveryRatePerKg: '42.8571',
      scrapRecoveryPct: '100.0000',
      grossMaterialCost: '25.0000',
      scrapCredit: '3.0000',
      netMaterialCost: '22.0000',
      notes: null,
      createdAt: '2026-03-04T09:10:00.000Z',
      updatedAt: '2026-03-04T10:00:00.000Z',
    },
  ],
  processOperations: [
    {
      id: 'op-1',
      costingSheetId: SHEET_1_ID,
      operationNumber: 10,
      operationName: 'Progressive Stamping',
      processCategory: 'STAMPING',
      machineClass: '110T Mechanical Press',
      isSubcontracted: false,
      subcontractVendorHint: null,
      subcontractUnitRate: null,
      cycleTimeSec: '0.600',
      cavitiesPerCycle: 2,
      machineRatePerHr: '1200.0000',
      setupTimeMins: '60.00',
      setupLabourRatePerHr: '300.0000',
      batchCapacity: null,
      yieldLossPct: '0.0000',
      labourBasis: 'CYCLE_BASED',
      operatorCount: '1.00',
      directLabourHoursPerUnit: '0.000000',
      labourRatePerHr: '250.0000',
      processCostPerUnit: '10.0000',
      setupCostPerUnit: '1.5000',
      subcontractCostPerUnit: '0.0000',
      directLabourCostPerUnit: '2.5000',
      notes: null,
      createdAt: '2026-03-04T09:15:00.000Z',
      updatedAt: '2026-03-04T10:00:00.000Z',
    },
  ],
  toolingAndCharges: [
    {
      id: 'chg-1',
      costingSheetId: SHEET_1_ID,
      lineOrder: 1,
      chargeDomain: 'TOOLING',
      description: '6-Stage Carbide Progressive Die',
      allocationType: 'ONE_TIME',
      amount: '250000.0000',
      percentageValue: null,
      amortizationQuantity: null,
      expectedToolLifeQty: null,
      batchSize: null,
      amortizedOrUnitAmount: '0.0000',
      oneTimeAmount: '250000.0000',
      notes: null,
      createdAt: '2026-03-04T09:20:00.000Z',
      updatedAt: '2026-03-04T10:00:00.000Z',
    },
  ],
  quantityBreaks: [
    {
      id: 'qb-1',
      costingSheetId: SHEET_1_ID,
      tierOrder: 1,
      minQty: '1000.000',
      maxQty: '4999.000',
      referenceQty: '1000.000',
      isPrimaryRfqTier: true,
      pricingMethodOverride: null,
      targetMarginOrMarkupPctOverride: null,
      netMaterialCostPerUnit: '22.0000',
      conversionCostPerUnit: '14.0000',
      setupCostPerUnit: '1.5000',
      overheadCostPerUnit: '1.8000',
      totalMfgCostPerUnit: '39.8000',
      costWithContingencyPerUnit: '40.5960',
      sellingPricePerUnit: '48.7200',
      effectiveMarginPct: '16.6749',
      totalTierReferenceValue: '48720.0000',
      createdAt: '2026-03-04T09:25:00.000Z',
      updatedAt: '2026-03-04T10:00:00.000Z',
    },
  ],
  engineeringInvalidations: [],
  isEngineeringValid: true,
  hasUnacknowledgedInvalidation: false,
  isCalculationFresh: true,
};

const baseEngContext: DfmItemContextRecord = {
  rfq: {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-0001',
    status: 'COSTING_READY',
    rfqDate: '2026-03-02T00:00:00.000Z',
    submissionDeadline: '2026-03-15T00:00:00.000Z',
    customerId: CUSTOMER_ID,
    customerCode: 'CUST-001',
    customerName: 'Bharat Precision Forgings',
  },
  item: {
    id: ITEM_ID,
    rfqId: RFQ_ID,
    lineNumber: 1,
    customerPartNumber: 'PART-ST-101',
    partName: 'Stator Core Lamination',
    description: 'High precision progressive die stamping',
    materialSpec: 'CRNGO M350-50A',
    quantity: '1000.000',
    uom: 'NOS',
    targetPrice: '52.0000',
    toolingType: 'Progressive Tool',
    technicalNotes: null,
    status: 'DFM_APPROVED',
  },
  revisions: [],
  activeReview: null,
  reviews: [],
};

const baseRfqDetail: RfqDetailRecord = {
  id: RFQ_ID,
  rfqNumber: 'RFQ-2026-0001',
  customerRfqRef: null,
  customerId: CUSTOMER_ID,
  enquiryId: null,
  contactId: null,
  rfqDate: '2026-03-02T00:00:00.000Z',
  submissionDeadline: '2026-03-15T00:00:00.000Z',
  status: 'COSTING_READY',
  assignedToUserId: USER_ID,
  commercialTerms: null,
  deliveryExpectations: null,
  currency: 'INR',
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-02T09:00:00.000Z',
  updatedAt: '2026-03-04T10:00:00.000Z',
  customer: {
    id: CUSTOMER_ID,
    customerCode: 'CUST-001',
    name: 'Bharat Precision Forgings',
    currency: 'INR',
    isActive: true,
  },
  contact: null,
  enquiry: null,
  assignedTo: { id: USER_ID, email: 'sales@rollamo.in' },
  items: [
    {
      id: ITEM_ID,
      rfqId: RFQ_ID,
      lineNumber: 1,
      customerPartNumber: 'PART-ST-101',
      partName: 'Stator Core Lamination',
      description: 'High precision progressive die stamping',
      materialSpec: 'CRNGO M350-50A',
      quantity: '1000.000',
      uom: 'NOS',
      targetPrice: '52.0000',
      toolingType: 'Progressive Tool',
      technicalNotes: null,
      status: 'DFM_APPROVED',
      createdAt: '2026-03-02T09:00:00.000Z',
      updatedAt: '2026-03-04T10:00:00.000Z',
    },
  ],
};

function makeAuthUser(permissions: string[], id = USER_ID): AuthenticatedUser {
  return {
    id,
    email: 'costing@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-costing', code: 'COSTING', name: 'Costing' }],
    permissions,
  };
}

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  );
}

describe('Costing Management Frontend (Phase 2L)', () => {
  let container: HTMLDivElement;
  let root: Root;

  function renderWithRouter(ui: React.ReactNode, initialEntries: string[] = ['/']) {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  async function flush() {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.getState().setAuthenticated(
      makeAuthUser([
        'costing.sheets.read',
        'costing.sheets.create',
        'costing.sheets.update',
        'costing.sheets.assign',
        'costing.sheets.approve',
        'engineering.dfm.read',
        'rfqs.records.read',
        'crm.customers.read',
      ]),
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('registers Costing navigation entry and blocks unauthorized routes', async () => {
    const costingNav = MODULE_NAVIGATION.find((n) => n.id === 'costing');
    expect(costingNav).toBeDefined();
    expect(costingNav?.path).toBe(ROUTES.COSTING_QUEUE);
    expect(costingNav?.permission).toBe('costing.sheets.read');

    useAuthStore.getState().setAuthenticated(makeAuthUser(['rfqs.records.read']));
    renderWithRouter(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="costing.sheets.read" />}>
          <Route path={ROUTES.COSTING_QUEUE} element={<div>Costing Queue Page</div>} />
          <Route path={ROUTES.COSTING_ITEM_WORKSPACE} element={<div>Costing Workspace Page</div>} />
        </Route>
      </Routes>,
      [ROUTES.COSTING_QUEUE],
    );
    await flush();
    expect(container.textContent).toContain('Access Denied');
  });

  it('renders CostingQueuePage with backend pagination, filters, ready items tab, empty, and error states', async () => {
    let listCall = 0;
    vi.spyOn(costingService, 'listCostingSheets').mockImplementation(async () => {
      listCall += 1;
      if (listCall === 1) {
        return {
          items: [baseListItem],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        };
      }
      if (listCall === 2) {
        return {
          items: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        };
      }
      throw new NormalizedApiError(500, 'INTERNAL_ERROR', 'Costing DB down');
    });

    const readyRow: DfmQueueItemSummary = {
      rfqItemId: ITEM_ID,
      rfqId: RFQ_ID,
      rfqNumber: 'RFQ-2026-0001',
      rfqStatus: 'COSTING_READY',
      rfqDate: '2026-03-02T00:00:00.000Z',
      submissionDeadline: '2026-03-15T00:00:00.000Z',
      customer: { id: CUSTOMER_ID, customerCode: 'CUST-001', name: 'Bharat Precision Forgings' },
      lineNumber: 1,
      customerPartNumber: 'PART-ST-101',
      partName: 'Stator Core Lamination',
      materialSpec: 'CRNGO M350-50A',
      quantity: '1000.000',
      uom: 'NOS',
      toolingType: 'Progressive Tool',
      itemStatus: 'DFM_APPROVED',
      activeRevisionCount: 1,
      activeReview: null,
      latestApprovedReview: {
        id: DFM_ID,
        dfmNumber: 'DFM-2026-0001',
        reviewCycleNumber: 1,
        approvedAt: '2026-03-04T08:00:00.000Z',
      },
    };
    vi.spyOn(engineeringService, 'listQueue').mockResolvedValue({
      data: [readyRow],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    renderWithRouter(<CostingQueuePage />);
    await flush();

    expect(container.textContent).toContain('CST-2026-0001');
    expect(container.textContent).toContain('INR 48.7500');
    expect(container.textContent).toContain('DFM-Approved Ready Items (1)');

    // Ready tab navigation
    act(() => {
      findButton(container, 'DFM-Approved Ready Items')?.click();
    });
    await flush();
    expect(container.textContent).toContain('Open Costing Workspace');

    // Back to Costing Sheets tab & trigger empty state via checkbox
    act(() => {
      findButton(container, 'Costing Sheets')?.click();
    });
    await flush();

    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    act(() => {
      (checkboxes[0] as HTMLInputElement).click();
    });
    await flush();
    expect(container.textContent).toContain('No costing sheets found');

    // Refresh triggers server error & Retry state
    act(() => {
      findButton(container, 'Refresh')?.click();
    });
    await flush();
    expect(container.textContent).toContain('A server error occurred while processing the costing request');
    expect(findButton(container, 'Retry')).toBeTruthy();
  });

  it('supports initial costing creation from DFM_APPROVED baseline and preserves header edits on 409', async () => {
    let sheetCreated = false;
    vi.spyOn(costingService, 'listRfqItemSheets').mockImplementation(async () =>
      sheetCreated ? [baseListItem] : [],
    );
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue(baseEngContext);
    const createSpy = vi.spyOn(costingService, 'createCostingSheet').mockImplementation(async () => {
      sheetCreated = true;
      return baseSheetDetail;
    });
    const updateHeaderSpy = vi
      .spyOn(costingService, 'updateCostingSheetHeader')
      .mockRejectedValueOnce(new NormalizedApiError(409, 'CONFLICT', 'Header modified concurrently'));

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.COSTING_ITEM_WORKSPACE} element={<CostingWorkspacePage />} />
      </Routes>,
      [ROUTES.costingItemWorkspace(ITEM_ID)],
    );
    await flush();

    expect(container.textContent).toContain('No costing sheets exist');
    act(() => {
      findButton(container, 'Create Costing Sheet')?.click();
    });
    await flush();

    // Verify client validation for GROSS_MARGIN_ON_PRICE >= 100
    const pricingSelect = container.querySelector('div[role="dialog"] select') as HTMLSelectElement;
    const pctInput = container.querySelector(
      'div[role="dialog"] input[name="targetMarginOrMarkupPct"]',
    ) as HTMLInputElement;
    act(() => {
      setInputValue(pricingSelect, 'GROSS_MARGIN_ON_PRICE');
      setInputValue(pctInput, '100');
    });
    act(() => {
      findButton(container, 'Create Draft Costing')?.click();
    });
    await flush();
    expect(container.textContent).toContain('strictly less than 100');
    expect(createSpy).not.toHaveBeenCalled();

    // Valid creation sends string decimal payload
    act(() => {
      setInputValue(pricingSelect, 'MARKUP_ON_COST');
      setInputValue(pctInput, '22.5000');
    });
    act(() => {
      findButton(container, 'Create Draft Costing')?.click();
    });
    await flush();

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][1].targetMarginOrMarkupPct).toBe('22.5000');

    // Switch to Parameters tab & trigger 409 conflict while preserving edited input
    act(() => {
      findButton(container, 'Parameters')?.click();
    });
    await flush();

    const marginInput = container.querySelector(
      'input[name="targetMarginOrMarkupPct"]',
    ) as HTMLInputElement;
    act(() => {
      setInputValue(marginInput, '28.0000');
    });
    act(() => {
      findButton(container, 'Save Parameters')?.click();
    });
    await flush();

    expect(updateHeaderSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Header modified concurrently');
    expect(marginInput.value).toBe('28.0000');
  });

  it('manages Materials, Operations, Tooling Charges, Quantity Breaks, and authoritative Calculate breakdown', async () => {
    vi.spyOn(costingService, 'listRfqItemSheets').mockResolvedValue([baseListItem]);
    vi.spyOn(costingService, 'getCostingSheet').mockResolvedValue(baseSheetDetail);
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue(baseEngContext);

    const addMatSpy = vi.spyOn(costingService, 'addMaterialItem').mockResolvedValue(baseSheetDetail);
    const addOpSpy = vi.spyOn(costingService, 'addProcessOperation').mockResolvedValue(baseSheetDetail);
    const addChargeSpy = vi.spyOn(costingService, 'addToolingOrCharge').mockResolvedValue(baseSheetDetail);
    const addQbSpy = vi.spyOn(costingService, 'addQuantityBreak').mockResolvedValue(baseSheetDetail);
    const calcSpy = vi.spyOn(costingService, 'calculateCostingSheet').mockResolvedValue(baseSheetDetail);

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.COSTING_ITEM_WORKSPACE} element={<CostingWorkspacePage />} />
      </Routes>,
      [ROUTES.costingItemWorkspace(ITEM_ID)],
    );
    await flush();

    // Overview verifies distinct one-time totals & calculated price
    expect(container.textContent).toContain('INR 250000.0000');
    expect(container.textContent).toContain('INR 48.7200');
    expect(container.textContent).toContain('hash-abc-123');

    act(() => {
      findButton(container, 'Calculate')?.click();
    });
    await flush();
    expect(calcSpy).toHaveBeenCalledWith(SHEET_1_ID);

    // Materials tab -> add material
    act(() => {
      findButton(container, 'Materials (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Add Material')?.click();
    });
    await flush();

    act(() => {
      setInputValue(
        container.querySelector('input[name="materialName"]') as HTMLInputElement,
        'Brass Strip',
      );
      setInputValue(
        container.querySelector('input[name="materialGrade"]') as HTMLInputElement,
        'CuZn30',
      );
      setInputValue(
        container.querySelector('input[name="netWeightKg"]') as HTMLInputElement,
        '0.1000',
      );
      setInputValue(
        container.querySelector('input[name="grossInputWeightKg"]') as HTMLInputElement,
        '0.1400',
      );
      setInputValue(
        container.querySelector('input[name="materialRatePerKg"]') as HTMLInputElement,
        '650.0000',
      );
    });
    act(() => {
      findButton(container, 'Add Material')?.click();
    });
    // Wait a tick for dialog button lookup cleanly
    await flush();
    const dialogAddMatBtn = findButton(
      container.querySelector('div[role="dialog"]') as HTMLElement,
      'Add Material',
    );
    act(() => {
      dialogAddMatBtn?.click();
    });
    await flush();
    expect(addMatSpy).toHaveBeenCalledWith(
      SHEET_1_ID,
      expect.objectContaining({
        materialName: 'Brass Strip',
        inputBasis: 'GROSS_AND_NET_WEIGHT',
        grossInputWeightKg: '0.1400',
      }),
    );

    // Operations tab -> add subcontracted operation enforces zeroed internal fields
    act(() => {
      findButton(container, 'Operations (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Add Operation')?.click();
    });
    await flush();
    act(() => {
      setInputValue(
        container.querySelector('input[name="operationName"]') as HTMLInputElement,
        'Zinc Plating',
      );
      (
        container.querySelector('div[role="dialog"] input[name="isSubcontracted"]') as HTMLInputElement
      ).click();
    });
    await flush();
    act(() => {
      setInputValue(
        container.querySelector('input[name="subcontractUnitRate"]') as HTMLInputElement,
        '4.2500',
      );
    });
    act(() => {
      findButton(container.querySelector('div[role="dialog"]') as HTMLElement, 'Add Operation')?.click();
    });
    await flush();
    expect(addOpSpy).toHaveBeenCalledWith(
      SHEET_1_ID,
      expect.objectContaining({
        operationName: 'Zinc Plating',
        isSubcontracted: true,
        subcontractUnitRate: '4.2500',
        cycleTimeSec: '0.000',
      }),
    );

    // Tooling & Charges tab -> percentage on TOOLING domain is rejected client-side before API
    act(() => {
      findButton(container, 'Tooling & Charges (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Add Charge')?.click();
    });
    await flush();
    act(() => {
      setInputValue(
        container.querySelector('input[name="description"]') as HTMLInputElement,
        'Overhead Charge',
      );
      setInputValue(
        container.querySelector('select[name="allocationType"]') as HTMLSelectElement,
        'PERCENT_OF_MFG_COST',
      );
    });
    await flush();
    act(() => {
      setInputValue(
        container.querySelector('input[name="percentageValue"]') as HTMLInputElement,
        '8.0000',
      );
    });
    act(() => {
      findButton(container.querySelector('div[role="dialog"]') as HTMLElement, 'Add Charge')?.click();
    });
    await flush();
    expect(container.textContent).toContain('cannot be used on tooling domain TOOLING');
    expect(addChargeSpy).not.toHaveBeenCalled();

    act(() => {
      setInputValue(
        container.querySelector('select[name="chargeDomain"]') as HTMLSelectElement,
        'FACTORY_OVERHEAD',
      );
    });
    act(() => {
      findButton(container.querySelector('div[role="dialog"]') as HTMLElement, 'Add Charge')?.click();
    });
    await flush();
    expect(addChargeSpy).toHaveBeenCalledWith(
      SHEET_1_ID,
      expect.objectContaining({
        chargeDomain: 'FACTORY_OVERHEAD',
        allocationType: 'PERCENT_OF_MFG_COST',
        amount: '0.0000',
        percentageValue: '8.0000',
      }),
    );

    // Quantity Breaks tab -> add valid tier
    act(() => {
      findButton(container, 'Qty Breaks (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Add Quantity Break')?.click();
    });
    await flush();
    act(() => {
      setInputValue(container.querySelector('input[name="minQty"]') as HTMLInputElement, '5000.000');
      setInputValue(
        container.querySelector('input[name="referenceQty"]') as HTMLInputElement,
        '10000.000',
      );
    });
    act(() => {
      findButton(container.querySelector('div[role="dialog"]') as HTMLElement, 'Add Tier')?.click();
    });
    await flush();
    expect(addQbSpy).toHaveBeenCalledWith(
      SHEET_1_ID,
      expect.objectContaining({
        minQty: '5000.000',
        referenceQty: '10000.000',
        maxQty: null,
      }),
    );
  });

  it('enforces self-approval segregation, locks approved snapshots, handles engineering invalidation acknowledgement, and revises sheets', async () => {
    const submittedSheet: CostingSheetDetailRecord = {
      ...baseSheetDetail,
      status: 'SUBMITTED_FOR_APPROVAL',
      submittedBy: USER_ID,
      submittedAt: '2026-03-04T11:00:00.000Z',
    };
    const invalidatedApprovedSheet: CostingSheetDetailRecord = {
      ...submittedSheet,
      status: 'APPROVED',
      approvedBy: OTHER_USER_ID,
      approvedAt: '2026-03-04T12:00:00.000Z',
      engineeringInvalidations: [baseInvalidation],
      isEngineeringValid: false,
      hasUnacknowledgedInvalidation: true,
    };

    let sheetPhase: 'submitted' | 'approved' = 'submitted';
    vi.spyOn(costingService, 'listRfqItemSheets').mockImplementation(async () => [
      sheetPhase === 'submitted'
        ? { ...baseListItem, status: 'SUBMITTED_FOR_APPROVAL' }
        : {
            ...baseListItem,
            status: 'APPROVED',
            isEngineeringValid: false,
            hasUnacknowledgedInvalidation: true,
          },
    ]);
    const getSheetSpy = vi
      .spyOn(costingService, 'getCostingSheet')
      .mockImplementation(async () =>
        sheetPhase === 'submitted' ? submittedSheet : invalidatedApprovedSheet,
      );
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue(baseEngContext);

    const approveSpy = vi
      .spyOn(costingService, 'approveCostingSheet')
      .mockRejectedValueOnce(
        new NormalizedApiError(
          403,
          'FORBIDDEN',
          'Submitter cannot approve their own costing sheet',
        ),
      );
    const ackSpy = vi
      .spyOn(costingService, 'acknowledgeInvalidation')
      .mockResolvedValue({ ...baseInvalidation, acknowledgedAt: '2026-03-05T09:00:00.000Z' });
    const reviseSpy = vi.spyOn(costingService, 'reviseCostingSheet').mockResolvedValue({
      ...baseSheetDetail,
      id: SHEET_2_ID,
      costingNumber: 'CST-2026-0002',
      versionNumber: 2,
      supersedesCostingId: SHEET_1_ID,
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.COSTING_ITEM_WORKSPACE} element={<CostingWorkspacePage />} />
      </Routes>,
      [ROUTES.costingItemWorkspace(ITEM_ID)],
    );
    await flush();

    // Approve button enforces self-approval check via 403 display
    act(() => {
      findButton(container, 'Approve Costing')?.click();
    });
    await flush();
    expect(container.textContent).toContain('You submitted this costing sheet');
    act(() => {
      findButton(container.querySelector('div[role="dialog"]') as HTMLElement, 'Approve Costing')?.click();
    });
    await flush();
    expect(approveSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('Submitter cannot approve their own costing sheet');

    act(() => {
      findButton(container, 'Cancel')?.click();
    });
    await flush();

    // Refresh loads APPROVED + Engineering Invalidated snapshot
    sheetPhase = 'approved';
    act(() => {
      findButton(container, 'Refresh')?.click();
    });
    await flush();
    expect(getSheetSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('Engineering Baseline Invalidated');

    // Locked Materials tab hides mutation buttons
    act(() => {
      findButton(container, 'Materials (1)')?.click();
    });
    await flush();
    expect(findButton(container, 'Add Material')).toBeUndefined();

    // Snapshot & History tab acknowledges invalidation
    act(() => {
      findButton(container, 'Snapshots & History (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Acknowledge')?.click();
    });
    await flush();
    expect(ackSpy).toHaveBeenCalledWith(SHEET_1_ID, INV_1_ID);

    // Revise Sheet creates v2 copying children
    act(() => {
      findButton(container, 'Revise Sheet')?.click();
    });
    await flush();
    const reviseReason = container.querySelector('#revise-costing-reason') as HTMLTextAreaElement;
    act(() => {
      setInputValue(reviseReason, 'Re-estimated after DFM Rev B');
    });
    act(() => {
      findButton(
        container.querySelector('div[role="dialog"]') as HTMLElement,
        'Create Draft Revision',
      )?.click();
    });
    await flush();
    expect(reviseSpy).toHaveBeenCalledWith(SHEET_1_ID, {
      reason: 'Re-estimated after DFM Rev B',
      copyChildren: true,
      assignedToUserId: USER_ID,
    });
  });

  it('surfaces Open Costing navigation links inside RfqDetailPage when permitted and hides when denied', async () => {
    vi.spyOn(rfqsService, 'getRfq').mockResolvedValue(baseRfqDetail);
    vi.spyOn(rfqsService, 'getCostingSummary').mockResolvedValue({
      rfq: {
        id: RFQ_ID,
        rfqNumber: 'RFQ-2026-0001',
        status: 'COSTING_READY',
        customerId: CUSTOMER_ID,
        customerName: 'Bharat Precision Forgings',
      },
      totals: {
        activeItemsCount: 1,
        dfmApprovedItemsCount: 1,
        costedItemsCount: 0,
        validApprovedCostingsCount: 0,
        staleApprovedCostingsCount: 0,
        inFlightWorkingCostingsCount: 1,
        readyForQuotation: false,
      },
      items: [
        {
          rfqItemId: ITEM_ID,
          lineNumber: 1,
          customerPartNumber: 'PART-ST-101',
          partName: 'Stator Core Lamination',
          quantity: '1000.000',
          uom: 'NOS',
          itemStatus: 'DFM_APPROVED',
          approvedCosting: null,
        },
      ],
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.RFQ_DETAIL} element={<RfqDetailPage />} />
      </Routes>,
      [ROUTES.rfqDetail(RFQ_ID)],
    );
    await flush();

    act(() => {
      findButton(container, 'RFQ Items (1)')?.click();
    });
    await flush();
    expect(container.textContent).toContain('Open Costing');

    useAuthStore.getState().setAuthenticated(makeAuthUser(['rfqs.records.read']));
    renderWithRouter(
      <Routes>
        <Route path={ROUTES.RFQ_DETAIL} element={<RfqDetailPage />} />
      </Routes>,
      [ROUTES.rfqDetail(RFQ_ID)],
    );
    await flush();
    act(() => {
      findButton(container, 'RFQ Items (1)')?.click();
    });
    await flush();
    expect(container.textContent).not.toContain('Open Costing');
  });

  it('normalizes costing API error messages accurately across status codes', () => {
    expect(getSafeCostingErrorMessage(new NormalizedApiError(401, 'UNAUTH', 'Expired'))).toContain(
      'session has expired',
    );
    expect(
      getSafeCostingErrorMessage(new NormalizedApiError(403, 'FORBIDDEN', 'Self-approval blocked')),
    ).toBe('Self-approval blocked');
    expect(
      getSafeCostingErrorMessage(new NormalizedApiError(409, 'CONFLICT', 'Invalidated baseline')),
    ).toBe('Invalidated baseline');
    expect(
      getSafeCostingErrorMessage(
        new NormalizedApiError(422, 'VALIDATION', 'Invalid fields', {
          fieldErrors: { netWeightKg: ['Weight must be > 0'] },
        }),
      ),
    ).toBe('Weight must be > 0');
    expect(getSafeCostingErrorMessage(new NormalizedApiError(500, 'ERR', 'Boom'))).toContain(
      'server error occurred',
    );
  });
});
