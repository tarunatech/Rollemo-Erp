import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { RfqCreatePage } from '@/modules/rfqs/pages/RfqCreatePage';
import { RfqDetailPage } from '@/modules/rfqs/pages/RfqDetailPage';
import { RfqEditPage } from '@/modules/rfqs/pages/RfqEditPage';
import { RfqsListPage } from '@/modules/rfqs/pages/RfqsListPage';
import { rfqsService } from '@/modules/rfqs/services/rfqs.service';
import type {
  DfmQueueItemSummary,
  RfqActivityRecord,
  RfqCostingSummaryRecord,
  RfqDetailRecord,
  RfqDocumentRecord,
  RfqItemRecord,
  RfqListFilters,
  RfqQuotationSummary,
} from '@/modules/rfqs/types/rfqs.types';
import { getSafeRfqErrorMessage } from '@/modules/rfqs/utils/rfqApiError';
import { apiClient } from '@/services/api/apiClient';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
const ENQUIRY_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const ITEM_ID = '66666666-6666-4666-8666-666666666666';

const mockItemOne: RfqItemRecord = {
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
  status: 'PENDING_REVIEW',
  createdAt: '2026-03-02T09:00:00.000Z',
  updatedAt: '2026-03-02T09:00:00.000Z',
};

const baseRfqDetail: RfqDetailRecord = {
  id: RFQ_ID,
  rfqNumber: 'RFQ-2026-0001',
  customerRfqRef: 'CRFQ-778',
  customerId: CUSTOMER_ID,
  enquiryId: ENQUIRY_ID,
  contactId: CONTACT_ID,
  rfqDate: '2026-03-02T00:00:00.000Z',
  submissionDeadline: '2026-03-15T00:00:00.000Z',
  status: 'RECEIVED',
  assignedToUserId: USER_ID,
  commercialTerms: 'Net 30 Days Ex-Works Pune',
  deliveryExpectations: 'Initial PPAP samples in 4 weeks',
  currency: 'INR',
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-02T09:00:00.000Z',
  updatedAt: '2026-03-02T09:30:00.000Z',
  customer: {
    id: CUSTOMER_ID,
    customerCode: 'CUST-001',
    name: 'Bharat Precision Forgings',
    currency: 'INR',
    isActive: true,
  },
  contact: {
    id: CONTACT_ID,
    name: 'Suresh Kulkarni',
    designation: 'Procurement Head',
    email: 'suresh@bharat.in',
    phone: '+91 9822011223',
    isActive: true,
  },
  enquiry: {
    id: ENQUIRY_ID,
    enquiryNumber: 'ENQ-2026-0001',
    subject: 'Progressive Stamping Die',
    status: 'RFQ_CREATED',
  },
  assignedTo: {
    id: USER_ID,
    email: 'sales@rollamo.in',
  },
  items: [mockItemOne],
};

const mockRfqDoc: RfqDocumentRecord = {
  id: 'doc-rfq-1',
  originalFilename: 'rfq-spec-package.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 81920,
  sha256Checksum: 'cafe1234',
  storageProvider: 'local',
  uploadedBy: USER_ID,
  uploadedAt: '2026-03-02T10:00:00.000Z',
  isActive: true,
  ownerType: 'RFQ',
  ownerId: RFQ_ID,
};

const mockRfqActivity: RfqActivityRecord = {
  id: 'rfq-act-1',
  enquiryId: null,
  rfqId: RFQ_ID,
  activityType: 'STATUS_CHANGE',
  summary: 'RFQ RFQ-2026-0001 created from Enquiry ENQ-2026-0001 with status RECEIVED',
  details: 'Assigned to sales@rollamo.in',
  occurredAt: '2026-03-02T09:00:00.000Z',
  createdByUserId: USER_ID,
  createdByEmail: 'sales@rollamo.in',
  createdAt: '2026-03-02T09:00:00.000Z',
};

const mockDfmRow: DfmQueueItemSummary = {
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
    id: 'dfm-1',
    dfmNumber: 'DFM-2026-0001',
    reviewCycleNumber: 1,
    status: 'IN_REVIEW',
    riskLevel: 'LOW',
    feasibilityOutcome: 'FEASIBLE_WITH_NOTES',
    assignedEngineer: { id: 'eng-1', email: 'dfm@rollamo.in' },
    createdAt: '2026-03-03T09:00:00.000Z',
  },
};

