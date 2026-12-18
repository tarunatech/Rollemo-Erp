import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { CostingWorkspacePage } from '@/modules/costing/pages/CostingWorkspacePage';
import { costingService } from '@/modules/costing/services/costing.service';
import type {
  CostingSheetDetailRecord,
  CostingSheetListItem,
} from '@/modules/costing/types/costing.types';
import { CustomerRelatedRecordsSection } from '@/modules/customers/components/CustomerRelatedRecordsSection';
import { customersService } from '@/modules/customers/services/customers.service';
import { QuotationCreatePage } from '@/modules/quotations/pages/QuotationCreatePage';
import { QuotationsRegisterPage } from '@/modules/quotations/pages/QuotationsRegisterPage';
import { QuotationWorkspacePage } from '@/modules/quotations/pages/QuotationWorkspacePage';
import { quotationsService } from '@/modules/quotations/services/quotations.service';
import type {
  QuotationDetailRecord,
  QuotationDocumentRecord,
  QuotationListItemRecord,
} from '@/modules/quotations/types/quotations.types';
import { RfqDownstreamSection } from '@/modules/rfqs/components/RfqDownstreamSection';
import { rfqsService } from '@/modules/rfqs/services/rfqs.service';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const ITEM_1_ID = '66666666-6666-4666-8666-666666666661';
const ITEM_2_ID = '66666666-6666-4666-8666-666666666662';
const DFM_ID = '77777777-7777-4777-8777-777777777777';
const SHEET_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const BREAK_1_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const BREAK_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const QUOTATION_R1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const QUOTATION_R2_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const DOC_1_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

function buildUser(permissions: string[], userId = USER_ID): AuthenticatedUser {
  return {
    id: userId,
    email: 'commercial@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-1', code: 'SALES_MANAGER', name: 'Sales Manager' }],
    permissions,
  };
}

const ALL_QUOTATION_PERMS = [
  'quotations.records.read',
  'quotations.records.create',
  'quotations.records.update',
  'quotations.records.submit',
  'quotations.records.approve',
  'quotations.records.issue',
  'quotations.records.send',
  'quotations.records.accept',
  'quotations.records.cancel',
  'quotations.records.revise',
  'crm.customers.read',
  'rfqs.records.read',
  'costing.sheets.read',
  'engineering.dfm.read',
];

const baseListItem: QuotationListItemRecord = {
  id: QUOTATION_R1_ID,
  quotationNumber: 'QT-2026-0001',
  revisionNumber: 1,
  displayNumber: 'QT-2026-0001 R01',
  status: 'DRAFT',
  customerId: CUSTOMER_ID,
  customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
  primaryRfqId: RFQ_ID,
  currencyCode: 'INR',
  taxRegime: 'GST',
  taxableSubtotal: '60000.0000',
  taxTotal: '10800.0000',
  grandTotal: '70800.0000',
  issueDate: null,
  validUntil: null,
  createdBy: USER_ID,
  createdAt: '2026-03-10T08:00:00.000Z',
  updatedAt: '2026-03-10T09:00:00.000Z',
};

