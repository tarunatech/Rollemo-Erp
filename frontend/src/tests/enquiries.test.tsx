import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { EnquiryCreatePage } from '@/modules/enquiries/pages/EnquiryCreatePage';
import { EnquiryDetailPage } from '@/modules/enquiries/pages/EnquiryDetailPage';
import { EnquiryEditPage } from '@/modules/enquiries/pages/EnquiryEditPage';
import { EnquiriesListPage } from '@/modules/enquiries/pages/EnquiriesListPage';
import { enquiriesService } from '@/modules/enquiries/services/enquiries.service';
import type {
  CommercialActivityRecord,
  EnquiryDetailRecord,
  EnquiryDocumentRecord,
  EnquiryListFilters,
  LinkedRfqSummary,
} from '@/modules/enquiries/types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '@/modules/enquiries/utils/enquiryApiError';
import { apiClient } from '@/services/api/apiClient';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
const ENQUIRY_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';

const baseEnquiry: EnquiryDetailRecord = {
  id: ENQUIRY_ID,
  enquiryNumber: 'ENQ-2026-0001',
  customerId: CUSTOMER_ID,
  contactId: CONTACT_ID,
  subject: 'Progressive Stamping Die for Stator Core',
  description: 'Need feasibility and costing for 400-ton press line.',
  source: 'EMAIL',
  priority: 'HIGH',
  status: 'NEW',
  assignedToUserId: USER_ID,
  receivedAt: '2026-03-01T00:00:00.000Z',
  targetQuoteDate: '2026-03-10T00:00:00.000Z',
  closureReason: null,
  closedAt: null,
  closedByUserId: null,
  createdBy: USER_ID,
  updatedBy: USER_ID,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-03-01T09:00:00.000Z',
  customer: {
    id: CUSTOMER_ID,
    customerCode: 'CUST-001',
    name: 'Bharat Precision Forgings',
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
  assignedTo: {
    id: USER_ID,
    email: 'sales@rollamo.in',
  },
};

const mockActivity: CommercialActivityRecord = {
  id: 'act-1',
  enquiryId: ENQUIRY_ID,
  rfqId: null,
  activityType: 'STATUS_CHANGE',
  summary: 'Enquiry ENQ-2026-0001 created with status NEW',
  details: 'Assigned to sales@rollamo.in',
  occurredAt: '2026-03-01T09:00:00.000Z',
  createdByUserId: USER_ID,
  createdByEmail: 'sales@rollamo.in',
  createdAt: '2026-03-01T09:00:00.000Z',
};

const mockEnquiryDoc: EnquiryDocumentRecord = {
  id: 'doc-enq-1',
  originalFilename: 'stator-drawing-rev1.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 51200,
  sha256Checksum: 'deadbeef1234',
  storageProvider: 'local',
  uploadedBy: USER_ID,
  uploadedAt: '2026-03-01T10:00:00.000Z',
  isActive: true,
  ownerType: 'ENQUIRY',
  ownerId: ENQUIRY_ID,
};

let listQueryState = {
  data: {
    data: [baseEnquiry],
    meta: { page: 1, limit: 20, total: 2, totalPages: 2 },
  },
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let detailQueryState = {
  data: baseEnquiry as EnquiryDetailRecord | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let linkedRfqsState: LinkedRfqSummary[] = [];
let lastListFilters: EnquiryListFilters | null = null;
const createMutateAsync = vi.fn();
const updateMutateAsync = vi.fn();
const assignMutateAsync = vi.fn();
const transitionStatusMutateAsync = vi.fn();
const closeMutateAsync = vi.fn();
const convertToRfqMutateAsync = vi.fn();
const uploadDocumentMutateAsync = vi.fn();
const deleteDocumentMutateAsync = vi.fn();

vi.mock('@/modules/enquiries/hooks/useEnquiries', () => ({
  useEnquiriesListQuery: (filters: EnquiryListFilters) => {
    lastListFilters = filters;
    return listQueryState;
  },
  useEnquiryDetailQuery: () => detailQueryState,
  useEnquiryActivitiesQuery: () => ({
    data: {
      data: [mockActivity],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useEnquiryLinkedRfqsQuery: () => ({
    data: {
      data: linkedRfqsState,
      meta: { page: 1, limit: 10, total: linkedRfqsState.length, totalPages: 1 },
    },
    isLoading: false,
  }),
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
  useCreateEnquiryMutation: () => ({
    mutateAsync: createMutateAsync,
    isPending: false,
  }),
  useUpdateEnquiryMutation: () => ({
    mutateAsync: updateMutateAsync,
    isPending: false,
  }),
  useEnquiryLifecycleMutations: () => ({
    assignEnquiry: { mutateAsync: assignMutateAsync, isPending: false },
    transitionStatus: { mutateAsync: transitionStatusMutateAsync, isPending: false },
    closeEnquiry: { mutateAsync: closeMutateAsync, isPending: false },
    convertToRfq: { mutateAsync: convertToRfqMutateAsync, isPending: false },
  }),
  useEnquiryDocumentsQuery: () => ({
    data: {
      data: [mockEnquiryDoc],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useEnquiryDocumentMutations: () => ({
    uploadDocument: { mutateAsync: uploadDocumentMutateAsync, isPending: false },
    deleteDocument: { mutateAsync: deleteDocumentMutateAsync, isPending: false },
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

describe('Enquiry Management Frontend (Phase 2I)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderAtRoute = async (
    ui: React.ReactElement,
    initialEntry: string = ROUTES.ENQUIRIES,
    routePattern: string = '*',
  ): Promise<string> => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path={routePattern} element={ui} />
              <Route path={ROUTES.ENQUIRY_DETAIL} element={<div>Enquiry Detail Route</div>} />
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
        data: [baseEnquiry],
        meta: { page: 1, limit: 20, total: 2, totalPages: 2 },
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    detailQueryState = {
      data: baseEnquiry,
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    linkedRfqsState = [];
    lastListFilters = null;
    createMutateAsync.mockReset();
    updateMutateAsync.mockReset();
    assignMutateAsync.mockReset();
    transitionStatusMutateAsync.mockReset();
    closeMutateAsync.mockReset();
    convertToRfqMutateAsync.mockReset();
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
        'enquiries.records.create',
        'enquiries.records.update',
        'enquiries.records.assign',
        'enquiries.records.close',
        'rfqs.records.read',
        'rfqs.records.create',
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

  it('registers Enquiries in Commercial navigation and enforces enquiry RBAC routes', async () => {
    const navItem = MODULE_NAVIGATION.find((m) => m.id === 'enquiries');
    expect(navItem?.path).toBe(ROUTES.ENQUIRIES);
    expect(navItem?.group).toBe('Commercial');
    expect(navItem?.permission).toBe('enquiries.records.read');

    useAuthStore.getState().setAuthenticated({
      id: 'u-no-enq',
      email: 'finance@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read'],
    });

    const deniedHtml = await renderAtRoute(
      <ProtectedRoute requiredPermission="enquiries.records.read">
        <EnquiriesListPage />
      </ProtectedRoute>,
      ROUTES.ENQUIRIES,
      ROUTES.ENQUIRIES,
    );
    expect(deniedHtml).toContain('Access Denied');
    expect(deniedHtml).toContain('enquiries.records.read');
  });

  it('renders EnquiriesListPage with filters, pagination, permission gating, loading, empty, and error states', async () => {
    const html = await renderAtRoute(<EnquiriesListPage />, ROUTES.ENQUIRIES, ROUTES.ENQUIRIES);
    expect(html).toContain('Enquiry Register');
    expect(html).toContain('2 Total');
    expect(html).toContain('ENQ-2026-0001');
    expect(html).toContain('Progressive Stamping Die for Stator Core');
    expect(html).toContain('Bharat Precision Forgings');
    expect(html).toContain('Create Enquiry');
    expect(html).toContain('Page 1 of 2');
    expect(lastListFilters?.page).toBe(1);

    const statusSelect = container.querySelector(
      'select[aria-label="Filter by enquiry status"]',
    ) as HTMLSelectElement;
    await setElementValue(statusSelect, 'IN_REVIEW');
    expect(lastListFilters?.status).toBe('IN_REVIEW');

    // Read-only permission hides Create & Edit
    useAuthStore.getState().setAuthenticated({
      id: 'u-read',
      email: 'viewer@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['enquiries.records.read'],
    });
    const readOnlyHtml = await renderAtRoute(<EnquiriesListPage />, ROUTES.ENQUIRIES, ROUTES.ENQUIRIES);
    expect(readOnlyHtml).not.toContain('Create Enquiry');
    expect(readOnlyHtml).not.toContain('>Edit<');

    // Filtered empty state
    listQueryState = {
      ...listQueryState,
      data: { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } },
    };
    const filteredEmpty = await renderAtRoute(
      <EnquiriesListPage />,
      `${ROUTES.ENQUIRIES}?status=IN_REVIEW`,
      ROUTES.ENQUIRIES,
    );
    expect(filteredEmpty).toContain('No matching enquiries found');

    // Unfiltered empty state
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    const emptyHtml = await renderAtRoute(<EnquiriesListPage />, ROUTES.ENQUIRIES, ROUTES.ENQUIRIES);
    expect(emptyHtml).toContain('No enquiries logged yet');

    // Error state with Retry + masked 500 error
    const retrySpy = vi.fn();
    listQueryState = {
      ...listQueryState,
      isError: true,
      error: new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'secret sql trace'),
      refetch: retrySpy,
    };
    const errorHtml = await renderAtRoute(<EnquiriesListPage />, ROUTES.ENQUIRIES, ROUTES.ENQUIRIES);
    expect(errorHtml).toContain('A server error occurred');
    expect(errorHtml).not.toContain('secret sql trace');
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Retry'),
    );
    await act(async () => {
      retryBtn?.click();
    });
    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('validates EnquiryCreatePage customer selection, preserves values on API error, and submits valid enquiry', async () => {
    await renderAtRoute(<EnquiryCreatePage />, ROUTES.ENQUIRY_CREATE, ROUTES.ENQUIRY_CREATE);

    expect(container.innerHTML).toContain('1. Customer &amp; Contact');
    expect(container.innerHTML).toContain('2. Enquiry Details &amp; Schedule');
    expect(container.innerHTML).toContain('3. Technical Requirements &amp; Notes');
    expect(container.innerHTML).toContain('New Customer');

    // Validation blocks missing customer and subject
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createMutateAsync).not.toHaveBeenCalled();
    expect(container.innerHTML).toContain('Please select a customer');
    expect(container.innerHTML).toContain('Subject must be at least 3 characters');

    // Select customer, contact, and fill subject/description
    const customerSelect = container.querySelector('select[name="customerId"]') as HTMLSelectElement;
    await setElementValue(customerSelect, CUSTOMER_ID);

    const contactSelect = container.querySelector('select[name="contactId"]') as HTMLSelectElement;
    await setElementValue(contactSelect, CONTACT_ID);

    const subjectInput = container.querySelector('input[name="subject"]') as HTMLInputElement;
    await setElementValue(subjectInput, 'Compound Tooling Assembly');

    // Recoverable API 409/400 preserves entered subject
    createMutateAsync.mockRejectedValueOnce(
      new NormalizedApiError(400, 'VALIDATION_ERROR', 'Validation failed', {
        fieldErrors: { subject: ['Subject already logged today'] },
      }),
    );
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.innerHTML).toContain('Subject already logged today');
    expect(subjectInput.value).toBe('Compound Tooling Assembly');

    // Successful create navigates to Detail
    createMutateAsync.mockResolvedValueOnce({ ...baseEnquiry, id: 'new-enq-id' });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createMutateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        customerId: CUSTOMER_ID,
        contactId: CONTACT_ID,
        subject: 'Compound Tooling Assembly',
      }),
    );
    expect(container.innerHTML).toContain('Enquiry Detail Route');
  });

  it('supports EnquiryDetailPage lifecycle transitions, close rules, documents, activities, and RFQ conversion', async () => {
    await renderAtRoute(
      <EnquiryDetailPage />,
      `/enquiries/${ENQUIRY_ID}`,
      ROUTES.ENQUIRY_DETAIL,
    );

    expect(container.innerHTML).toContain('ENQ-2026-0001');
    expect(container.innerHTML).toContain('Bharat Precision Forgings');
    expect(container.innerHTML).toContain('Mark In Review');
    expect(container.innerHTML).toContain('Convert to RFQ');
    expect(container.innerHTML).toContain('Close Enquiry');

    // Close modal from NEW must not allow WON and must require reason for LOST
    const closeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Close Enquiry'),
    );
    await act(async () => {
      closeBtn?.click();
    });
    const outcomeSelect = container.querySelector('select[name="status"]') as HTMLSelectElement;
    expect(Array.from(outcomeSelect.options).map((o) => o.value)).toEqual([
      'LOST',
      'CLOSED',
      'CANCELLED',
    ]);
    const confirmClosureBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Closure'),
    );
    await act(async () => {
      confirmClosureBtn?.click();
    });
    expect(closeMutateAsync).not.toHaveBeenCalled();
    expect(container.innerHTML).toContain('Closure reason is required when closing an enquiry as LOST');
    const closeCancelBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel',
    );
    await act(async () => {
      closeCancelBtn?.click();
    });

    // Mark In Review transition
    const reviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mark In Review'),
    );
    await act(async () => {
      reviewBtn?.click();
    });
    transitionStatusMutateAsync.mockResolvedValueOnce({ ...baseEnquiry, status: 'IN_REVIEW' });
    const confirmReviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm In Review'),
    );
    await act(async () => {
      confirmReviewBtn?.click();
    });
    expect(transitionStatusMutateAsync).toHaveBeenCalledWith({
      status: 'IN_REVIEW',
      reason: null,
    });

    // Switch to Documents and Activity History tabs
    const docsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Documents'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      docsTab?.click();
    });
    expect(container.innerHTML).toContain('stator-drawing-rev1.pdf');

    const activityTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Activity History'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      activityTab?.click();
    });
    expect(container.innerHTML).toContain('Enquiry ENQ-2026-0001 created with status NEW');

    const overviewTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Overview'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      overviewTab?.click();
    });

    // Convert to RFQ flow & duplicate conversion conflict guard -> navigates to RFQ Detail
    const convertBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Convert to RFQ'),
    );
    await act(async () => {
      convertBtn?.click();
    });
    expect(container.innerHTML).toContain('Convert ENQ-2026-0001 to RFQ');

    // Simulate 409 conflict first (preserves modal and reports error)
    convertToRfqMutateAsync.mockRejectedValueOnce(
      new NormalizedApiError(409, 'CONFLICT', 'An active RFQ already exists for this enquiry'),
    );
    const convertForm = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      convertForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.innerHTML).toContain('An active RFQ already exists for this enquiry');

    // Now succeed conversion -> navigates directly to created RFQ detail route
    convertToRfqMutateAsync.mockResolvedValueOnce({
      id: 'rfq-created-1',
      rfqNumber: 'RFQ-2026-0001',
      customerRfqRef: null,
      customerId: CUSTOMER_ID,
      enquiryId: ENQUIRY_ID,
      status: 'RECEIVED',
      rfqDate: '2026-03-02T00:00:00.000Z',
      submissionDeadline: null,
      currency: 'INR',
      createdAt: '2026-03-02T00:00:00.000Z',
    });
    await act(async () => {
      convertForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(convertToRfqMutateAsync).toHaveBeenCalledTimes(2);
    expect(container.innerHTML).toContain('RFQ Detail Route');
  });

  it('locks customer edits on progressed enquiries and blocks editing on terminal enquiries', async () => {
    detailQueryState = {
      ...detailQueryState,
      data: { ...baseEnquiry, status: 'RFQ_CREATED' },
    };
    await renderAtRoute(
      <EnquiryEditPage />,
      `/enquiries/${ENQUIRY_ID}/edit`,
      ROUTES.ENQUIRY_EDIT,
    );
    expect(container.innerHTML).toContain(
      'Customer cannot be reassigned after lifecycle progression to RFQ_CREATED.',
    );

    const subjectInput = container.querySelector('input[name="subject"]') as HTMLInputElement;
    await setElementValue(subjectInput, 'Updated Progressed Enquiry');
    updateMutateAsync.mockResolvedValueOnce({
      ...baseEnquiry,
      status: 'RFQ_CREATED',
      subject: 'Updated Progressed Enquiry',
    });
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateMutateAsync).toHaveBeenCalledWith(
      expect.not.objectContaining({ customerId: CUSTOMER_ID }),
    );
    expect(container.innerHTML).toContain('Enquiry Detail Route');

    // Terminal WON enquiry renders read-only guard (reset root so MemoryRouter starts at edit route)
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    detailQueryState = {
      ...detailQueryState,
      data: { ...baseEnquiry, status: 'WON', closedAt: '2026-03-08T00:00:00.000Z' },
    };
    const terminalHtml = await renderAtRoute(
      <EnquiryEditPage />,
      `/enquiries/${ENQUIRY_ID}/edit`,
      ROUTES.ENQUIRY_EDIT,
    );
    expect(terminalHtml).toContain('Editing Not Permitted');
    expect(terminalHtml).toContain('Back to Enquiry Detail');
  });

  it('uploads enquiry documents to /documents/enquiries/:id as multipart FormData and sanitizes API errors', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: mockEnquiryDoc },
    });

    const sampleFile = new File(['%PDF-1.4'], 'drawing.pdf', { type: 'application/pdf' });
    const uploaded = await enquiriesService.uploadDocument(ENQUIRY_ID, sampleFile);
    expect(uploaded.originalFilename).toBe('stator-drawing-rev1.pdf');
    expect(postSpy).toHaveBeenCalledWith(
      `/documents/enquiries/${ENQUIRY_ID}`,
      expect.any(FormData),
      expect.objectContaining({ transformRequest: expect.any(Function) }),
    );

    expect(
      getSafeEnquiryErrorMessage(new NormalizedApiError(409, 'CONFLICT', 'Duplicate RFQ')),
    ).toContain('Duplicate RFQ');
    expect(
      getSafeEnquiryErrorMessage(
        new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'pg trace'),
      ),
    ).not.toContain('pg trace');
  });
});