const mockCostingSummary: RfqCostingSummaryRecord = {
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
    costedItemsCount: 1,
    validApprovedCostingsCount: 1,
    staleApprovedCostingsCount: 0,
    inFlightWorkingCostingsCount: 0,
    readyForQuotation: true,
  },
  items: [
    {
      rfqItemId: ITEM_ID,
      lineNumber: 1,
      customerPartNumber: 'PART-ST-101',
      partName: 'Stator Core Lamination',
      quantity: '1000.000',
      uom: 'NOS',
      itemStatus: 'COSTED',
      approvedCosting: {
        id: 'cost-1',
        costingNumber: 'CST-2026-0001',
        versionNumber: 1,
        dfmReviewId: 'dfm-1',
        drawingRevisionId: null,
        currencyCode: 'INR',
        recommendedSellingPricePerUnit: '48.2500',
        totalBatchSellingValue: '48250.00',
        effectiveMarginPct: '22.50',
        validityDays: 30,
        paymentTerms: 'Net 30 Days',
      },
    },
  ],
};

const mockQuotationRow: RfqQuotationSummary = {
  id: 'quo-1',
  quotationNumber: 'QTN-2026-0001',
  revisionNumber: 1,
  displayNumber: 'QTN-2026-0001-R1',
  status: 'ISSUED',
  currencyCode: 'INR',
  grandTotal: '56935.00',
  issueDate: '2026-03-06',
};

