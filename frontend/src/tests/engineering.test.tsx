import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { EngineeringItemDetailPage } from '@/modules/engineering/pages/EngineeringItemDetailPage';
import { EngineeringQueuePage } from '@/modules/engineering/pages/EngineeringQueuePage';
import { engineeringService } from '@/modules/engineering/services/engineering.service';
import type {
  DfmItemContextRecord,
  DfmObservationRecord,
  DfmQueueItemSummary,
  DfmReviewDetailRecord,
  DrawingRevisionRecord,
  RfqItemCostingSheetSummary,
} from '@/modules/engineering/types/engineering.types';
import { getSafeEngineeringErrorMessage } from '@/modules/engineering/utils/engineeringApiError';
import { RfqDetailPage } from '@/modules/rfqs/pages/RfqDetailPage';
import { rfqsService } from '@/modules/rfqs/services/rfqs.service';
import type { RfqDetailRecord } from '@/modules/rfqs/types/rfqs.types';
import { apiClient } from '@/services/api/apiClient';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const ITEM_ID = '66666666-6666-4666-8666-666666666666';
const REV_1_ID = '77777777-7777-4777-8777-777777777771';
const REV_2_ID = '77777777-7777-4777-8777-777777777772';
const DOC_1_ID = '88888888-8888-4888-8888-888888888881';
const REVIEW_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OBS_1_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

const baseRevisionOne: DrawingRevisionRecord = {
  id: REV_1_ID,
  rfqItemId: ITEM_ID,
  documentId: DOC_1_ID,
  seriesKey: 'PRIMARY',
  drawingType: 'PART_2D_PDF',
  revisionCode: 'Rev A',
  revisionNumber: 1,
  status: 'ACTIVE',
  supersededByRevisionId: null,
  changeSummary: 'Initial customer release',
  isCustomerSupplied: true,
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-03T10:00:00.000Z',
  updatedAt: '2026-03-03T10:00:00.000Z',
  document: {
    id: DOC_1_ID,
    originalFilename: 'stator-part-rev-a.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 204800,
    checksumSha256: 'abc123',
    isActive: true,
  },
};

const baseObservationOne: DfmObservationRecord = {
  id: OBS_1_ID,
  dfmReviewId: REVIEW_1_ID,
  rfqItemId: ITEM_ID,
  drawingRevisionId: REV_1_ID,
  category: 'TOLERANCE',
  severity: 'MAJOR',
  title: 'Slot pitch tolerance tight',
  description: 'Confirm if +/- 0.05 mm is acceptable for progressive stamping.',
  requiresCustomerClarification: true,
  resolutionStatus: 'OPEN',
  resolutionNotes: null,
  resolvedAt: null,
  resolvedBy: null,
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-03T11:00:00.000Z',
  updatedAt: '2026-03-03T11:00:00.000Z',
};