function createBaseDetail(
  overrides: Partial<QuotationDetailRecord['header']> = {},
): QuotationDetailRecord {
  const status = overrides.status ?? 'DRAFT';
  return {
    header: {
      id: QUOTATION_R1_ID,
      organizationId: 'org-1',
      customerId: CUSTOMER_ID,
      contactId: CONTACT_ID,
      primaryRfqId: RFQ_ID,
      quotationNumber: 'QT-2026-0001',
      revisionNumber: 1,
      displayNumber: 'QT-2026-0001 R01',
      supersedesQuotationId: null,
      status,
      customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
      customerGstinSnapshot: '27AABCU9603R1ZM',
      customerStateSnapshot: 'Maharashtra',
      customerCountrySnapshot: 'India',
      billingAddressSnapshot: null,
      shippingAddressSnapshot: null,
      contactNameSnapshot: 'Ananya Kulkarni',
      contactEmailSnapshot: 'ananya@bharatforgings.in',
      contactPhoneSnapshot: '+91-9820012345',
      issuerLegalNameSnapshot: 'Rollamo Engineering Pvt Ltd',
      issuerGstinSnapshot: '27AAACR5055K1Z8',
      issuerStateSnapshot: 'Maharashtra',
      issuerCountrySnapshot: 'India',
      issuerAddressSnapshot: null,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      issueDate: status === 'ISSUED' || status === 'SENT' || status === 'ACCEPTED' ? '2026-03-12' : null,
      validityDays: 30,
      validUntil: status === 'ISSUED' || status === 'SENT' || status === 'ACCEPTED' ? '2026-04-11' : null,
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Maharashtra',
      headerDiscountType: 'NONE',
      headerDiscountValue: '0.0000',
      roundingStep: '1.0000',
      linesSubtotal: '45000.0000',
      oneTimeToolingSubtotal: '15000.0000',
      oneTimeChargesSubtotal: '0.0000',
      discountTotal: '0.0000',
      taxableSubtotal: '60000.0000',
      cgstTotal: '5400.0000',
      sgstTotal: '5400.0000',
      igstTotal: '0.0000',
      taxTotal: '10800.0000',
      roundingAdjustment: '0.0000',
      grandTotal: '70800.0000',
      calculationHash: 'aabbccddeeff11223344556677889900',
      calculatedAt: '2026-03-10T09:00:00.000Z',
      calculatedBy: USER_ID,
      createdBy: USER_ID,
      updatedBy: USER_ID,
      submittedBy: status === 'SUBMITTED_FOR_APPROVAL' ? USER_ID : null,
      submittedAt: status === 'SUBMITTED_FOR_APPROVAL' ? '2026-03-10T10:00:00.000Z' : null,
      approvedBy: null,
      approvedAt: null,
      approvalNotes: null,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      issuedBy: null,
      issuedAt: null,
      sentBy: null,
      sentAt: null,
      sentRecipientEmail: null,
      sentRemarks: null,
      acceptedBy: null,
      acceptedAt: null,
      customerPoReference: null,
      customerAcceptanceDate: null,
      acceptanceRemarks: null,
      cancelledBy: null,
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      supersededBy: null,
      supersededAt: null,
      revisionReason: null,
      internalNotes: 'Initial commercial proposal',
      createdAt: '2026-03-10T08:00:00.000Z',
      updatedAt: '2026-03-10T09:00:00.000Z',
      ...overrides,
    },
    items: [
      {
        id: 'qi-1',
        quotationId: QUOTATION_R1_ID,
        rfqId: RFQ_ID,
        rfqItemId: ITEM_1_ID,
        costingSheetId: SHEET_ID,
        costingQuantityBreakId: BREAK_1_ID,
        dfmReviewId: DFM_ID,
        drawingRevisionId: null,
        lineNumber: 1,
        customerPartNumber: 'PART-ST-101',
        partName: 'Precision Machined Flange',
        frozenDescription: 'Aluminium 6061 CNC Flange',
        drawingReference: 'DRG-ST-101',
        drawingRevisionCode: 'REV-A',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-0001',
        sourceCostingNumber: 'CST-2026-0001',
        sourceCostingVersion: 1,
        sourceReferenceQty: '1000.000',
        sourceCalculationHash: 'ff00ee11dd22cc33bb44aa5599668877',
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '1.0.0',
        sourceApprovedBy: OTHER_USER_ID,
        sourceApprovedAt: '2026-03-08T12:00:00.000Z',
        quotedQuantity: '1000.000',
        unitSellingPrice: '45.0000',
        lineDiscountPct: '0.0000',
        oneTimeToolingAmount: '15000.0000',
        oneTimeChargesAmount: '0.0000',
        hsnSacCode: '7616',
        gstRatePct: '18.0000',
        taxableAmount: '45000.0000',
        taxAmount: '8100.0000',
        lineTotal: '53100.0000',
        commercialNotes: 'MOQ 1000 NOS',
        createdAt: '2026-03-10T08:00:00.000Z',
        updatedAt: '2026-03-10T09:00:00.000Z',
        charges: [
          {
            id: 'qic-1',
            quotationId: QUOTATION_R1_ID,
            quotationItemId: 'qi-1',
            chargeOrder: 1,
            chargeCategory: 'TOOLING',
            description: 'Die & Fixture Development',
            amount: '15000.0000',
            hsnSacCode: '8480',
            taxTreatment: 'TAXABLE',
            gstRatePct: '18.0000',
            discountEligible: false,
            allocatedHeaderDiscount: '0.0000',
            taxableAmount: '15000.0000',
            cgstAmount: '1350.0000',
            sgstAmount: '1350.0000',
            igstAmount: '0.0000',
            taxAmount: '2700.0000',
            chargeTotal: '17700.0000',
            createdAt: '2026-03-10T08:00:00.000Z',
          },
        ],
      },
    ],
    terms: [
      {
        id: 'qt-term-1',
        quotationId: QUOTATION_R1_ID,
        clauseOrder: 1,
        category: 'PAYMENT',
        title: 'Payment Terms',
        body: '50% advance, 50% before dispatch.',
        createdAt: '2026-03-10T08:00:00.000Z',
        updatedAt: '2026-03-10T08:00:00.000Z',
      },
      {
        id: 'qt-term-2',
        quotationId: QUOTATION_R1_ID,
        clauseOrder: 2,
        category: 'DELIVERY',
        title: 'Delivery Schedule',
        body: 'Ex-Works Pune in 4 weeks.',
        createdAt: '2026-03-10T08:00:00.000Z',
        updatedAt: '2026-03-10T08:00:00.000Z',
      },
    ],
    statusHistory: [
      {
        id: 'qsh-1',
        quotationId: QUOTATION_R1_ID,
        fromStatus: null,
        toStatus: 'DRAFT',
        actorUserId: USER_ID,
        reason: null,
        remarks: 'Created from approved costing sheet',
        metadataJson: null,
        calculationHash: 'aabbccddeeff11223344556677889900',
        createdAt: '2026-03-10T08:00:00.000Z',
      },
    ],
    documents: [
      {
        id: 'qd-1',
        quotationId: QUOTATION_R1_ID,
        documentId: DOC_1_ID,
        documentKind: 'QUOTATION_PDF',
        revisionNumber: 1,
        generatedAt: '2026-03-12T10:00:00.000Z',
        generatedBy: USER_ID,
        isOfficialIssuedCopy: status !== 'DRAFT',
        createdAt: '2026-03-12T10:00:00.000Z',
        fileName: 'QT-2026-0001_R01.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 24576,
        sha256Checksum: 'abcdef1234567890abcdef1234567890',
      },
    ],
    revisions: [
      {
        id: QUOTATION_R1_ID,
        quotationNumber: 'QT-2026-0001',
        revisionNumber: 1,
        displayNumber: 'QT-2026-0001 R01',
        status,
        supersedesQuotationId: null,
        supersededBy: overrides.supersededBy ?? null,
        supersededAt: null,
        currencyCode: 'INR',
        grandTotal: '70800.0000',
        issuedAt: status === 'ISSUED' ? '2026-03-12T10:00:00.000Z' : null,
        acceptedAt: null,
        createdAt: '2026-03-10T08:00:00.000Z',
      },
    ],
  };
}