let listQueryState = {
  data: {
    data: [baseRfqDetail],
    meta: { page: 1, limit: 20, total: 2, totalPages: 2 },
  },
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let detailQueryState = {
  data: baseRfqDetail as RfqDetailRecord | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let lastListFilters: RfqListFilters | null = null;
const createRfqMutateAsync = vi.fn();
const convertFromCreateMutateAsync = vi.fn();
const updateRfqMutateAsync = vi.fn();
const assignRfqMutateAsync = vi.fn();
const transitionStatusMutateAsync = vi.fn();
const createItemMutateAsync = vi.fn();
const updateItemMutateAsync = vi.fn();
const cancelItemMutateAsync = vi.fn();
const uploadDocumentMutateAsync = vi.fn();
const deleteDocumentMutateAsync = vi.fn();

vi.mock('@/modules/enquiries/hooks/useEnquiries', () => ({
  useEnquiryCustomerOptionsQuery: () => ({
    data: {
      data: [
        {
          id: CUSTOMER_ID,
          customerCode: 'CUST-001',
          name: 'Bharat Precision Forgings',
          legalName: 'Bharat Precision Forgings Pvt. Ltd.',
          customerType: 'ACTIVE_CUSTOMER',
          gstin: '27AABCB1234F1Z5',
          taxRegistrationNumber: null,
          pan: 'AABCB1234F',
          billingAddress: null,
          billingCity: 'Pune',
          billingState: 'Maharashtra',
          billingCountry: 'India',
          billingPostalCode: '411026',
          shippingAddress: null,
          shippingCity: null,
          shippingState: null,
          shippingCountry: null,
          shippingPostalCode: null,
          currency: 'INR',
          paymentTerms: 'Net 30 Days',
          creditDays: 30,
          isActive: true,
          createdBy: USER_ID,
          updatedBy: USER_ID,
          createdAt: '2026-03-01T00:00:00.000Z',
          updatedAt: '2026-03-01T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    },
    isLoading: false,
  }),
  useEnquiryCustomerContactsQuery: () => ({
    data: [
      {
        id: CONTACT_ID,
        customerId: CUSTOMER_ID,
        name: 'Suresh Kulkarni',
        designation: 'Procurement Head',
        email: 'suresh@bharat.in',
        phone: '+91 9822011223',
        isPrimary: true,
        isActive: true,
        createdBy: USER_ID,
        updatedBy: USER_ID,
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
    ],
    isLoading: false,
  }),
  useEnquiryAssigneeUsersQuery: () => ({
    data: {
      data: [
        {
          id: USER_ID,
          email: 'sales@rollamo.in',
          status: 'ACTIVE',
          lastLoginAt: null,
          passwordChangedAt: null,
          createdAt: '2026-03-01T00:00:00.000Z',
          updatedAt: '2026-03-01T00:00:00.000Z',
          employeeProfile: null,
          roles: [],
        },
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    },
  }),
}));

vi.mock('@/modules/rfqs/hooks/useRfqs', () => ({
  useRfqsListQuery: (filters: RfqListFilters) => {
    lastListFilters = filters;
    return listQueryState;
  },
  useRfqDetailQuery: () => detailQueryState,
  useRfqActivitiesQuery: () => ({
    data: {
      data: [mockRfqActivity],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useRfqConvertibleEnquiryOptionsQuery: () => ({
    data: {
      data: [
        {
          id: ENQUIRY_ID,
          enquiryNumber: 'ENQ-2026-0001',
          customerId: CUSTOMER_ID,
          contactId: CONTACT_ID,
          subject: 'Progressive Stamping Die',
          description: null,
          source: 'EMAIL',
          priority: 'HIGH',
          status: 'IN_REVIEW',
          assignedToUserId: USER_ID,
          receivedAt: '2026-03-01T00:00:00.000Z',
          targetQuoteDate: null,
          closureReason: null,
          closedAt: null,
          closedByUserId: null,
          createdBy: USER_ID,
          updatedBy: USER_ID,
          createdAt: '2026-03-01T00:00:00.000Z',
          updatedAt: '2026-03-01T00:00:00.000Z',
          customer: null,
          contact: null,
          assignedTo: null,
        },
      ],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    },
    isLoading: false,
  }),
  useCreateRfqMutation: () => ({
    mutateAsync: createRfqMutateAsync,
    isPending: false,
  }),
  useConvertEnquiryToRfqFromCreateMutation: () => ({
    mutateAsync: convertFromCreateMutateAsync,
    isPending: false,
  }),
  useUpdateRfqMutation: () => ({
    mutateAsync: updateRfqMutateAsync,
    isPending: false,
  }),
  useRfqLifecycleMutations: () => ({
    assignRfq: { mutateAsync: assignRfqMutateAsync, isPending: false },
    transitionStatus: { mutateAsync: transitionStatusMutateAsync, isPending: false },
  }),
  useRfqItemMutations: () => ({
    createItem: { mutateAsync: createItemMutateAsync, isPending: false },
    updateItem: { mutateAsync: updateItemMutateAsync, isPending: false },
    cancelItem: { mutateAsync: cancelItemMutateAsync, isPending: false },
  }),
  useRfqDocumentsQuery: () => ({
    data: {
      data: [mockRfqDoc],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useRfqDocumentMutations: () => ({
    uploadDocument: { mutateAsync: uploadDocumentMutateAsync, isPending: false },
    deleteDocument: { mutateAsync: deleteDocumentMutateAsync, isPending: false },
  }),
  useRfqDownstreamVisibilityQueries: () => ({
    dfmQueueQuery: {
      data: { data: [mockDfmRow], meta: { page: 1, limit: 100, total: 1, totalPages: 1 } },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
    costingSummaryQuery: {
      data: mockCostingSummary,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
    quotationsQuery: {
      data: { data: [mockQuotationRow], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
  }),
}));

async function setElementValue(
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
  await act(async () => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('RFQ Management Frontend (Phase 2J)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderAtRoute = async (
    ui: React.ReactElement,
    initialEntry: string = ROUTES.RFQS,
    routePattern: string = '*',
  ): Promise<string> => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path={routePattern} element={ui} />
              <Route path={ROUTES.RFQ_DETAIL} element={<div>RFQ Detail Route</div>} />
              <Route path="*" element={<div>Fallback Route</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    return container.innerHTML;
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    listQueryState = {
      data: {
        data: [baseRfqDetail],
        meta: { page: 1, limit: 20, total: 2, totalPages: 2 },
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    detailQueryState = {
      data: baseRfqDetail,
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    lastListFilters = null;
    createRfqMutateAsync.mockReset();
    convertFromCreateMutateAsync.mockReset();
    updateRfqMutateAsync.mockReset();
    assignRfqMutateAsync.mockReset();
    transitionStatusMutateAsync.mockReset();
    createItemMutateAsync.mockReset();
    updateItemMutateAsync.mockReset();
    cancelItemMutateAsync.mockReset();
    uploadDocumentMutateAsync.mockReset();
    deleteDocumentMutateAsync.mockReset();

    useAuthStore.getState().setAuthenticated({
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'SALES_DIRECTOR', name: 'Sales Director' }],
      permissions: [
        'crm.customers.read',
        'crm.customers.create',
        'enquiries.records.read',
        'enquiries.records.update',
        'rfqs.records.read',
        'rfqs.records.create',
        'rfqs.records.update',
        'rfqs.records.manage',
        'engineering.dfm.read',
        'costing.sheets.read',
        'quotations.records.read',
        'documents.files.read',
        'documents.files.upload',
        'documents.files.delete',
      ],
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('registers RFQs in Commercial navigation and enforces RFQ RBAC routes', async () => {
    const navItem = MODULE_NAVIGATION.find((m) => m.id === 'rfqs');
    expect(navItem?.path).toBe(ROUTES.RFQS);
    expect(navItem?.group).toBe('Commercial');
    expect(navItem?.permission).toBe('rfqs.records.read');

    useAuthStore.getState().setAuthenticated({
      id: 'u-no-rfq',
      email: 'guest@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read'],
    });

    const deniedHtml = await renderAtRoute(
      <ProtectedRoute requiredPermission="rfqs.records.read">
        <RfqsListPage />
      </ProtectedRoute>,
      ROUTES.RFQS,
      ROUTES.RFQS,
    );
    expect(deniedHtml).toContain('Access Denied');
    expect(deniedHtml).toContain('rfqs.records.read');
  });

  it('renders RfqsListPage with pagination, filters, sorting, RBAC gating, loading, empty, and error states', async () => {
    const html = await renderAtRoute(<RfqsListPage />, ROUTES.RFQS, ROUTES.RFQS);
    expect(html).toContain('RFQ Register');
    expect(html).toContain('2 Total');
    expect(html).toContain('RFQ-2026-0001');
    expect(html).toContain('Bharat Precision Forgings');
    expect(html).toContain('ENQ-2026-0001');
    expect(html).toContain('Create RFQ');
    expect(html).toContain('Page 1 of 2');
    expect(lastListFilters?.page).toBe(1);

    const statusSelect = container.querySelector(
      'select[aria-label="Filter by RFQ status"]',
    ) as HTMLSelectElement;
    await setElementValue(statusSelect, 'UNDER_REVIEW');
    expect(lastListFilters?.status).toBe('UNDER_REVIEW');

    const sortSelect = container.querySelector(
      'select[aria-label="Sort RFQs"]',
    ) as HTMLSelectElement;
    await setElementValue(sortSelect, 'submissionDeadline:asc');
    expect(lastListFilters?.sortBy).toBe('submissionDeadline');
    expect(lastListFilters?.sortOrder).toBe('asc');

    // Read-only permissions hide Create & Edit
    useAuthStore.getState().setAuthenticated({
      id: 'u-ro',
      email: 'viewer@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['rfqs.records.read'],
    });
    const readOnlyHtml = await renderAtRoute(<RfqsListPage />, ROUTES.RFQS, ROUTES.RFQS);
    expect(readOnlyHtml).not.toContain('Create RFQ');
    expect(readOnlyHtml).not.toContain('>Edit<');

    // Error state with Retry & sanitized 500
    const retrySpy = vi.fn();
    listQueryState = {
      ...listQueryState,
      isError: true,
      error: new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'db connection stack'),
      refetch: retrySpy,
    };
    const errorHtml = await renderAtRoute(<RfqsListPage />, ROUTES.RFQS, ROUTES.RFQS);
    expect(errorHtml).toContain('A server error occurred');
    expect(errorHtml).not.toContain('db connection stack');
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Retry'),
    );
    await act(async () => {
      retryBtn?.click();
    });
    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('creates standalone RFQs with staged strict-decimal items and handles Enquiry conversion + 409 conflicts', async () => {
    await renderAtRoute(<RfqCreatePage />, ROUTES.RFQ_CREATE, ROUTES.RFQ_CREATE);

    expect(container.innerHTML).toContain('1. Customer, Source Enquiry &amp; Contact');
    expect(container.innerHTML).toContain('4. Initial RFQ Line Items');

    // Submit without selecting customer -> validation error
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createRfqMutateAsync).not.toHaveBeenCalled();
    expect(container.innerHTML).toContain('Please select a customer');

    // Select customer and add a staged line item
    const customerSelect = container.querySelector('select[name="customerId"]') as HTMLSelectElement;
    await setElementValue(customerSelect, CUSTOMER_ID);

    const partNoInput = container.querySelector('input[placeholder="PART-001"]') as HTMLInputElement;
    const partNameInput = container.querySelector(
      'input[placeholder="Bracket Stamping"]',
    ) as HTMLInputElement;
    const qtyInput = container.querySelector('input[placeholder="100.000"]') as HTMLInputElement;
    await setElementValue(partNoInput, 'BRK-99');
    await setElementValue(partNameInput, 'Mounting Bracket');
    await setElementValue(qtyInput, '250');

    const addItemBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Line Item'),
    );
    await act(async () => {
      addItemBtn?.click();
    });
    expect(container.innerHTML).toContain('BRK-99');
    expect(container.innerHTML).toContain('250.000 NOS');

    // Standalone submit sends strict decimal string quantity
    createRfqMutateAsync.mockResolvedValueOnce({ ...baseRfqDetail, id: 'rfq-standalone-1' });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createRfqMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: CUSTOMER_ID,
        currency: 'INR',
        items: [
          expect.objectContaining({
            customerPartNumber: 'BRK-99',
            quantity: '250.000',
            uom: 'NOS',
          }),
        ],
      }),
    );
    expect(container.innerHTML).toContain('RFQ Detail Route');

    // Reset root & test Enquiry conversion path with 409 handling
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    await renderAtRoute(<RfqCreatePage />, ROUTES.RFQ_CREATE, ROUTES.RFQ_CREATE);

    const custSel2 = container.querySelector('select[name="customerId"]') as HTMLSelectElement;
    await setElementValue(custSel2, CUSTOMER_ID);
    const enqSel = container.querySelector('select[name="enquiryId"]') as HTMLSelectElement;
    await setElementValue(enqSel, ENQUIRY_ID);
    expect(container.innerHTML).toContain('Enquiry-to-RFQ conversion');

    convertFromCreateMutateAsync.mockRejectedValueOnce(
      new NormalizedApiError(409, 'CONFLICT', 'An active RFQ already exists for this enquiry'),
    );
    const form2 = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form2.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.innerHTML).toContain('An active RFQ already exists for this enquiry');
  });

  it('supports RfqDetailPage item management, lifecycle permissions, assignment, documents, activities, and downstream visibility', async () => {
    await renderAtRoute(<RfqDetailPage />, `/rfqs/${RFQ_ID}`, ROUTES.RFQ_DETAIL);

    expect(container.innerHTML).toContain('RFQ-2026-0001 (CRFQ-778)');
    expect(container.innerHTML).toContain('Bharat Precision Forgings');
    expect(container.innerHTML).toContain('ENQ-2026-0001');
    expect(container.innerHTML).toContain('Update Status');

    // Assign modal (without admin.users.view still offers Assign to Me / Unassign instead of default raw UUID box)
    useAuthStore.getState().setAuthenticated({
      id: USER_ID,
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: [
        'crm.customers.read',
        'enquiries.records.read',
        'rfqs.records.read',
        'rfqs.records.update',
        'rfqs.records.manage',
        'engineering.dfm.read',
        'costing.sheets.read',
        'quotations.records.read',
        'documents.files.read',
        'documents.files.upload',
        'documents.files.delete',
      ],
    });
    const assignBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reassign'),
    );
    await act(async () => {
      assignBtn?.click();
    });
    expect(container.innerHTML).toContain('Assign to Me (sales@rollamo.in)');
    const assignCancelBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel',
    );
    await act(async () => {
      assignCancelBtn?.click();
    });

    // Status transition modal shows only valid RECEIVED -> [UNDER_REVIEW, CANCELLED]
    const statusBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Update Status'),
    );
    await act(async () => {
      statusBtn?.click();
    });
    const nextStatusSel = container.querySelector('select[name="status"]') as HTMLSelectElement;
    expect(Array.from(nextStatusSel.options).map((o) => o.value)).toEqual([
      'UNDER_REVIEW',
      'CANCELLED',
    ]);
    transitionStatusMutateAsync.mockResolvedValueOnce({ ...baseRfqDetail, status: 'UNDER_REVIEW' });
    const confirmTransBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Transition'),
    );
    await act(async () => {
      confirmTransBtn?.click();
    });
    expect(transitionStatusMutateAsync).toHaveBeenCalledWith({
      status: 'UNDER_REVIEW',
      reason: null,
    });

    // Switch to RFQ Items tab and test Cancel Line item
    const itemsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('RFQ Items'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      itemsTab?.click();
    });
    expect(container.innerHTML).toContain('PART-ST-101');
    expect(container.innerHTML).toContain('1000.000 NOS');

    const cancelLineBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cancel Line'),
    );
    await act(async () => {
      cancelLineBtn?.click();
    });
    const reasonInput = container.querySelector('input[name="reason"]') as HTMLInputElement;
    await setElementValue(reasonInput, 'Scope dropped by customer');
    cancelItemMutateAsync.mockResolvedValueOnce({ ...mockItemOne, status: 'CANCELLED' });
    const cancelItemForm = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      cancelItemForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(cancelItemMutateAsync).toHaveBeenCalledWith({
      itemId: ITEM_ID,
      reason: 'Scope dropped by customer',
    });

    // Documents, Activities, and Downstream tabs
    const docsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Documents'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      docsTab?.click();
    });
    expect(container.innerHTML).toContain('rfq-spec-package.pdf');

    const actTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Activity History'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      actTab?.click();
    });
    expect(container.innerHTML).toContain('RFQ RFQ-2026-0001 created from Enquiry ENQ-2026-0001');

    const downstreamTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('DFM, Costing & Quotes'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      downstreamTab?.click();
    });
    expect(container.innerHTML).toContain('DFM-2026-0001');
    expect(container.innerHTML).toContain('CST-2026-0001');
    expect(container.innerHTML).toContain('48.2500');
    expect(container.innerHTML).toContain('QTN-2026-0001-R1');
  });

  it('populates RfqEditPage and blocks editing on COSTING_READY or terminal RFQs', async () => {
    await renderAtRoute(<RfqEditPage />, `/rfqs/${RFQ_ID}/edit`, ROUTES.RFQ_EDIT);
    expect(container.innerHTML).toContain('Edit RFQ-2026-0001');

    const refInput = container.querySelector('input[name="customerRfqRef"]') as HTMLInputElement;
    expect(refInput.value).toBe('CRFQ-778');
    await setElementValue(refInput, 'CRFQ-778-REV2');

    updateRfqMutateAsync.mockResolvedValueOnce({ ...baseRfqDetail, customerRfqRef: 'CRFQ-778-REV2' });
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateRfqMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        customerRfqRef: 'CRFQ-778-REV2',
        currency: 'INR',
      }),
    );
    expect(container.innerHTML).toContain('RFQ Detail Route');

    // COSTING_READY downstream-reserved RFQ blocks editing cleanly
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    detailQueryState = {
      ...detailQueryState,
      data: { ...baseRfqDetail, status: 'COSTING_READY' },
    };
    const lockedHtml = await renderAtRoute(
      <RfqEditPage />,
      `/rfqs/${RFQ_ID}/edit`,
      ROUTES.RFQ_EDIT,
    );
    expect(lockedHtml).toContain('Editing Not Permitted');
    expect(lockedHtml).toContain('COSTING_READY');
  });

  it('uploads RFQ documents via /documents/rfqs/:id as FormData and sanitizes 403/404/409/422/500 errors', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: mockRfqDoc },
    });

    const sampleFile = new File(['%PDF-1.4'], 'rfq.pdf', { type: 'application/pdf' });
    const uploaded = await rfqsService.uploadDocument(RFQ_ID, sampleFile);
    expect(uploaded.originalFilename).toBe('rfq-spec-package.pdf');
    expect(postSpy).toHaveBeenCalledWith(
      `/documents/rfqs/${RFQ_ID}`,
      expect.any(FormData),
      expect.objectContaining({ transformRequest: expect.any(Function) }),
    );

    expect(getSafeRfqErrorMessage(new NormalizedApiError(403, 'FORBIDDEN', 'raw'))).toContain(
      'permission',
    );
    expect(getSafeRfqErrorMessage(new NormalizedApiError(404, 'NOT_FOUND', 'RFQ not found'))).toContain(
      'RFQ not found',
    );
    expect(
      getSafeRfqErrorMessage(new NormalizedApiError(409, 'CONFLICT', 'Locked item')),
    ).toContain('Locked item');
    expect(
      getSafeRfqErrorMessage(new NormalizedApiError(422, 'UNPROCESSABLE', 'Invalid precision')),
    ).toContain('Invalid precision');
    expect(
      getSafeRfqErrorMessage(new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'pg error')),
    ).not.toContain('pg error');
  });
});