const baseReviewOne: DfmReviewDetailRecord = {
  id: REVIEW_1_ID,
  dfmNumber: 'DFM-2026-0001',
  rfqId: RFQ_ID,
  rfqItemId: ITEM_ID,
  reviewCycleNumber: 1,
  targetRevisionId: REV_1_ID,
  noDrawingWaiverReason: null,
  supersedesReviewId: null,
  status: 'IN_REVIEW',
  assignedEngineerId: USER_ID,
  feasibilityOutcome: 'FEASIBLE',
  recommendedMaterial: 'CRNGO M350-50A',
  materialHardness: '180 HV',
  materialThicknessMm: '0.500',
  materialWidthMm: '145.000',
  surfaceTreatment: 'As rolled',
  recommendedProcess: 'Progressive Stamping',
  recommendedToolingType: '8-Stage Progressive Carbide Die',
  estimatedPressTonnage: '120.00',
  machineClass: '125T High Speed Press',
  machineCapacityNotes: 'Run at 180 SPM',
  bedSizeRequirementMm: '1200 x 800',
  shutHeightMm: '310.00',
  edmRequired: true,
  wireCutRequired: true,
  vmcRequired: true,
  otherCapabilityNotes: 'Coating post heat treatment',
  cavityCount: 2,
  surfaceFinish: 'Ra 1.6',
  toleranceClass: 'ISO 2768-mK',
  cycleTimeEstimateSec: '0.60',
  subcontractingRequired: false,
  riskLevel: 'MEDIUM',
  engineeringSummary: 'Feasible with progressive carbide insert die.',
  conditionsSummary: null,
  clarificationReason: null,
  rejectionReason: null,
  cancellationReason: null,
  technicalNotes: 'Verify strip layout yield.',
  supplementalAttributes: null,
  reviewedAt: '2026-03-03T10:15:00.000Z',
  reviewedBy: USER_ID,
  submittedAt: null,
  submittedBy: null,
  approvedAt: null,
  approvedBy: null,
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-03T10:10:00.000Z',
  updatedAt: '2026-03-03T10:20:00.000Z',
  assignedEngineer: { id: USER_ID, email: 'eng@rollamo.in' },
  targetRevision: baseRevisionOne,
  observations: [baseObservationOne],
  rfq: {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-0001',
    status: 'FEASIBILITY_PENDING',
    customerId: CUSTOMER_ID,
    customerName: 'Bharat Precision Forgings',
  },
  item: {
    id: ITEM_ID,
    lineNumber: 1,
    customerPartNumber: 'PART-ST-101',
    partName: 'Stator Core Lamination',
    status: 'DFM_IN_PROGRESS',
    quantity: '1000.000',
    uom: 'NOS',
    materialSpec: 'CRNGO M350-50A',
    toolingType: 'Progressive Tool',
  },
};

const baseItemContext: DfmItemContextRecord = {
  rfq: {
    id: RFQ_ID,
    rfqNumber: 'RFQ-2026-0001',
    status: 'FEASIBILITY_PENDING',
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
    targetPrice: '42.5000',
    toolingType: 'Progressive Tool',
    technicalNotes: 'Zero burr tolerance',
    status: 'DFM_IN_PROGRESS',
  },
  revisions: [baseRevisionOne],
  activeReview: baseReviewOne,
  reviews: [baseReviewOne],
};

const baseQueueRow: DfmQueueItemSummary = {
  rfqItemId: ITEM_ID,
  rfqId: RFQ_ID,
  rfqNumber: 'RFQ-2026-0001',
  rfqStatus: 'FEASIBILITY_PENDING',
  rfqDate: '2026-03-02T00:00:00.000Z',
  submissionDeadline: '2026-03-15T00:00:00.000Z',
  customer: {
    id: CUSTOMER_ID,
    customerCode: 'CUST-001',
    name: 'Bharat Precision Forgings',
  },
  lineNumber: 1,
  customerPartNumber: 'PART-ST-101',
  partName: 'Stator Core Lamination',
  materialSpec: 'CRNGO M350-50A',
  quantity: '1000.000',
  uom: 'NOS',
  toolingType: 'Progressive Tool',
  itemStatus: 'DFM_IN_PROGRESS',
  activeRevisionCount: 1,
  activeReview: {
    id: REVIEW_1_ID,
    dfmNumber: 'DFM-2026-0001',
    reviewCycleNumber: 1,
    status: 'IN_REVIEW',
    riskLevel: 'MEDIUM',
    feasibilityOutcome: 'FEASIBLE',
    assignedEngineer: { id: USER_ID, email: 'eng@rollamo.in' },
    createdAt: '2026-03-03T10:10:00.000Z',
  },
  latestApprovedReview: null,
};

const baseRfqDetail: RfqDetailRecord = {
  id: RFQ_ID,
  rfqNumber: 'RFQ-2026-0001',
  customerRfqRef: 'CRFQ-778',
  customerId: CUSTOMER_ID,
  enquiryId: null,
  contactId: null,
  rfqDate: '2026-03-02T00:00:00.000Z',
  submissionDeadline: '2026-03-15T00:00:00.000Z',
  status: 'FEASIBILITY_PENDING',
  assignedToUserId: USER_ID,
  commercialTerms: 'Net 30 Days',
  deliveryExpectations: '4 weeks',
  currency: 'INR',
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-02T09:00:00.000Z',
  updatedAt: '2026-03-02T09:00:00.000Z',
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
      targetPrice: '42.5000',
      toolingType: 'Progressive Tool',
      technicalNotes: 'Zero burr tolerance',
      status: 'DFM_IN_PROGRESS',
      createdAt: '2026-03-02T09:00:00.000Z',
      updatedAt: '2026-03-02T09:00:00.000Z',
    },
  ],
};

