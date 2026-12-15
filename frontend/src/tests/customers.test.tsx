import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { CustomerCreatePage } from '@/modules/customers/pages/CustomerCreatePage';
import { CustomerDetailPage } from '@/modules/customers/pages/CustomerDetailPage';
import { CustomerEditPage } from '@/modules/customers/pages/CustomerEditPage';
import { CustomersListPage } from '@/modules/customers/pages/CustomersListPage';
import { customersService } from '@/modules/customers/services/customers.service';
import type {
  CustomerContactRecord,
  CustomerDetailRecord,
  CustomerDocumentRecord,
  CustomerListFilters,
  CustomerRecord,
} from '@/modules/customers/types/customers.types';
import { getSafeCustomerErrorMessage } from '@/modules/customers/utils/customerApiError';
import { apiClient } from '@/services/api/apiClient';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockCustomerOne: CustomerRecord = {
  id: 'cust-1111-4111-8111-111111111111',
  customerCode: 'CUST-001',
  name: 'Bharat Precision Forgings',
  legalName: 'Bharat Precision Forgings Pvt. Ltd.',
  customerType: 'ACTIVE_CUSTOMER',
  gstin: '27AABCB1234F1Z5',
  taxRegistrationNumber: null,
  pan: 'AABCB1234F',
  billingAddress: 'Plot A-14, Bhosari MIDC',
  billingCity: 'Pune',
  billingState: 'Maharashtra',
  billingCountry: 'India',
  billingPostalCode: '411026',
  shippingAddress: 'Gate 2, Bhosari MIDC',
  shippingCity: 'Pune',
  shippingState: 'Maharashtra',
  shippingCountry: 'India',
  shippingPostalCode: '411026',
  currency: 'INR',
  paymentTerms: 'Net 30 Days',
  creditDays: 30,
  isActive: true,
  createdBy: 'u1',
  updatedBy: 'u1',
  createdAt: '2026-03-01T10:00:00Z',
  updatedAt: '2026-03-02T10:00:00Z',
};

const mockContactPrimary: CustomerContactRecord = {
  id: 'cont-1',
  customerId: mockCustomerOne.id,
  name: 'Suresh Kulkarni',
  designation: 'Head of Procurement',
  email: 'suresh@bharatforgings.in',
  phone: '+91 9822011223',
  isPrimary: true,
  isActive: true,
  createdBy: 'u1',
  updatedBy: 'u1',
  createdAt: '2026-03-01T10:05:00Z',
  updatedAt: '2026-03-01T10:05:00Z',
};

const mockContactSecondary: CustomerContactRecord = {
  id: 'cont-2',
  customerId: mockCustomerOne.id,
  name: 'Meera Joshi',
  designation: 'Quality Lead',
  email: 'meera@bharatforgings.in',
  phone: '+91 9822011299',
  isPrimary: false,
  isActive: true,
  createdBy: 'u1',
  updatedBy: 'u1',
  createdAt: '2026-03-01T10:06:00Z',
  updatedAt: '2026-03-01T10:06:00Z',
};

const mockCustomerDetail: CustomerDetailRecord = {
  ...mockCustomerOne,
  contacts: [mockContactPrimary, mockContactSecondary],
};

const mockDocument: CustomerDocumentRecord = {
  id: 'doc-1',
  originalFilename: 'gst-certificate.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 24576,
  sha256Checksum: 'abcdef123456',
  storageProvider: 'local',
  uploadedBy: 'u1',
  uploadedAt: '2026-03-01T12:00:00Z',
  isActive: true,
  ownerType: 'CUSTOMER',
  ownerId: mockCustomerOne.id,
};

