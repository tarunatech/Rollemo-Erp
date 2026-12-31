import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { VendorCreatePage } from '@/modules/vendors/pages/VendorCreatePage';
import { VendorDetailPage } from '@/modules/vendors/pages/VendorDetailPage';
import { VendorEditPage } from '@/modules/vendors/pages/VendorEditPage';
import { VendorsListPage } from '@/modules/vendors/pages/VendorsListPage';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockCategories = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'RAW_MATERIAL_SUPPLIER',
    name: 'Raw Material Supplier',
    description: null,
    isSystem: true,
    isActive: true,
  },
];

const mockVendorsList = {
  data: [
    {
      id: 'vnd-1',
      vendorCode: 'VND-00001',
      legalName: 'Apex Tool Steels Pvt Ltd',
      displayName: 'Apex Tool Steels',
      categoryId: '00000000-0000-4000-8000-000000000001',
      categoryName: 'Raw Material Supplier',
      vendorType: 'MANUFACTURER' as const,
      gstin: '24AABCA1234F1Z5',
      status: 'ACTIVE' as const,
      primaryContactName: 'Rajesh Patel',
      primaryContactPhone: '9876543210',
      primaryCity: 'Vadodara',
      primaryState: 'Gujarat',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
  meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
};

const mockVendorDetail = {
  id: 'vnd-1',
  vendorCode: 'VND-00001',
  legalName: 'Apex Tool Steels Pvt Ltd',
  displayName: 'Apex Tool Steels',
  categoryId: '00000000-0000-4000-8000-000000000001',
  vendorType: 'MANUFACTURER' as const,
  description: 'Tool steel distributor',
  website: 'https://apextools.example',
  registrationDate: '2026-01-01T00:00:00Z',
  status: 'ACTIVE' as const,
  statusReason: null,
  remarks: null,
  gstin: '24AABCA1234F1Z5',
  pan: 'AABCA1234F',
  cin: null,
  msmeNumber: null,
  msmeCategory: null,
  otherRegistrations: null,
  defaultCurrency: 'INR',
  paymentTerms: 'Net 30 Days',
  creditPeriodDays: 30,
  preferredPaymentMethod: 'NEFT' as const,
  taxInfo: null,
  tdsApplicable: false,
  commercialRemarks: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  category: mockCategories[0],
  contacts: [],
  addresses: [],
  bankAccounts: [
    {
      id: 'ba-1',
      vendorId: 'vnd-1',
      bankName: 'HDFC Bank',
      branchName: 'Alkapuri',
      accountHolderName: 'Apex Tool Steels Pvt Ltd',
      accountNumber: '**********5678',
      ifscCode: 'HDFC0000123',
      isPrimary: true,
      isActive: true,
      isMasked: true,
    },
  ],
  documents: [],
  activityHistory: [],
  procurementSummary: {
    totalPurchaseOrders: 2,
    activePurchaseOrders: 1,
    totalGrns: 1,
    recentPurchaseOrders: [
      {
        id: 'po-1',
        poNumber: 'PO-2026-000001',
        status: 'APPROVED',
        orderDate: '2026-12-26',
        grandTotalAmount: '5900.0000',
        currencyCode: 'INR',
      },
    ],
  },
};

vi.mock('@/modules/vendors/hooks/useVendors', () => ({
  useVendorCategoriesQuery: () => ({ data: mockCategories, isLoading: false }),
  useVendorsListQuery: () => ({
    data: mockVendorsList,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useVendorDetailQuery: () => ({
    data: mockVendorDetail,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCreateVendorMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateVendorMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateVendorStatusMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useVendorContactMutations: () => ({
    addContact: { mutateAsync: vi.fn(), isPending: false },
    deleteContact: { mutateAsync: vi.fn(), isPending: false },
  }),
  useVendorAddressMutations: () => ({
    addAddress: { mutateAsync: vi.fn(), isPending: false },
    deleteAddress: { mutateAsync: vi.fn(), isPending: false },
  }),
  useVendorDocumentMutations: () => ({
    uploadDocument: { mutateAsync: vi.fn(), isPending: false },
    deleteDocument: { mutateAsync: vi.fn(), isPending: false },
  }),
  useVendorBankMutations: () => ({
    addBankAccount: { mutateAsync: vi.fn(), isPending: false },
    deleteBankAccount: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

describe('Vendor Management Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderElement = async (ui: React.ReactElement): Promise<string> => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>{ui}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
    return container.innerHTML;
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    useAuthStore.getState().setAuthenticated({
      id: 'u1',
      email: 'purchase@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'PURCHASE_MANAGER', name: 'Purchase Manager' }],
      permissions: [
        'vendors.vendor.view',
        'vendors.vendor.create',
        'vendors.vendor.update',
        'vendors.vendor.deactivate',
        'purchase.orders.read',
        'purchase.grn.read',
      ],
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Vendors in Sidebar navigation and routes', () => {
    const navItem = MODULE_NAVIGATION.find((m) => m.id === 'vendors');
    expect(navItem?.path).toBe(ROUTES.VENDORS);
    expect(navItem?.group).toBe('Supply Chain');
  });

  it('renders VendorsListPage with table data and permission-gated Add Vendor button', async () => {
    const html = await renderElement(<VendorsListPage />);
    expect(html).toContain('Vendor Directory');
    expect(html).toContain('VND-00001');
    expect(html).toContain('Apex Tool Steels');
    expect(html).toContain('Add Vendor');

    useAuthStore.getState().setAuthenticated({
      id: 'u2',
      email: 'viewer@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['vendors.vendor.view'],
    });
    const readOnlyHtml = await renderElement(<VendorsListPage />);
    expect(readOnlyHtml).not.toContain('Add Vendor');
  });

  it('renders VendorCreatePage, VendorDetailPage, and VendorEditPage', async () => {
    const createHtml = await renderElement(<VendorCreatePage />);
    expect(createHtml).toContain('1. Basic Information');
    expect(createHtml).toContain('2. Contact Information');
    expect(createHtml).toContain('3. Address Information');
    expect(createHtml).toContain('4. Tax &amp; Registration Details');

    const detailHtml = await renderElement(<VendorDetailPage />);
    expect(detailHtml).toContain('Apex Tool Steels (VND-00001)');
    expect(detailHtml).toContain('Activity History');
    expect(detailHtml).toContain('Deactivate');
    expect(detailHtml).toContain('Procurement &amp; GRN Linkage');
    expect(detailHtml).toContain('PO-2026-000001');

    const editHtml = await renderElement(<VendorEditPage />);
    expect(editHtml).toContain('Edit Apex Tool Steels');
    expect(editHtml).toContain('Vendor Code: VND-00001');
  });

  it('M16-06: gates Procurement & GRN linkage on purchase.orders.read and purchase.grn.read in VendorDetailPage', async () => {
    const mountCheck = async (permissions: string[]) => {
      const box = document.createElement('div');
      document.body.appendChild(box);
      const r = createRoot(box);
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      useAuthStore.getState().setAuthenticated({
        id: 'u3',
        email: 'scoped@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [],
        permissions,
      });
      await act(async () => {
        r.render(
          <QueryClientProvider client={qc}>
            <MemoryRouter>
              <VendorDetailPage />
            </MemoryRouter>
          </QueryClientProvider>,
        );
      });
      const text = box.textContent ?? '';
      const poLink = box.querySelector('a[href="/procurement/purchase-orders/po-1"]');
      await act(async () => {
        r.unmount();
      });
      box.remove();
      return { text, hasPoLink: Boolean(poLink) };
    };

    const vendorOnly = await mountCheck(['vendors.vendor.view']);
    expect(vendorOnly.text).toContain('Apex Tool Steels');
    expect(vendorOnly.text).not.toContain('Procurement & GRN Linkage');
    expect(vendorOnly.text).not.toContain('PO-2026-000001');
    expect(vendorOnly.text).not.toContain('GRNs Recorded');
    expect(vendorOnly.hasPoLink).toBe(false);

    const poOnly = await mountCheck(['vendors.vendor.view', 'purchase.orders.read']);
    expect(poOnly.text).toContain('Procurement & GRN Linkage');
    expect(poOnly.text).toContain('PO-2026-000001');
    expect(poOnly.text).not.toContain('GRNs Recorded');
    expect(poOnly.hasPoLink).toBe(true);
  });
});