function makeAuthUser(permissions: string[], id = USER_ID): AuthenticatedUser {
  return {
    id,
    email: 'eng@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-eng', code: 'ENGINEERING', name: 'Engineering' }],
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

describe('Engineering / DFM Frontend (Phase 2K)', () => {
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
      await new Promise((r) => setTimeout(r, 25));
    });
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.getState().setAuthenticated(
      makeAuthUser([
        'engineering.dfm.read',
        'engineering.dfm.create',
        'engineering.dfm.update',
        'engineering.dfm.assign',
        'engineering.dfm.approve',
        'documents.files.read',
        'documents.files.upload',
        'rfqs.records.read',
        'crm.customers.read',
        'costing.sheets.read',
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

  it('registers Engineering navigation entry and blocks unauthorized routes', async () => {
    const engNav = MODULE_NAVIGATION.find((n) => n.id === 'engineering');
    expect(engNav).toBeDefined();
    expect(engNav?.path).toBe(ROUTES.ENGINEERING_QUEUE);
    expect(engNav?.permission).toBe('engineering.dfm.read');

    useAuthStore.getState().setAuthenticated(makeAuthUser(['rfqs.records.read']));
    renderWithRouter(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="engineering.dfm.read" />}>
          <Route path={ROUTES.ENGINEERING_QUEUE} element={<div>Engineering Queue Content</div>} />
          <Route
            path={ROUTES.ENGINEERING_ITEM_DETAIL}
            element={<div>Engineering Item Content</div>}
          />
        </Route>
      </Routes>,
      [ROUTES.ENGINEERING_QUEUE],
    );
    await flush();
    expect(container.textContent).toContain('Access Denied');
  });

  it('renders EngineeringQueuePage with filters, sorting, loading, empty, and error retry states', async () => {
    let listCall = 0;
    vi.spyOn(engineeringService, 'listQueue').mockImplementation(async () => {
      listCall += 1;
      if (listCall === 1) {
        return {
          data: [baseQueueRow],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        };
      }
      if (listCall === 2) {
        return { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } };
      }
      throw new NormalizedApiError(500, 'INTERNAL_ERROR', 'Queue DB timeout');
    });

    renderWithRouter(<EngineeringQueuePage />);
    await flush();

    expect(container.textContent).toContain('Engineering & DFM Queue');
    expect(container.textContent).toContain('PART-ST-101');
    expect(container.textContent).toContain('DFM-2026-0001');
    expect(container.textContent).toContain('Open DFM');

    const unassignedCb = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    act(() => {
      unassignedCb.click();
    });
    await flush();
    expect(container.textContent).toContain('No RFQ items in engineering queue');

    const refreshBtn = findButton(container, 'Refresh');
    act(() => {
      refreshBtn?.click();
    });
    await flush();
    expect(container.textContent).toContain(
      'A server error occurred while processing the engineering request',
    );
    expect(findButton(container, 'Retry')).toBeTruthy();
  });

  it('surfaces Engineering DFM links inside RfqDetailPage when permitted and hides when denied', async () => {
    vi.spyOn(rfqsService, 'getRfq').mockResolvedValue(baseRfqDetail);
    vi.spyOn(rfqsService, 'listDfmQueueByRfq').mockResolvedValue({
      data: [
        {
          rfqItemId: ITEM_ID,
          rfqId: RFQ_ID,
          rfqNumber: 'RFQ-2026-0001',
          rfqStatus: 'FEASIBILITY_PENDING',
          lineNumber: 1,
          customerPartNumber: 'PART-ST-101',
          partName: 'Stator Core Lamination',
          materialSpec: 'CRNGO M350-50A',
          quantity: '1000.000',
          uom: 'NOS',
          toolingType: 'Progressive Tool',
          itemStatus: 'DFM_IN_PROGRESS',
          activeReview: {
            id: REVIEW_1_ID,
            dfmNumber: 'DFM-2026-0001',
            reviewCycleNumber: 1,
            status: 'IN_REVIEW',
            riskLevel: 'MEDIUM',
            feasibilityOutcome: 'FEASIBLE',
            assignedEngineer: { id: USER_ID, email: 'eng@rollamo.in' },
            createdAt: '2026-03-03T10:10:00.000Z',
          },
        },
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.RFQ_DETAIL} element={<RfqDetailPage />} />
      </Routes>,
      [ROUTES.rfqDetail(RFQ_ID)],
    );
    await flush();

    const itemsTab = findButton(container, 'RFQ Items (1)');
    act(() => {
      itemsTab?.click();
    });
    await flush();
    expect(container.textContent).toContain('Open DFM');

    const downstreamTab = findButton(container, 'DFM, Costing & Quotes');
    act(() => {
      downstreamTab?.click();
    });
    await flush();
    expect(container.textContent).toContain('DFM-2026-0001');
    expect(container.textContent).toContain('Open DFM');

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
    expect(container.textContent).not.toContain('Open DFM');
  });

  it('validates strict decimal DFM assessment fields, sends string decimals, and preserves edits on API 409', async () => {
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue(baseItemContext);
    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([
      {
        id: 'cs-1',
        costingNumber: 'CST-2026-0001',
        versionNumber: 1,
        status: 'APPROVED',
        dfmReviewId: REVIEW_1_ID,
        dfmNumber: 'DFM-2026-0001',
        dfmStatus: 'APPROVED',
        drawingRevisionId: REV_1_ID,
        currencyCode: 'INR',
        baseQuantity: '1000.000',
        unitOfMeasure: 'NOS',
        recommendedSellingPricePerUnit: '40.0000',
        totalBatchSellingValue: '40000.0000',
        effectiveMarginPct: '18.50',
        assignedToUserId: null,
        assignedToEmail: null,
        isEngineeringValid: false,
        invalidationCount: 1,
        hasUnacknowledgedInvalidation: true,
        calculatedAt: '2026-03-04T09:00:00.000Z',
      } satisfies RfqItemCostingSheetSummary,
    ]);

    const updateSpy = vi
      .spyOn(engineeringService, 'updateAssessment')
      .mockRejectedValueOnce(
        new NormalizedApiError(409, 'CONFLICT', 'Review state changed concurrently'),
      )
      .mockResolvedValueOnce(baseReviewOne);

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();
    await flush();

    // Overview verifies Costing readiness stale indicator
    expect(container.textContent).toContain('CST-2026-0001');
    expect(container.textContent).toContain('Stale / Invalidated (1)');

    // Switch to Assessment tab
    act(() => {
      findButton(container, 'DFM Assessment')?.click();
    });
    await flush();

    const thicknessInput = container.querySelector(
      'input[name="materialThicknessMm"]',
    ) as HTMLInputElement;
    const tonnageInput = container.querySelector(
      'input[name="estimatedPressTonnage"]',
    ) as HTMLInputElement;

    // Invalid negative decimal triggers client validation
    act(() => {
      setInputValue(thicknessInput, '-1.5');
    });
    act(() => {
      findButton(container, 'Save Assessment')?.click();
    });
    await flush();
    expect(container.textContent).toContain('Material thickness (mm) must be a positive decimal');
    expect(updateSpy).not.toHaveBeenCalled();

    // Valid decimal string triggers API, gets 409 conflict, preserves user input
    act(() => {
      setInputValue(thicknessInput, '1.750');
      setInputValue(tonnageInput, '150.25');
    });
    act(() => {
      findButton(container, 'Save Assessment')?.click();
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    const [, sentPayload] = updateSpy.mock.calls[0];
    expect(sentPayload.materialThicknessMm).toBe('1.750');
    expect(sentPayload.estimatedPressTonnage).toBe('150.25');
    expect(typeof sentPayload.estimatedPressTonnage).toBe('string');
    expect(container.textContent).toContain('Review state changed concurrently');
    expect(thicknessInput.value).toBe('1.750');
  });

  it('supports multipart drawing upload via FormData, document registration, download, and void conflict handling', async () => {
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue(baseItemContext);
    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([]);
    vi.spyOn(engineeringService, 'listRfqItemDocuments').mockResolvedValue({
      data: [
        {
          id: DOC_1_ID,
          originalFilename: 'stator-part-rev-a.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 204800,
          createdAt: '2026-03-03T10:00:00.000Z',
          isActive: true,
        },
      ],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });

    const uploadPostSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          ...baseRevisionOne,
          id: REV_2_ID,
          revisionCode: 'Rev B',
          revisionNumber: 2,
        },
      },
    } as never);
    const voidSpy = vi
      .spyOn(engineeringService, 'voidDrawingRevision')
      .mockRejectedValue(
        new NormalizedApiError(
          409,
          'CONFLICT',
          'Drawing revision is referenced by a DFM review or observation and cannot be voided',
        ),
      );
    const downloadSpy = vi
      .spyOn(engineeringService, 'downloadDrawingRevision')
      .mockResolvedValue();

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    act(() => {
      findButton(container, 'Drawing Revisions (1)')?.click();
    });
    await flush();

    // Download existing revision
    act(() => {
      findButton(container, 'Download')?.click();
    });
    await flush();
    expect(downloadSpy).toHaveBeenCalledWith(ITEM_ID, REV_1_ID, 'stator-part-rev-a.pdf');

    // Attempt void -> 409 conflict surfaced
    act(() => {
      findButton(container, 'Void')?.click();
    });
    await flush();
    const voidReason = container.querySelector('#void-revision-reason') as HTMLTextAreaElement;
    act(() => {
      setInputValue(voidReason, 'Superseded mistake');
    });
    act(() => {
      findButton(container, 'Void Revision')?.click();
    });
    await flush();
    expect(voidSpy).toHaveBeenCalledWith(ITEM_ID, REV_1_ID, 'Superseded mistake');
    expect(container.textContent).toContain('referenced by a DFM review');

    // Close Void modal and open Upload Drawing Revision modal
    act(() => {
      findButton(container, 'Cancel')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Upload Drawing Revision')?.click();
    });
    await flush();

    const fileInput = container.querySelector('#drawing-file-upload') as HTMLInputElement;
    const mockFile = new File(['%PDF-1.4'], 'stator-rev-b.pdf', { type: 'application/pdf' });
    Object.defineProperty(fileInput, 'files', { value: [mockFile] });
    act(() => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const revCodeInput = container.querySelector('input[name="revisionCode"]') as HTMLInputElement;
    act(() => {
      setInputValue(revCodeInput, 'Rev B');
    });
    act(() => {
      findButton(container, 'Upload Revision')?.click();
    });
    await flush();

    expect(uploadPostSpy).toHaveBeenCalledTimes(1);
    const [uploadUrl, sentFormData] = uploadPostSpy.mock.calls[0];
    expect(uploadUrl).toBe(`/engineering/items/${ITEM_ID}/drawing-revisions/upload`);
    expect(sentFormData).toBeInstanceOf(FormData);
    expect((sentFormData as FormData).get('revisionCode')).toBe('Rev B');
    expect((sentFormData as FormData).get('seriesKey')).toBe('PRIMARY');
    expect((sentFormData as FormData).get('isCustomerSupplied')).toBe('true');
  });

  it('manages DFM observations, enforces WAIVED notes, and guards self-approval + reopen transitions', async () => {
    const submittedReview: DfmReviewDetailRecord = {
      ...baseReviewOne,
      status: 'SUBMITTED_FOR_APPROVAL',
      submittedBy: USER_ID,
      submittedAt: '2026-03-04T08:00:00.000Z',
    };
    const approvedReview: DfmReviewDetailRecord = {
      ...submittedReview,
      status: 'APPROVED',
      approvedBy: OTHER_USER_ID,
      approvedAt: '2026-03-04T09:00:00.000Z',
    };
    const activeRev2: DrawingRevisionRecord = {
      ...baseRevisionOne,
      id: REV_2_ID,
      revisionCode: 'Rev B',
      revisionNumber: 2,
      status: 'ACTIVE',
    };

    const getContextSpy = vi
      .spyOn(engineeringService, 'getItemContext')
      .mockResolvedValueOnce(baseItemContext)
      .mockResolvedValueOnce({
        ...baseItemContext,
        activeReview: submittedReview,
        reviews: [submittedReview],
      })
      .mockResolvedValue({
        ...baseItemContext,
        revisions: [{ ...baseRevisionOne, status: 'SUPERSEDED' }, activeRev2],
        activeReview: null,
        reviews: [approvedReview],
      });

    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([]);
    const resolveObsSpy = vi.spyOn(engineeringService, 'resolveObservation').mockResolvedValue({
      ...baseObservationOne,
      resolutionStatus: 'WAIVED',
      resolutionNotes: 'Accepted customer deviation',
    });
    const approveSpy = vi
      .spyOn(engineeringService, 'approveReview')
      .mockRejectedValueOnce(
        new NormalizedApiError(
          409,
          'CONFLICT',
          'Submitter cannot self-approve their own DFM review',
        ),
      );
    const reopenSpy = vi.spyOn(engineeringService, 'reopenReview').mockResolvedValue({
      ...baseReviewOne,
      id: 'rev-cycle-2',
      dfmNumber: 'DFM-2026-0002',
      reviewCycleNumber: 2,
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    // Observations tab: waive observation enforces rationale
    act(() => {
      findButton(container, 'Observations (1)')?.click();
    });
    await flush();
    act(() => {
      findButton(container, 'Resolve')?.click();
    });
    await flush();

    const resolveSelect = container.querySelector('div[role="dialog"] select') as HTMLSelectElement;
    act(() => {
      setInputValue(resolveSelect, 'WAIVED');
    });
    act(() => {
      findButton(container, 'Confirm Resolution')?.click();
    });
    await flush();
    expect(container.textContent).toContain('Waiving a DFM observation requires rationale notes');

    const resolveNotes = container.querySelector('#obs-resolve-notes') as HTMLTextAreaElement;
    act(() => {
      setInputValue(resolveNotes, 'Accepted customer deviation');
    });
    act(() => {
      findButton(container, 'Confirm Resolution')?.click();
    });
    await flush();
    expect(resolveObsSpy).toHaveBeenCalledWith(REVIEW_1_ID, OBS_1_ID, {
      resolutionStatus: 'WAIVED',
      resolutionNotes: 'Accepted customer deviation',
    });

    // Observation invalidation refetched SUBMITTED_FOR_APPROVAL -> self-approval 409 handled gracefully
    act(() => {
      findButton(container, 'Approve DFM')?.click();
    });
    await flush();
    expect(container.textContent).toContain('You submitted this review');
    act(() => {
      findButton(container, 'Approve DFM Review')?.click();
    });
    await flush();
    expect(approveSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('Submitter cannot self-approve');

    act(() => {
      findButton(container, 'Cancel')?.click();
    });
    await flush();

    // Refresh to APPROVED + REV_2 active -> test Reopen DFM modal
    act(() => {
      findButton(container, 'Refresh')?.click();
    });
    await flush();
    expect(getContextSpy).toHaveBeenCalledTimes(3);

    act(() => {
      findButton(container, 'Reopen DFM')?.click();
    });
    await flush();
    const reopenReason = container.querySelector('#reopen-dfm-reason') as HTMLTextAreaElement;
    act(() => {
      setInputValue(reopenReason, 'Customer issued Rev B tolerance update');
    });
    act(() => {
      findButton(container, 'Reopen Engineering Cycle')?.click();
    });
    await flush();

    expect(reopenSpy).toHaveBeenCalledWith(REVIEW_1_ID, {
      targetRevisionId: REV_2_ID,
      reason: 'Customer issued Rev B tolerance update',
      assignedEngineerId: USER_ID,
    });
  });

  it('normalizes backend getItemContext response shape (drawingRevisions, customer, and review observations) cleanly', async () => {
    useAuthStore
      .getState()
      .setAuthenticated(
        makeAuthUser(['engineering.dfm.read', 'rfqs.records.read', 'crm.customers.read']),
      );
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        success: true,
        data: {
          rfq: {
            id: RFQ_ID,
            rfqNumber: 'RFQ-2026-0001',
            status: 'UNDER_REVIEW',
            rfqDate: '2026-03-02T00:00:00.000Z',
            submissionDeadline: '2026-03-15T00:00:00.000Z',
          },
          customer: {
            id: CUSTOMER_ID,
            customerCode: 'CUST-001',
            name: 'Bharat Precision Forgings',
            isActive: true,
          },
          item: baseItemContext.item,
          drawingRevisions: [baseRevisionOne],
          activeReview: null,
          reviews: [
            {
              ...baseReviewOne,
              status: 'APPROVED',
              assignedEngineer: undefined,
              targetRevision: undefined,
              observations: undefined,
            },
          ],
        },
      },
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    expect(container.textContent).toContain('Drawing Revisions (1)');
    expect(container.textContent).toContain('Observations (0)');
    expect(container.textContent).toContain('CUST-001 — Bharat Precision Forgings');
  });

  it('shows Start Execution, Assign Engineer, Cancel Cycle, and editable assessment fields for DRAFT DFM reviews', async () => {
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue({
      ...baseItemContext,
      activeReview: {
        ...baseReviewOne,
        status: 'DRAFT',
        assignedEngineerId: null,
        assignedEngineer: null,
      },
      reviews: [
        {
          ...baseReviewOne,
          status: 'DRAFT',
          assignedEngineerId: null,
          assignedEngineer: null,
        },
      ],
    });
    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([]);

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    expect(findButton(container, 'Start Execution')).toBeDefined();
    expect(findButton(container, 'Assign Engineer')).toBeDefined();
    expect(findButton(container, 'Cancel Cycle')).toBeDefined();

    act(() => {
      findButton(container, 'DFM Assessment')?.click();
    });
    await flush();

    expect(container.textContent).not.toContain('Assessment fields are read-only');
  });

  it('validates required submission fields and auto-saves dirty assessment edits when clicking Submit for Approval', async () => {
    const emptyAssessmentReview: DfmReviewDetailRecord = {
      ...baseReviewOne,
      status: 'IN_REVIEW',
      recommendedMaterial: null,
      recommendedProcess: null,
      engineeringSummary: 'Feasible blanking part',
    };
    const updateSpy = vi
      .spyOn(engineeringService, 'updateAssessment')
      .mockResolvedValueOnce({
        ...emptyAssessmentReview,
        recommendedMaterial: 'CRCA IS 513 D',
        recommendedProcess: 'Progressive Stamping',
      });
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue({
      ...baseItemContext,
      activeReview: emptyAssessmentReview,
      reviews: [emptyAssessmentReview],
    });
    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([]);

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    // Clicking Submit for Approval with missing Recommended Material / Process highlights them immediately
    act(() => {
      findButton(container, 'Submit for Approval')?.click();
    });
    await flush();

    expect(container.textContent).toContain('Recommended material is required before submission.');
    expect(container.textContent).toContain(
      'Recommended manufacturing process is required before submission.',
    );
    expect(updateSpy).not.toHaveBeenCalled();

    // Filling them and clicking Submit for Approval auto-saves dirty edits before opening modal
    const matInput = container.querySelector('input[name="recommendedMaterial"]') as HTMLInputElement;
    const procInput = container.querySelector('input[name="recommendedProcess"]') as HTMLInputElement;
    act(() => {
      setInputValue(matInput, 'CRCA IS 513 D');
      setInputValue(procInput, 'Progressive Stamping');
    });
    await act(async () => {
      findButton(container, 'Submit for Approval')?.click();
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Submit DFM Review for Approval');
  });

  it('hides the self-approval conflict notice in the DFM approve modal for SUPER_ADMIN users', async () => {
    const superAdminUser: AuthenticatedUser = {
      ...makeAuthUser([
        'engineering.dfm.read',
        'engineering.dfm.create',
        'engineering.dfm.update',
        'engineering.dfm.assign',
        'engineering.dfm.approve',
      ]),
      roles: [{ id: 'role-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
    };
    useAuthStore.getState().setAuthenticated(superAdminUser);

    const submittedReview: DfmReviewDetailRecord = {
      ...baseReviewOne,
      status: 'SUBMITTED_FOR_APPROVAL',
      submittedBy: USER_ID,
      submittedAt: '2026-03-04T08:00:00.000Z',
    };
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue({
      ...baseItemContext,
      activeReview: submittedReview,
      reviews: [submittedReview],
    });
    vi.spyOn(engineeringService, 'listRfqItemCostingSheets').mockResolvedValue([]);

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    act(() => {
      findButton(container, 'Approve DFM')?.click();
    });
    await flush();

    expect(container.textContent).toContain('Approve DFM Review');
    expect(container.textContent).not.toContain('You submitted this review');
  });

  it('normalizes engineering API error messages consistently across HTTP status codes', () => {
    expect(
      getSafeEngineeringErrorMessage(new NormalizedApiError(401, 'UNAUTHORIZED', 'Expired')),
    ).toContain('session has expired');
    expect(
      getSafeEngineeringErrorMessage(new NormalizedApiError(403, 'FORBIDDEN', 'Denied')),
    ).toContain('permission');
    expect(
      getSafeEngineeringErrorMessage(new NormalizedApiError(409, 'CONFLICT', 'Conflict reason')),
    ).toBe('Conflict reason');
    expect(
      getSafeEngineeringErrorMessage(
        new NormalizedApiError(422, 'VALIDATION_ERROR', 'Validation failed', {
          fieldErrors: { estimatedPressTonnage: ['Too many decimals'] },
        }),
      ),
    ).toBe('Too many decimals');
    expect(
      getSafeEngineeringErrorMessage(new NormalizedApiError(502, 'BAD_GATEWAY', 'Gateway')),
    ).toContain('server error occurred');
  });

  it('enforces least-privilege DFM_ENGINEER vs QUALITY_HEAD UI controls on submitted and approved reviews', async () => {
    const submittedReview: DfmReviewDetailRecord = {
      ...baseReviewOne,
      status: 'SUBMITTED_FOR_APPROVAL',
      submittedBy: USER_ID,
      submittedAt: '2026-03-04T08:00:00.000Z',
    };
    vi.spyOn(engineeringService, 'getItemContext').mockResolvedValue({
      ...baseItemContext,
      activeReview: submittedReview,
      reviews: [submittedReview],
    });
    const costingSpy = vi
      .spyOn(engineeringService, 'listRfqItemCostingSheets')
      .mockResolvedValue([]);

    // 1. DFM_ENGINEER permissions: cannot approve, reject, reopen, assign, or read costing
    useAuthStore.getState().setAuthenticated({
      ...makeAuthUser([
        'dashboard.overview.read',
        'rfqs.records.read',
        'engineering.dfm.read',
        'engineering.dfm.create',
        'engineering.dfm.update',
        'documents.files.read',
        'documents.files.upload',
      ]),
      roles: [{ id: 'role-dfm-eng', code: 'DFM_ENGINEER', name: 'DFM Engineer' }],
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    expect(costingSpy).not.toHaveBeenCalled();
    expect(findButton(container, 'Approve DFM')).toBeUndefined();
    expect(findButton(container, 'Reject DFM')).toBeUndefined();
    expect(findButton(container, 'Reopen DFM')).toBeUndefined();
    expect(findButton(container, 'Assign Engineer')).toBeUndefined();
    expect(findButton(container, 'Reassign Engineer')).toBeUndefined();
    expect(findButton(container, 'Open Costing')).toBeUndefined();

    // 2. QUALITY_HEAD permissions: sees Approve DFM and Reject DFM without update controls
    useAuthStore.getState().setAuthenticated({
      ...makeAuthUser(['dashboard.overview.read', 'rfqs.records.read', 'engineering.dfm.read', 'engineering.dfm.approve'], OTHER_USER_ID),
      roles: [{ id: 'role-qh', code: 'QUALITY_HEAD', name: 'Quality Head' }],
    });

    renderWithRouter(
      <Routes>
        <Route path={ROUTES.ENGINEERING_ITEM_DETAIL} element={<EngineeringItemDetailPage />} />
      </Routes>,
      [ROUTES.engineeringItemDetail(ITEM_ID)],
    );
    await flush();

    expect(findButton(container, 'Approve DFM')).toBeTruthy();
    expect(findButton(container, 'Reject DFM')).toBeTruthy();
    expect(findButton(container, 'Submit for Approval')).toBeUndefined();
  });
});