let listQueryState = {
  data: {
    data: [mockCustomerOne],
    meta: { page: 1, limit: 25, total: 2, totalPages: 2 },
  },
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let detailQueryState = {
  data: mockCustomerDetail as CustomerDetailRecord | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null as unknown,
  refetch: vi.fn(),
};

let lastListFilters: CustomerListFilters | null = null;
const createMutateAsync = vi.fn();
const updateMutateAsync = vi.fn();
const createContactMutateAsync = vi.fn();
const updateContactMutateAsync = vi.fn();
const setPrimaryContactMutateAsync = vi.fn();
const deactivateContactMutateAsync = vi.fn();
const uploadDocumentMutateAsync = vi.fn();
const deleteDocumentMutateAsync = vi.fn();
let createIsPending = false;

vi.mock('@/modules/customers/hooks/useCustomers', () => ({
  useCustomersListQuery: (filters: CustomerListFilters) => {
    lastListFilters = filters;
    return listQueryState;
  },
  useCustomerDetailQuery: () => detailQueryState,
  useCreateCustomerMutation: () => ({
    mutateAsync: createMutateAsync,
    isPending: createIsPending,
  }),
  useUpdateCustomerMutation: () => ({
    mutateAsync: updateMutateAsync,
    isPending: false,
  }),
  useCustomerContactsQuery: () => ({
    data: [mockContactPrimary, mockContactSecondary],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCustomerContactMutations: () => ({
    createContact: { mutateAsync: createContactMutateAsync, isPending: false },
    updateContact: { mutateAsync: updateContactMutateAsync, isPending: false },
    setPrimaryContact: { mutateAsync: setPrimaryContactMutateAsync, isPending: false },
    deactivateContact: { mutateAsync: deactivateContactMutateAsync, isPending: false },
  }),
  useCustomerDocumentsQuery: () => ({
    data: {
      data: [mockDocument],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCustomerDocumentMutations: () => ({
    uploadDocument: { mutateAsync: uploadDocumentMutateAsync, isPending: false },
    deleteDocument: { mutateAsync: deleteDocumentMutateAsync, isPending: false },
  }),
  useCustomerRelatedRecordsQuery: () => ({
    data: {
      enquiries: {
        data: [
          {
            id: 'enq-1',
            enquiryNumber: 'ENQ-2026-0001',
            subject: 'Progressive Die Tooling',
            status: 'IN_REVIEW',
            priority: 'HIGH',
            receivedAt: '2026-03-02T09:00:00Z',
          },
        ],
        meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      },
      rfqs: {
        data: [],
        meta: { page: 1, limit: 10, total: 0, totalPages: 1 },
      },
      quotations: {
        data: [
          {
            id: 'quo-1',
            quotationNumber: 'QTN-2026-0001',
            revisionNumber: 1,
            displayNumber: 'QTN-2026-0001-R1',
            status: 'ISSUED',
            currencyCode: 'INR',
            grandTotal: '125000.00',
            issueDate: '2026-03-05',
          },
        ],
        meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

async function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  descriptor?.set?.call(input, value);
  await act(async () => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('Customer Management Frontend (Phase 2H)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderAtRoute = async (
    ui: React.ReactElement,
    initialEntry: string = ROUTES.CUSTOMERS,
    routePattern: string = '*',
  ): Promise<string> => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path={routePattern} element={ui} />
              <Route path={ROUTES.CUSTOMER_DETAIL} element={<div>Customer Detail Route</div>} />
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
        data: [mockCustomerOne],
        meta: { page: 1, limit: 25, total: 2, totalPages: 2 },
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    detailQueryState = {
      data: mockCustomerDetail,
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    lastListFilters = null;
    createIsPending = false;
    createMutateAsync.mockReset();
    updateMutateAsync.mockReset();
    createContactMutateAsync.mockReset();
    updateContactMutateAsync.mockReset();
    setPrimaryContactMutateAsync.mockReset();
    deactivateContactMutateAsync.mockReset();
    uploadDocumentMutateAsync.mockReset();
    deleteDocumentMutateAsync.mockReset();

    useAuthStore.getState().setAuthenticated({
      id: 'u1',
      email: 'sales@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'SALES_MANAGER', name: 'Sales Manager' }],
      permissions: [
        'crm.customers.read',
        'crm.customers.create',
        'crm.customers.update',
        'documents.files.read',
        'documents.files.upload',
        'documents.files.delete',
        'enquiries.records.read',
        'rfqs.records.read',
        'quotations.records.read',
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

  it('registers Customers in Commercial navigation group and enforces route RBAC', async () => {
    const navItem = MODULE_NAVIGATION.find((m) => m.id === 'customers');
    expect(navItem?.path).toBe(ROUTES.CUSTOMERS);
    expect(navItem?.group).toBe('Commercial');
    expect(navItem?.permission).toBe('crm.customers.read');

    useAuthStore.getState().setAuthenticated({
      id: 'u-no-crm',
      email: 'viewer@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['vendors.vendor.view'],
    });

    const deniedHtml = await renderAtRoute(
      <ProtectedRoute requiredPermission="crm.customers.read">
        <CustomersListPage />
      </ProtectedRoute>,
      ROUTES.CUSTOMERS,
      ROUTES.CUSTOMERS,
    );
    expect(deniedHtml).toContain('Access Denied');
    expect(deniedHtml).toContain('crm.customers.read');
  });

  it('renders CustomersListPage with records, pagination, loading, empty, error states, and permission gating', async () => {
    const html = await renderAtRoute(<CustomersListPage />, ROUTES.CUSTOMERS, ROUTES.CUSTOMERS);
    expect(html).toContain('Customer Master');
    expect(html).toContain('2 Total');
    expect(html).toContain('CUST-001');
    expect(html).toContain('Bharat Precision Forgings');
    expect(html).toContain('Pune, Maharashtra');
    expect(html).toContain('27AABCB1234F1Z5');
    expect(html).toContain('Create Customer');
    expect(html).toContain('Edit');
    expect(html).toContain('Page 1 of 2');
    expect(lastListFilters?.page).toBe(1);

    // Trigger type filter select
    const typeSelect = container.querySelector(
      'select[aria-label="Filter by customer type"]',
    ) as HTMLSelectElement;
    await act(async () => {
      typeSelect.value = 'PROSPECT';
      typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(lastListFilters?.customerType).toBe('PROSPECT');

    // Read-only permissions hide Create Customer and Edit action
    useAuthStore.getState().setAuthenticated({
      id: 'u2',
      email: 'readonly@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read'],
    });
    const readOnlyHtml = await renderAtRoute(<CustomersListPage />, ROUTES.CUSTOMERS, ROUTES.CUSTOMERS);
    expect(readOnlyHtml).not.toContain('Create Customer');
    expect(readOnlyHtml).not.toContain('>Edit<');

    // Loading state
    listQueryState = { ...listQueryState, isLoading: true };
    const loadingHtml = await renderAtRoute(<CustomersListPage />, ROUTES.CUSTOMERS, ROUTES.CUSTOMERS);
    expect(loadingHtml).toContain('Loading customer directory...');

    // Filtered empty state when customerType=PROSPECT is still active
    listQueryState = {
      ...listQueryState,
      isLoading: false,
      data: { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } },
    };
    const filteredEmptyHtml = await renderAtRoute(
      <CustomersListPage />,
      `${ROUTES.CUSTOMERS}?customerType=PROSPECT`,
      ROUTES.CUSTOMERS,
    );
    expect(filteredEmptyHtml).toContain('No matching customers found');

    // Unfiltered empty state (reset root so MemoryRouter starts clean with empty searchParams)
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    const emptyHtml = await renderAtRoute(<CustomersListPage />, ROUTES.CUSTOMERS, ROUTES.CUSTOMERS);
    expect(emptyHtml).toContain('No customers registered yet');

    // Error state with Retry
    const retrySpy = vi.fn();
    listQueryState = {
      ...listQueryState,
      isLoading: false,
      isError: true,
      error: new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'Internal stack details'),
      refetch: retrySpy,
    };
    const errorHtml = await renderAtRoute(<CustomersListPage />, ROUTES.CUSTOMERS, ROUTES.CUSTOMERS);
    expect(errorHtml).toContain('A server error occurred');
    expect(errorHtml).not.toContain('Internal stack details');
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Retry'),
    );
    await act(async () => {
      retryBtn?.click();
    });
    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('validates CustomerCreatePage, copies billing address, submits customer + primary contact, and preserves data on API conflict', async () => {
    await renderAtRoute(<CustomerCreatePage />, ROUTES.CUSTOMER_CREATE, ROUTES.CUSTOMER_CREATE);

    expect(container.innerHTML).toContain('1. Basic Information');
    expect(container.innerHTML).toContain('2. Business &amp; Statutory Information');
    expect(container.innerHTML).toContain('3. Primary Contact (Optional)');
    expect(container.innerHTML).toContain('4. Billing Address');
    expect(container.innerHTML).toContain('5. Shipping Address');

    // Empty form submission blocks API call and highlights required fields
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createMutateAsync).not.toHaveBeenCalled();
    expect(container.innerHTML).toContain('Customer code must be at least 2 characters');
    expect(container.innerHTML).toContain('Customer name must be at least 2 characters');

    // Populate fields + verify Same as Billing copy button
    const codeInput = container.querySelector('input[name="customerCode"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;
    const gstinInput = container.querySelector('input[name="gstin"]') as HTMLInputElement;
    const billingCityInput = container.querySelector('input[name="billingCity"]') as HTMLInputElement;
    const contactNameInput = container.querySelector(
      'input[name="primaryContactName"]',
    ) as HTMLInputElement;
    const contactEmailInput = container.querySelector(
      'input[name="primaryContactEmail"]',
    ) as HTMLInputElement;

    await setInputValue(codeInput, 'cust-new');
    await setInputValue(nameInput, 'Precision Components Ltd');
    await setInputValue(gstinInput, '27AABCP1234F1Z5');
    await setInputValue(billingCityInput, 'Nashik');
    await setInputValue(contactNameInput, 'Anil Deshmukh');
    await setInputValue(contactEmailInput, 'anil@precision.in');

    const copyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Same as Billing'),
    );
    await act(async () => {
      copyBtn?.click();
    });
    const shippingCityInput = container.querySelector(
      'input[name="shippingCity"]',
    ) as HTMLInputElement;
    expect(shippingCityInput.value).toBe('Nashik');

    // Recoverable 409 API conflict preserves entered values and renders inline alert
    createMutateAsync.mockRejectedValueOnce(
      new NormalizedApiError(409, 'CONFLICT', 'Customer code "CUST-NEW" already exists'),
    );
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.innerHTML).toContain('Customer code "CUST-NEW" already exists');
    expect(nameInput.value).toBe('Precision Components Ltd');

    // Successful submit invokes normalized payload and navigates to detail
    createMutateAsync.mockResolvedValueOnce({
      customer: { ...mockCustomerOne, id: 'cust-new-id', customerCode: 'CUST-NEW' },
      contactWarning: null,
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(createMutateAsync).toHaveBeenLastCalledWith({
      customer: expect.objectContaining({
        customerCode: 'CUST-NEW',
        name: 'Precision Components Ltd',
        gstin: '27AABCP1234F1Z5',
        billingCity: 'Nashik',
        shippingCity: 'Nashik',
      }),
      primaryContact: {
        name: 'Anil Deshmukh',
        designation: null,
        email: 'anil@precision.in',
        phone: null,
        isPrimary: true,
        isActive: true,
      },
    });
    expect(container.innerHTML).toContain('Customer Detail Route');
  });

  it('renders CustomerDetailPage tabs, Contacts actions, Documents gating, Related Commercial records, and status toggle', async () => {
    await renderAtRoute(
      <CustomerDetailPage />,
      `/customers/${mockCustomerOne.id}`,
      ROUTES.CUSTOMER_DETAIL,
    );

    expect(container.innerHTML).toContain('Bharat Precision Forgings (CUST-001)');
    expect(container.innerHTML).toContain('Suresh Kulkarni');
    expect(container.innerHTML).toContain('Plot A-14, Bhosari MIDC');

    // Deactivate status confirmation flow
    const deactivateCustomerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Deactivate',
    );
    await act(async () => {
      deactivateCustomerBtn?.click();
    });
    expect(container.innerHTML).toContain('Deactivate Customer');
    updateMutateAsync.mockResolvedValueOnce({ ...mockCustomerOne, isActive: false });
    const confirmDeactivateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Deactivate Customer',
    );
    await act(async () => {
      confirmDeactivateBtn?.click();
    });
    expect(updateMutateAsync).toHaveBeenCalledWith({ isActive: false });

    // Switch to Contacts tab & test Set Primary
    const contactsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Contacts'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      contactsTab?.click();
    });
    expect(container.innerHTML).toContain('Meera Joshi');
    const setPrimaryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Set Primary'),
    );
    await act(async () => {
      setPrimaryBtn?.click();
    });
    expect(setPrimaryContactMutateAsync).toHaveBeenCalledWith(mockContactSecondary.id);

    // Switch to Documents tab
    const docsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Documents'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      docsTab?.click();
    });
    expect(container.innerHTML).toContain('gst-certificate.pdf');
    expect(container.innerHTML).toContain('Upload Document');

    // Switch to Related Commercial tab
    const commercialTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Related Commercial'),
    ) as HTMLButtonElement | undefined;
    await act(async () => {
      commercialTab?.click();
    });
    expect(container.innerHTML).toContain('ENQ-2026-0001');
    expect(container.innerHTML).toContain('QTN-2026-0001-R1');

    // Legacy incorrect permission names (crm.enquiries.read / crm.rfqs.read) must not grant Related Commercial access
    useAuthStore.getState().setAuthenticated({
      id: 'u-legacy-perm',
      email: 'legacy@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['crm.customers.read', 'crm.enquiries.read', 'crm.rfqs.read'],
    });
    const legacyHtml = await renderAtRoute(
      <CustomerDetailPage />,
      `/customers/${mockCustomerOne.id}`,
      ROUTES.CUSTOMER_DETAIL,
    );
    expect(legacyHtml).not.toContain('Related Commercial');
  });

  it('populates CustomerEditPage from server data and submits valid PATCH updates', async () => {
    await renderAtRoute(
      <CustomerEditPage />,
      `/customers/${mockCustomerOne.id}/edit`,
      ROUTES.CUSTOMER_EDIT,
    );

    expect(container.innerHTML).toContain('Edit Bharat Precision Forgings');
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;
    expect(nameInput.value).toBe('Bharat Precision Forgings');

    await setInputValue(nameInput, 'Bharat Precision Forgings Updated');
    updateMutateAsync.mockResolvedValueOnce({
      ...mockCustomerOne,
      name: 'Bharat Precision Forgings Updated',
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(updateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        customerCode: 'CUST-001',
        name: 'Bharat Precision Forgings Updated',
      }),
    );
    expect(container.innerHTML).toContain('Customer Detail Route');
  });

  it('uploads customer documents as multipart FormData without application/json Content-Type and sanitizes API errors', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, data: mockDocument },
    });

    const sampleFile = new File(['%PDF-1.4'], 'nda.pdf', { type: 'application/pdf' });
    const uploaded = await customersService.uploadDocument(mockCustomerOne.id, sampleFile);
    expect(uploaded.originalFilename).toBe('gst-certificate.pdf');
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [, body, config] = postSpy.mock.calls[0]!;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('file')).toBe(sampleFile);
    expect(typeof config?.transformRequest).toBe('function');

    expect(
      getSafeCustomerErrorMessage(new NormalizedApiError(401, 'UNAUTHORIZED', 'raw')),
    ).toContain('session has expired');
    expect(
      getSafeCustomerErrorMessage(new NormalizedApiError(403, 'FORBIDDEN', 'raw')),
    ).toContain('permission');
    expect(
      getSafeCustomerErrorMessage(
        new NormalizedApiError(500, 'INTERNAL_SERVER_ERROR', 'pg error SELECT * FROM secrets'),
      ),
    ).not.toContain('pg error');
  });

  it('immediately shows field-level required errors on blur and on submit for empty required fields', async () => {
    await renderAtRoute(<CustomerCreatePage />, ROUTES.CUSTOMER_CREATE, ROUTES.CUSTOMER_CREATE);

    const codeInput = container.querySelector('input[name="customerCode"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;

    // Blurring an empty required input shows its error immediately
    await act(async () => {
      codeInput.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      codeInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(container.textContent).toContain('Customer code must be at least 2 characters');

    // Submitting shows errors for all remaining empty required fields
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('Customer name must be at least 2 characters');
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
  });
});