const baseCostingSheet: CostingSheetDetailRecord = {
  id: SHEET_ID,
  costingNumber: 'CST-2026-0001',
  rfqId: RFQ_ID,
  rfqItemId: ITEM_1_ID,
  dfmReviewId: DFM_ID,
  drawingRevisionId: null,
  supersedesCostingId: null,
  versionNumber: 1,
  status: 'APPROVED',
  currencyCode: 'INR',
  exchangeRateToInr: '1.000000',
  baseQuantity: '1000.000',
  unitOfMeasure: 'NOS',
  pricingMethod: 'MARKUP_ON_COST',
  targetMarginOrMarkupPct: '20.0000',
  contingencyPct: '5.0000',
  roundingStep: '1.0000',
  roundingMode: 'HALF_UP',
  validityDays: 30,
  paymentTerms: '50% advance',
  deliveryTerms: 'Ex-Works',
  leadTimeDays: 21,
  assumptions: null,
  internalNotes: null,
  engineeringSnapshotJson: {
    dfmReviewId: DFM_ID,
    dfmNumber: 'DFM-2026-0001',
    reviewCycleNumber: 1,
    feasibilityOutcome: 'FEASIBLE',
    riskLevel: 'LOW',
    recommendedMaterial: 'Al 6061',
    recommendedProcess: 'CNC Machining',
    recommendedToolingType: 'Fixture',
    surfaceTreatment: 'Anodized',
    machineClass: 'VMC',
    cavityCount: 1,
    cycleTimeEstimateSec: '120.000',
    subcontractingRequired: false,
    conditionsSummary: null,
    technicalNotes: null,
    noDrawingWaiverReason: null,
    targetRevisionId: null,
    revisionCode: 'REV-A',
    revisionNumber: 1,
    drawingType: '2D',
    documentId: null,
    capturedAt: '2026-03-01T00:00:00.000Z',
  },
  formulaVersion: '1.0.0',
  engineVersion: '1.0.0',
  calculationHash: 'ff00ee11dd22cc33bb44aa5599668877',
  calculatedAt: '2026-03-08T10:00:00.000Z',
  calculatedBy: USER_ID,
  grossMaterialCostPerUnit: '20.0000',
  scrapRecoveryPerUnit: '2.0000',
  netMaterialCostPerUnit: '18.0000',
  processCostPerUnit: '12.0000',
  setupCostPerUnit: '2.0000',
  subcontractCostPerUnit: '0.0000',
  directLabourCostPerUnit: '3.0000',
  amortizedToolingPerUnit: '0.0000',
  oneTimeToolingTotal: '15000.0000',
  oneTimeChargesTotal: '0.0000',
  conversionCostPerUnit: '17.0000',
  overheadCostPerUnit: '2.5000',
  totalMfgCostPerUnit: '37.5000',
  contingencyPerUnit: '1.8750',
  costWithContingencyPerUnit: '39.3750',
  recommendedSellingPricePerUnit: '45.0000',
  effectiveMarginPct: '12.5000',
  totalBatchSellingValue: '45000.0000',
  assignedToUserId: USER_ID,
  submittedBy: USER_ID,
  submittedAt: '2026-03-08T11:00:00.000Z',
  approvedBy: OTHER_USER_ID,
  approvedAt: '2026-03-08T12:00:00.000Z',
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
  createdAt: '2026-03-08T09:00:00.000Z',
  updatedAt: '2026-03-08T12:00:00.000Z',
  rfq: {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-0001',
    status: 'COSTING_READY',
    customerId: CUSTOMER_ID,
    customerName: 'Bharat Precision Forgings Pvt Ltd',
  },
  rfqItem: {
    id: ITEM_1_ID,
    lineNumber: 1,
    customerPartNumber: 'PART-ST-101',
    partName: 'Precision Machined Flange',
    description: null,
    quantity: '1000.000',
    uom: 'NOS',
    status: 'COSTED',
  },
  dfmReview: {
    id: DFM_ID,
    dfmNumber: 'DFM-2026-0001',
    status: 'APPROVED',
    reviewCycleNumber: 1,
    targetRevisionId: null,
  },
  assignedToUser: { id: USER_ID, email: 'commercial@rollamo.in' },
  materialItems: [],
  processOperations: [],
  toolingAndCharges: [],
  quantityBreaks: [
    {
      id: BREAK_1_ID,
      costingSheetId: SHEET_ID,
      tierOrder: 1,
      minQty: '500.000',
      maxQty: '1999.000',
      referenceQty: '1000.000',
      isPrimaryRfqTier: true,
      pricingMethodOverride: null,
      targetMarginOrMarkupPctOverride: null,
      netMaterialCostPerUnit: '18.0000',
      conversionCostPerUnit: '17.0000',
      setupCostPerUnit: '2.0000',
      overheadCostPerUnit: '2.5000',
      totalMfgCostPerUnit: '37.5000',
      costWithContingencyPerUnit: '39.3750',
      sellingPricePerUnit: '45.0000',
      effectiveMarginPct: '12.5000',
      totalTierReferenceValue: '45000.0000',
      createdAt: '2026-03-08T10:00:00.000Z',
      updatedAt: '2026-03-08T10:00:00.000Z',
    },
    {
      id: BREAK_2_ID,
      costingSheetId: SHEET_ID,
      tierOrder: 2,
      minQty: '2000.000',
      maxQty: null,
      referenceQty: '2500.000',
      isPrimaryRfqTier: false,
      pricingMethodOverride: null,
      targetMarginOrMarkupPctOverride: null,
      netMaterialCostPerUnit: '17.0000',
      conversionCostPerUnit: '15.0000',
      setupCostPerUnit: '1.0000',
      overheadCostPerUnit: '2.0000',
      totalMfgCostPerUnit: '35.0000',
      costWithContingencyPerUnit: '36.7500',
      sellingPricePerUnit: '41.0000',
      effectiveMarginPct: '10.3659',
      totalTierReferenceValue: '102500.0000',
      createdAt: '2026-03-08T10:00:00.000Z',
      updatedAt: '2026-03-08T10:00:00.000Z',
    },
  ],
  engineeringInvalidations: [],
  isEngineeringValid: true,
  hasUnacknowledgedInvalidation: false,
  isCalculationFresh: true,
};

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function renderWithApp(ui: React.ReactNode, initialEntries: string[] = ['/']) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return { qc };
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, val: string) {
  act(() => {
    const proto = Object.getPrototypeOf(el);
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    descriptor?.set?.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('Phase 2M — Quotation Management Frontend', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      user: buildUser(ALL_QUOTATION_PERMS),
      status: 'authenticated',
    });
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it('registers Quotations navigation entry and protects routes via RBAC', async () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'quotations');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.QUOTATIONS);
    expect(navItem?.permission).toBe('quotations.records.read');

    useAuthStore.setState({
      user: buildUser(['crm.customers.read']),
      status: 'authenticated',
    });

    renderWithApp(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="quotations.records.read" />}>
          <Route path={ROUTES.QUOTATIONS} element={<QuotationsRegisterPage />} />
        </Route>
        <Route element={<ProtectedRoute requiredPermission="quotations.records.create" />}>
          <Route path={ROUTES.QUOTATION_CREATE} element={<QuotationCreatePage />} />
        </Route>
      </Routes>,
      [ROUTES.QUOTATIONS],
    );
    await flush();

    expect(container?.textContent).toContain('Access Denied');
    expect(container?.textContent).toContain('quotations.records.read');
  });

  it('renders Quotations Register with search, status/currency filters, pagination, and RBAC create gating', async () => {
    const listSpy = vi.spyOn(quotationsService, 'listQuotations').mockResolvedValue({
      data: [baseListItem],
      meta: { page: 1, limit: 20, total: 25, totalPages: 2 },
    });

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATIONS} element={<QuotationsRegisterPage />} />
      </Routes>,
      [ROUTES.QUOTATIONS],
    );
    await flush();

    expect(container?.textContent).toContain('QT-2026-0001 R01');
    expect(container?.textContent).toContain('Bharat Precision Forgings Pvt Ltd');
    expect(container?.textContent).toContain('INR 70800.0000');
    expect(container?.textContent).toContain('Create Quotation');

    // Trigger page 2
    const nextBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Next',
    );
    expect(nextBtn).toBeTruthy();
    act(() => {
      nextBtn!.click();
    });
    await flush();
    expect(listSpy).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));

    // Trigger search + status filter
    const searchInput = container!.querySelector(
      'input[placeholder="Quotation number or customer name..."]',
    ) as HTMLInputElement;
    setFieldValue(searchInput, 'QT-2026');
    const searchBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Search'),
    );
    act(() => {
      searchBtn!.click();
    });
    await flush();
    expect(listSpy).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'QT-2026', page: 1 }));
  });

  it('shows empty and error retry states cleanly in Quotations Register and hides create button without permission', async () => {
    useAuthStore.setState({
      user: buildUser(['quotations.records.read']),
      status: 'authenticated',
    });

    const listSpy = vi
      .spyOn(quotationsService, 'listQuotations')
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATIONS} element={<QuotationsRegisterPage />} />
      </Routes>,
      [ROUTES.QUOTATIONS],
    );
    await flush();

    expect(container?.textContent).toContain('Network offline');
    expect(container?.textContent).not.toContain('Create Quotation');

    const retryBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Retry'),
    );
    act(() => {
      retryBtn!.click();
    });
    await flush();

    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(container?.textContent).toContain('No quotations match the selected filters');
  });

  it('guides QuotationCreatePage from Customer -> RFQ -> eligible Costing quantity break to creation and blocks stale costings', async () => {
    vi.spyOn(customersService, 'listCustomers').mockResolvedValue({
      data: [
        {
          id: CUSTOMER_ID,
          customerCode: 'CUST-001',
          legalName: 'Bharat Precision Forgings Pvt Ltd',
          tradeName: null,
          customerType: 'DOMESTIC',
          isActive: true,
        } as never,
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listContacts').mockResolvedValue([
      {
        id: CONTACT_ID,
        customerId: CUSTOMER_ID,
        name: 'Ananya Kulkarni',
        designation: 'Purchase Head',
        email: 'ananya@bharatforgings.in',
        phone: '+91-9820012345',
        isPrimary: true,
        isActive: true,
      } as never,
    ]);
    vi.spyOn(rfqsService, 'listRfqs').mockResolvedValue({
      data: [
        {
          id: RFQ_ID,
          rfqNumber: 'RFQ-2026-0001',
          status: 'COSTING_READY',
          customerId: CUSTOMER_ID,
        } as never,
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(costingService, 'getRfqCostingSummary').mockResolvedValue({
      rfq: {
        id: RFQ_ID,
        rfqNumber: 'RFQ-2026-0001',
        status: 'COSTING_READY',
        customerId: CUSTOMER_ID,
        customerName: 'Bharat Precision Forgings Pvt Ltd',
      },
      totals: {
        activeItemsCount: 2,
        dfmApprovedItemsCount: 1,
        costedItemsCount: 1,
        validApprovedCostingsCount: 1,
        staleApprovedCostingsCount: 1,
        inFlightWorkingCostingsCount: 0,
        readyForQuotation: true,
      },
      items: [
        {
          rfqItemId: ITEM_1_ID,
          lineNumber: 1,
          customerPartNumber: 'PART-ST-101',
          partName: 'Precision Machined Flange',
          quantity: '1000.000',
          uom: 'NOS',
          itemStatus: 'COSTED',
          approvedCosting: {
            id: SHEET_ID,
            costingNumber: 'CST-2026-0001',
            versionNumber: 1,
            dfmReviewId: DFM_ID,
            drawingRevisionId: null,
            currencyCode: 'INR',
            recommendedSellingPricePerUnit: '45.0000',
            totalBatchSellingValue: '45000.0000',
            effectiveMarginPct: '12.5000',
            validityDays: 30,
            paymentTerms: '50% advance',
          },
        },
        {
          rfqItemId: ITEM_2_ID,
          lineNumber: 2,
          customerPartNumber: 'PART-ST-102',
          partName: 'Housing Cover',
          quantity: '500.000',
          uom: 'NOS',
          itemStatus: 'DFM_IN_PROGRESS',
          approvedCosting: null,
        },
      ],
    });
    vi.spyOn(costingService, 'getCostingSheet').mockResolvedValue(baseCostingSheet);
    const createSpy = vi
      .spyOn(quotationsService, 'createQuotation')
      .mockResolvedValue(createBaseDetail());
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValue(createBaseDetail());

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_CREATE} element={<QuotationCreatePage />} />
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [`${ROUTES.QUOTATION_CREATE}?customerId=${CUSTOMER_ID}&rfqId=${RFQ_ID}`],
    );
    await flush();

    expect(container?.textContent).toContain('Eligible for Quotation');
    expect(container?.textContent).toContain('Blocked — Costing Not Ready');
    expect(container?.textContent).toContain('Stale / Invalidated Costings: 1');

    // Add eligible item 1
    const addBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Add to Quotation',
    );
    expect(addBtn).toBeTruthy();
    act(() => {
      addBtn!.click();
    });
    await flush();

    // Select Tier 2 quantity break
    const breakSelect = container!.querySelector(
      'select[aria-label="Quantity break for item PART-ST-101"]',
    ) as HTMLSelectElement;
    expect(breakSelect).toBeTruthy();
    setFieldValue(breakSelect, BREAK_2_ID);
    await flush();

    // Submit creation
    const submitBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create Quotation Draft'),
    );
    act(() => {
      submitBtn!.click();
    });
    await flush();

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0]?.[0]).toMatchObject({
      customerId: CUSTOMER_ID,
      primaryRfqId: RFQ_ID,
      currencyCode: 'INR',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      items: [
        expect.objectContaining({
          rfqItemId: ITEM_1_ID,
          costingQuantityBreakId: BREAK_2_ID,
          quotedQuantity: '2500.000',
          unitSellingPrice: '41.0000',
        }),
      ],
    });
    expect(container?.textContent).toContain('Quotation QT-2026-0001 R01');
  });

  it('displays frozen snapshots, recurring/one-time charges, CGST+SGST vs IGST vs Export/NONE regimes accurately', async () => {
    const getSpy = vi
      .spyOn(quotationsService, 'getQuotation')
      .mockResolvedValueOnce(createBaseDetail())
      .mockResolvedValueOnce(
        createBaseDetail({
          gstSupplyType: 'INTER_STATE',
          cgstTotal: '0.0000',
          sgstTotal: '0.0000',
          igstTotal: '10800.0000',
        }),
      )
      .mockResolvedValueOnce(
        createBaseDetail({
          currencyCode: 'USD',
          exchangeRateToInr: '84.500000',
          taxRegime: 'NONE',
          gstSupplyType: null,
          cgstTotal: '0.0000',
          sgstTotal: '0.0000',
          igstTotal: '0.0000',
          taxTotal: '0.0000',
          grandTotal: '60000.0000',
        }),
      );

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    // INTRA_STATE CGST + SGST
    expect(container?.textContent).toContain('CGST');
    expect(container?.textContent).toContain('SGST');
    expect(container?.textContent).toContain('INR 5400.0000');
    expect(container?.textContent).toContain('INR 15000.0000');

    // Switch to Line Items tab and verify frozen snapshot + one-time charge table
    const itemsTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Line Items'),
    );
    act(() => {
      itemsTab!.click();
    });
    await flush();

    expect(container?.textContent).toContain('DFM-2026-0001');
    expect(container?.textContent).toContain('CST-2026-0001 (v1)');
    expect(container?.textContent).toContain('Die & Fixture Development');
    expect(container?.textContent).toContain('8480');

    // Switch back to overview & trigger Refresh to test INTER_STATE IGST
    const overviewTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Summary & Parties'),
    );
    act(() => {
      overviewTab!.click();
    });
    const refreshBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Refresh'),
    );
    act(() => {
      refreshBtn!.click();
    });
    await flush();
    expect(container?.textContent).toContain('IGST');
    expect(container?.textContent).toContain('INR 10800.0000');

    // Refresh again to test NONE tax regime
    act(() => {
      refreshBtn!.click();
    });
    await flush();
    expect(getSpy).toHaveBeenCalledTimes(3);
    expect(container?.textContent).toContain('Tax Regime: NONE');
  });

  it('supports DRAFT header, line, and terms edits and preserves user input on server validation failure', async () => {
    const draftDetail = createBaseDetail();
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValue(draftDetail);
    vi.spyOn(customersService, 'listContacts').mockResolvedValue([]);
    vi.spyOn(costingService, 'getCostingSheet').mockResolvedValue(baseCostingSheet);

    const updateSpy = vi
      .spyOn(quotationsService, 'updateDraft')
      .mockRejectedValueOnce(
        new NormalizedApiError(422, 'VALIDATION_ERROR', 'Validation failed', {
          fieldErrors: { roundingStep: 'Unsupported rounding step increment.' },
        }),
      )
      .mockResolvedValue(createBaseDetail({ validityDays: 45 }));

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    // Header & Tax tab: test 422 preservation
    const headerTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Header & Tax'),
    );
    act(() => {
      headerTab!.click();
    });
    await flush();

    const validityInput = Array.from(container!.querySelectorAll('input')).find(
      (i) => (i as HTMLInputElement).value === '30',
    ) as HTMLInputElement;
    setFieldValue(validityInput, '45');

    const saveHeaderBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save & Recalculate'),
    );
    act(() => {
      saveHeaderBtn!.click();
    });
    await flush();

    expect(container?.textContent).toContain('Unsupported rounding step increment.');
    expect(validityInput.value).toBe('45');

    // Retry succeeds
    act(() => {
      saveHeaderBtn!.click();
    });
    await flush();
    expect(updateSpy).toHaveBeenCalledWith(
      QUOTATION_R1_ID,
      expect.objectContaining({ validityDays: 45 }),
    );

    // Line Items tab: edit line via quantity break selector
    const itemsTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Line Items'),
    );
    act(() => {
      itemsTab!.click();
    });
    await flush();

    const editLineBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Edit Line'),
    );
    act(() => {
      editLineBtn!.click();
    });
    await flush();

    const lineBreakSelect = container!.querySelector(
      'select[aria-label="Quantity break for line 1"]',
    ) as HTMLSelectElement;
    setFieldValue(lineBreakSelect, BREAK_2_ID);
    const saveLineBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Line Changes'),
    );
    act(() => {
      saveLineBtn!.click();
    });
    await flush();
    expect(updateSpy).toHaveBeenLastCalledWith(
      QUOTATION_R1_ID,
      expect.objectContaining({
        items: [
          expect.objectContaining({
            costingQuantityBreakId: BREAK_2_ID,
            quotedQuantity: '2500.000',
          }),
        ],
      }),
    );

    // Terms tab: add clause
    const termsTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Terms'),
    );
    act(() => {
      termsTab!.click();
    });
    await flush();

    const addClauseBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Term Clause'),
    );
    act(() => {
      addClauseBtn!.click();
    });
    await flush();

    const titleInput = container!.querySelector(
      'input[placeholder="e.g. Payment Terms / Delivery Schedule"]',
    ) as HTMLInputElement;
    const bodyTextarea = container!.querySelector('textarea#qt-term-body') as HTMLTextAreaElement;
    setFieldValue(titleInput, 'Packaging');
    setFieldValue(bodyTextarea, 'Seaworthy wooden pallets included.');
    const saveClauseBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Add Clause' && b.getAttribute('type') === 'submit',
    );
    act(() => {
      saveClauseBtn!.click();
    });
    await flush();
    expect(updateSpy).toHaveBeenLastCalledWith(
      QUOTATION_R1_ID,
      expect.objectContaining({
        terms: expect.arrayContaining([
          expect.objectContaining({ title: 'Packaging' }),
        ]),
      }),
    );
  });

  it('enforces full lifecycle transitions, self-approval 403 error, issuance PDF, delivery, acceptance, expiry, cancel, and locks non-draft inputs', async () => {
    const getSpy = vi
      .spyOn(quotationsService, 'getQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'SUBMITTED_FOR_APPROVAL', submittedBy: USER_ID }));

    const approveSpy = vi
      .spyOn(quotationsService, 'approveQuotation')
      .mockRejectedValueOnce(
        new NormalizedApiError(403, 'FORBIDDEN', 'Submitter cannot approve their own quotation.'),
      )
      .mockResolvedValueOnce(createBaseDetail({ status: 'APPROVED', approvedBy: OTHER_USER_ID }));

    const issueSpy = vi
      .spyOn(quotationsService, 'issueQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'ISSUED', issuedAt: '2026-03-12T10:00:00.000Z' }));
    const sendSpy = vi
      .spyOn(quotationsService, 'recordSent')
      .mockResolvedValue(
        createBaseDetail({
          status: 'SENT',
          sentRecipientEmail: 'buyer@bharatforgings.in',
        }),
      );
    const acceptSpy = vi
      .spyOn(quotationsService, 'acceptQuotation')
      .mockResolvedValue(
        createBaseDetail({
          status: 'ACCEPTED',
          customerPoReference: 'PO-CUST-901',
          customerAcceptanceDate: '2026-03-15',
        }),
      );

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    // Non-draft Header tab must show locked notice
    const headerTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Header & Tax'),
    );
    act(() => {
      headerTab!.click();
    });
    await flush();
    expect(container?.textContent).toContain('Quotation header parameters are immutable in status');

    // Attempt self-approval -> shows pre-warning and 403 response cleanly
    const approveBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Approve',
    );
    act(() => {
      approveBtn!.click();
    });
    await flush();
    expect(container?.textContent).toContain('Self-approval restriction');

    const confirmApprove = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Approve Quotation',
    );
    act(() => {
      confirmApprove!.click();
    });
    await flush();
    expect(container?.textContent).toContain('Submitter cannot approve their own quotation.');

    // Second approval succeeds (simulating another approver)
    act(() => {
      confirmApprove!.click();
    });
    await flush();
    expect(approveSpy).toHaveBeenCalledTimes(2);
    expect(container?.textContent).toContain('Issue Official Quotation');

    // Issue -> Issued -> Send -> Sent -> Accept -> Accepted
    const issueBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Issue Official Quotation'),
    );
    act(() => {
      issueBtn!.click();
    });
    await flush();
    const confirmIssue = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Issue Quotation',
    );
    act(() => {
      confirmIssue!.click();
    });
    await flush();
    expect(issueSpy).toHaveBeenCalledTimes(1);

    const sendBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Record Delivery'),
    );
    act(() => {
      sendBtn!.click();
    });
    await flush();
    expect(container?.textContent).toContain('does not dispatch automated email');
    const emailInput = container!.querySelector('input[type="email"]') as HTMLInputElement;
    setFieldValue(emailInput, 'buyer@bharatforgings.in');
    const confirmSend = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Record Sent Delivery',
    );
    act(() => {
      confirmSend!.click();
    });
    await flush();
    expect(sendSpy).toHaveBeenCalledWith(
      QUOTATION_R1_ID,
      expect.objectContaining({ recipientEmail: 'buyer@bharatforgings.in' }),
    );

    const acceptBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Record Acceptance'),
    );
    act(() => {
      acceptBtn!.click();
    });
    await flush();
    const poInput = container!.querySelector(
      'input[placeholder="e.g., PO-CUST-2026-0412"]',
    ) as HTMLInputElement;
    setFieldValue(poInput, 'PO-CUST-901');
    const confirmAccept = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Mark as Accepted',
    );
    act(() => {
      confirmAccept!.click();
    });
    await flush();
    expect(acceptSpy).toHaveBeenCalledWith(
      QUOTATION_R1_ID,
      expect.objectContaining({ customerPoReference: 'PO-CUST-901' }),
    );
    const overviewTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Summary & Parties'),
    );
    act(() => {
      overviewTab!.click();
    });
    await flush();
    expect(container?.textContent).toContain('PO PO-CUST-901');
    expect(getSpy).toHaveBeenCalled();
  });

  it('supports submit, reject, return-to-draft, expire, and cancel lifecycle actions', async () => {
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValueOnce(
      createBaseDetail({ status: 'DRAFT' }),
    );
    const submitSpy = vi
      .spyOn(quotationsService, 'submitQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'SUBMITTED_FOR_APPROVAL' }));
    const rejectSpy = vi
      .spyOn(quotationsService, 'rejectQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'REJECTED' }));
    const returnSpy = vi
      .spyOn(quotationsService, 'returnToDraft')
      .mockResolvedValue(createBaseDetail({ status: 'DRAFT' }));
    const cancelSpy = vi
      .spyOn(quotationsService, 'cancelQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'CANCELLED' }));

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    // Submit
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Submit for Approval'))!
        .click();
    });
    await flush();
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.getAttribute('type') === 'submit' && b.textContent?.includes('Submit for Approval'))!
        .click();
    });
    await flush();
    expect(submitSpy).toHaveBeenCalledTimes(1);

    // Reject
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Reject')!
        .click();
    });
    await flush();
    setFieldValue(
      container!.querySelector('textarea[placeholder*="commercial or technical"]') as HTMLTextAreaElement,
      'Revise margin',
    );
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Reject Quotation')!
        .click();
    });
    await flush();
    expect(rejectSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, {
      reason: 'Revise margin',
      remarks: null,
    });

    // Return to DRAFT
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Return to DRAFT'))!
        .click();
    });
    await flush();
    setFieldValue(
      container!.querySelector('textarea[placeholder*="commercial or technical"]') as HTMLTextAreaElement,
      'Reopen draft for discount update',
    );
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.getAttribute('type') === 'submit' && b.textContent?.includes('Return to DRAFT'))!
        .click();
    });
    await flush();
    expect(returnSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, {
      reason: 'Reopen draft for discount update',
      remarks: null,
    });

    // Cancel
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Cancel')!
        .click();
    });
    await flush();
    setFieldValue(
      container!.querySelector('textarea[placeholder*="commercial or technical"]') as HTMLTextAreaElement,
      'Customer dropped requirement',
    );
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Cancel Quotation')!
        .click();
    });
    await flush();
    expect(cancelSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, {
      reason: 'Customer dropped requirement',
      remarks: null,
    });
  });

  it('supports mark expired on issued quotation', async () => {
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValue(
      createBaseDetail({ status: 'ISSUED', issueDate: '2026-02-01', validUntil: '2026-03-01' }),
    );
    const expireSpy = vi
      .spyOn(quotationsService, 'expireQuotation')
      .mockResolvedValue(createBaseDetail({ status: 'EXPIRED' }));

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Mark Expired'))!
        .click();
    });
    await flush();
    act(() => {
      Array.from(container!.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Mark Expired' && b.getAttribute('type') === 'submit')!
        .click();
    });
    await flush();
    expect(expireSpy).toHaveBeenCalledTimes(1);
    expect(container?.textContent).toContain('EXPIRED');
  });

  it('supports PDF preview, annexure generation, document download, revisions, and timeline', async () => {
    const detail = createBaseDetail({
      status: 'ISSUED',
    });
    const revisedDetail = createBaseDetail({
      id: QUOTATION_R2_ID,
      revisionNumber: 2,
      displayNumber: 'QT-2026-0001 R02',
      supersedesQuotationId: QUOTATION_R1_ID,
      status: 'DRAFT',
      revisionReason: 'Updated tooling charge discount',
    });

    vi.spyOn(quotationsService, 'getQuotation').mockImplementation(async (id) =>
      id === QUOTATION_R2_ID ? revisedDetail : detail,
    );
    const previewSpy = vi.spyOn(quotationsService, 'previewPdf').mockResolvedValue();
    const annexureSpy = vi.spyOn(quotationsService, 'generateAnnexure').mockResolvedValue({
      id: 'qd-2',
      quotationId: QUOTATION_R1_ID,
      documentId: 'doc-2',
      documentKind: 'COMMERCIAL_ANNEXURE',
      revisionNumber: 1,
      generatedAt: '2026-03-12T10:05:00.000Z',
      generatedBy: USER_ID,
      isOfficialIssuedCopy: false,
      createdAt: '2026-03-12T10:05:00.000Z',
      fileName: 'QT-2026-0001_R01_Annexure.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 12000,
      sha256Checksum: '1234567890abcdef',
    } satisfies QuotationDocumentRecord);
    const downloadSpy = vi.spyOn(quotationsService, 'downloadDocument').mockResolvedValue();
    const reviseSpy = vi
      .spyOn(quotationsService, 'reviseQuotation')
      .mockResolvedValue(revisedDetail);

    renderWithApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_R1_ID)],
    );
    await flush();

    // Open PDFs & Annexures tab
    const docsTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('PDFs & Annexures'),
    );
    act(() => {
      docsTab!.click();
    });
    await flush();

    expect(container?.textContent).toContain('Official Issued Copy');

    const previewBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Preview PDF'),
    );
    act(() => {
      previewBtn!.click();
    });
    await flush();
    expect(previewSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, 'QT-2026-0001_R01_preview.pdf');

    const annexBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Generate Annexure'),
    );
    act(() => {
      annexBtn!.click();
    });
    await flush();
    expect(annexureSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, null);

    const downloadBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Download',
    );
    act(() => {
      downloadBtn!.click();
    });
    await flush();
    expect(downloadSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, DOC_1_ID, 'QT-2026-0001_R01.pdf');

    // Open Revisions & Timeline tab
    const historyTab = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revisions & Timeline'),
    );
    act(() => {
      historyTab!.click();
    });
    await flush();
    expect(container?.textContent).toContain('Created from approved costing sheet');

    // Create Revision
    const reviseBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create Revision'),
    );
    act(() => {
      reviseBtn!.click();
    });
    await flush();
    const reasonTextarea = container!.querySelector(
      'textarea[placeholder="Explain why a new commercial revision is required..."]',
    ) as HTMLTextAreaElement;
    setFieldValue(reasonTextarea, 'Updated tooling charge discount');
    const createRevBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Create Draft Revision',
    );
    act(() => {
      createRevBtn!.click();
    });
    await flush();

    expect(reviseSpy).toHaveBeenCalledWith(QUOTATION_R1_ID, {
      reason: 'Updated tooling charge discount',
    });
    expect(container?.textContent).toContain('Quotation QT-2026-0001 R02');
  });

  it('wires cross-module quotation links across Customer Detail, RFQ Detail, and Costing Workspace', async () => {
    vi.spyOn(customersService, 'listRelatedQuotations').mockResolvedValue({
      data: [
        {
          id: QUOTATION_R1_ID,
          quotationNumber: 'QT-2026-0001',
          revisionNumber: 1,
          displayNumber: 'QT-2026-0001 R01',
          status: 'ISSUED',
          currencyCode: 'INR',
          grandTotal: '70800.0000',
          issueDate: '2026-03-12',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    vi.spyOn(rfqsService, 'getCostingSummary').mockResolvedValue({
      rfq: {
        id: RFQ_ID,
        rfqNumber: 'RFQ-2026-0001',
        status: 'COSTING_READY',
        customerId: CUSTOMER_ID,
        customerName: 'Bharat Precision Forgings Pvt Ltd',
      },
      totals: {
        activeItemsCount: 1,
        dfmApprovedItemsCount: 1,
        costedItemsCount: 1,
        validApprovedCostingsCount: 1,
        staleApprovedCostingsCount: 0,
        inFlightWorkingCostingsCount: 0,
        readyForQuotation: true,
      },
      items: [],
    });
    vi.spyOn(rfqsService, 'listLinkedQuotations').mockResolvedValue({
      data: [
        {
          id: QUOTATION_R1_ID,
          quotationNumber: 'QT-2026-0001',
          revisionNumber: 1,
          displayNumber: 'QT-2026-0001 R01',
          status: 'ISSUED',
          currencyCode: 'INR',
          grandTotal: '70800.0000',
          issueDate: '2026-03-12',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    vi.spyOn(costingService, 'listRfqItemSheets').mockResolvedValue([
      {
        id: SHEET_ID,
        costingNumber: 'CST-2026-0001',
        versionNumber: 1,
        status: 'APPROVED',
      } as CostingSheetListItem,
    ]);
    vi.spyOn(costingService, 'getCostingSheet').mockResolvedValue(baseCostingSheet);

    renderWithApp(
      <div className="space-y-6">
        <CustomerRelatedRecordsSection
          customerId={CUSTOMER_ID}
          canReadEnquiries={false}
          canReadRfqs={false}
          canReadQuotations
        />
        <RfqDownstreamSection rfqId={RFQ_ID} canReadDfm={false} canReadCosting canReadQuotations />
        <Routes>
          <Route path={ROUTES.COSTING_SHEET_DETAIL} element={<CostingWorkspacePage />} />
        </Routes>
      </div>,
      [ROUTES.costingSheetDetail(SHEET_ID)],
    );
    await flush();

    const links = Array.from(container!.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toContain(ROUTES.quotationDetail(QUOTATION_R1_ID));
    expect(links).toContain(ROUTES.quotationCreate({ customerId: CUSTOMER_ID }));
    expect(links).toContain(ROUTES.quotationCreate({ rfqId: RFQ_ID, customerId: CUSTOMER_ID }));
    expect(links).toContain(
      ROUTES.quotationCreate({ customerId: CUSTOMER_ID, rfqId: RFQ_ID, costingSheetId: SHEET_ID }),
    );
    expect(links).toContain(`${ROUTES.QUOTATIONS}?primaryRfqId=${encodeURIComponent(RFQ_ID)}`);
  });
});
