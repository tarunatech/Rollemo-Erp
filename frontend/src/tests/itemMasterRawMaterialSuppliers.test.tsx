import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@/app/router/routes';
import { RawMaterialDetailPage } from '@/modules/item-master/pages/RawMaterialDetailPage';
import { itemMasterService } from '@/modules/item-master/services/itemMaster.service';
import { vendorsService } from '@/modules/vendors/services/vendors.service';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/item-master/services/itemMaster.service', () => ({
  itemMasterService: {
    listRawMaterials: vi.fn(),
    getRawMaterialById: vi.fn(),
    createRawMaterial: vi.fn(),
    updateRawMaterial: vi.fn(),
    listRawMaterialSizes: vi.fn(),
    createRawMaterialSizes: vi.fn(),
    updateRawMaterialSize: vi.fn(),
    listRawMaterialSuppliers: vi.fn(),
    createRawMaterialSupplier: vi.fn(),
    updateRawMaterialSupplier: vi.fn(),
  },
}));

vi.mock('@/modules/vendors/services/vendors.service', () => ({
  vendorsService: {
    listVendors: vi.fn(),
  },
}));

const VENDOR_ID_1 = '99999999-9999-4999-8999-999999999999';

const mockMaterialDetail = {
  id: 'rm-1',
  materialGrade: 'EN1A',
  materialNumber: '1.0715',
  description: 'EN1A Bright Bar',
  isActive: true,
  createdAt: '2026-03-01T10:00:00Z',
  updatedAt: '2026-03-02T10:00:00Z',
  sizes: [],
  suppliers: [],
};

const mockSuppliersResponse = {
  data: [
    {
      id: 'sup-1',
      rawMaterialId: 'rm-1',
      rawMaterialSizeId: null,
      sizeLabel: null,
      matchStatus: 'VERIFIED' as const,
      rawSupplierText: 'Apex Tool Steels Pvt Ltd',
      isActive: true,
      vendor: {
        id: VENDOR_ID_1,
        vendorCode: 'VND-00001',
        displayName: 'Apex Tool Steels',
        legalName: 'Apex Tool Steels Pvt Ltd',
        gstin: '24AABCA1234F1Z5',
        status: 'ACTIVE' as const,
      },
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
    {
      id: 'sup-2',
      rawMaterialId: 'rm-1',
      rawMaterialSizeId: null,
      sizeLabel: null,
      matchStatus: 'NEEDS_REVIEW' as const,
      rawSupplierText: 'Unmatched Steel Co',
      isActive: true,
      vendor: null,
      createdAt: '2026-03-02T10:00:00Z',
      updatedAt: '2026-03-02T10:00:00Z',
    },
  ],
  meta: {
    page: 1,
    limit: 25,
    total: 2,
    totalPages: 1,
  },
};

function setUserPermissions(permissions: string[]) {
  useAuthStore.getState().setAuthenticated({
    id: 'user-1',
    email: 'eng@rollamo.local',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r1', code: 'ENGINEER', name: 'Engineer' }],
    permissions,
  });
}

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('Item Master - Raw Material Supplier Management Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    vi.mocked(itemMasterService.getRawMaterialById).mockResolvedValue(mockMaterialDetail);
    vi.mocked(itemMasterService.listRawMaterialSuppliers).mockResolvedValue(mockSuppliersResponse);
    vi.mocked(vendorsService.listVendors).mockResolvedValue({
      data: [
        {
          id: VENDOR_ID_1,
          vendorCode: 'VND-00001',
          legalName: 'Apex Tool Steels Pvt Ltd',
          displayName: 'Apex Tool Steels',
          categoryId: 'cat-1',
          categoryName: 'Raw Material Supplier',
          vendorType: 'MANUFACTURER',
          gstin: '24AABCA1234F1Z5',
          status: 'ACTIVE',
          primaryContactName: null,
          primaryContactPhone: null,
          primaryCity: null,
          primaryState: null,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function renderAndOpenSuppliersTab() {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/item-master/raw-materials/rm-1']}>
            <Routes>
              <Route
                path={ROUTES.ITEM_MASTER_RAW_MATERIAL_DETAIL}
                element={<RawMaterialDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(itemMasterService.listRawMaterialSuppliers).not.toHaveBeenCalled();

    const suppliersTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Suppliers'),
    ) as HTMLButtonElement;
    expect(suppliersTab).toBeDefined();

    await act(async () => {
      suppliersTab.click();
    });
    await flushPromises();
  }

  it('loads suppliers lazily and renders vendor, GSTIN, VERIFIED, and NEEDS_REVIEW columns', async () => {
    setUserPermissions(['item_master.raw_materials.view']);
    await renderAndOpenSuppliersTab();

    expect(itemMasterService.listRawMaterialSuppliers).toHaveBeenCalledWith(
      'rm-1',
      expect.objectContaining({ page: 1, limit: 25, isActive: 'true' }),
    );
    expect(container.textContent).toContain('Apex Tool Steels');
    expect(container.textContent).toContain('24AABCA1234F1Z5');
    expect(container.textContent).toContain('VERIFIED');
    expect(container.textContent).toContain('Unmatched Steel Co');
    expect(container.textContent).toContain('NEEDS_REVIEW');
    expect(container.textContent).not.toContain('Add Supplier');
  });

  it('allows linking an existing vendor (VERIFIED, sizeId null) when user has vendor view permission', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
      'vendors.vendor.view',
    ]);
    vi.mocked(itemMasterService.createRawMaterialSupplier).mockResolvedValue({
      id: 'sup-new',
      rawMaterialId: 'rm-1',
      rawMaterialSizeId: null,
      vendorId: VENDOR_ID_1,
      rawSupplierText: 'Apex Tool Steels',
      matchStatus: 'VERIFIED',
      isActive: true,
      createdAt: '2026-03-03T10:00:00Z',
      updatedAt: '2026-03-03T10:00:00Z',
    });

    await renderAndOpenSuppliersTab();

    const addBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Add Supplier',
    );
    await act(async () => {
      addBtn!.click();
    });
    await flushPromises();

    expect(vendorsService.listVendors).toHaveBeenCalled();

    const vendorSelect = container.querySelector('select[name="vendorId"]') as HTMLSelectElement;
    const textInput = container.querySelector(
      'textarea[name="rawSupplierText"]',
    ) as HTMLTextAreaElement;

    await act(async () => {
      setNativeValue(vendorSelect, VENDOR_ID_1);
      setNativeValue(textInput, 'Apex Tool Steels');
    });

    const form = container.querySelector('#raw-material-supplier-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterialSupplier).toHaveBeenCalledWith('rm-1', {
      vendorId: VENDOR_ID_1,
      sizeId: null,
      rawSupplierText: 'Apex Tool Steels',
      matchStatus: 'VERIFIED',
    });
  });

  it('does not fetch vendors without vendor permission and allows adding unmatched supplier (NEEDS_REVIEW)', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
    ]);
    vi.mocked(itemMasterService.createRawMaterialSupplier).mockResolvedValue({
      id: 'sup-unmatched',
      rawMaterialId: 'rm-1',
      rawMaterialSizeId: null,
      vendorId: null,
      rawSupplierText: 'Local Steel Traders',
      matchStatus: 'NEEDS_REVIEW',
      isActive: true,
      createdAt: '2026-03-03T10:00:00Z',
      updatedAt: '2026-03-03T10:00:00Z',
    });

    await renderAndOpenSuppliersTab();

    const addBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Add Supplier',
    );
    await act(async () => {
      addBtn!.click();
    });
    await flushPromises();

    expect(vendorsService.listVendors).not.toHaveBeenCalled();
    expect(container.querySelector('select[name="vendorId"]')).toBeNull();

    const textInput = container.querySelector(
      'textarea[name="rawSupplierText"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textInput, 'Local Steel Traders');
    });

    const form = container.querySelector('#raw-material-supplier-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterialSupplier).toHaveBeenCalledWith('rm-1', {
      vendorId: null,
      sizeId: null,
      rawSupplierText: 'Local Steel Traders',
      matchStatus: 'NEEDS_REVIEW',
    });
  });

  it('supports matchStatus filtering, editing, and soft deactivation', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.update',
    ]);
    vi.mocked(itemMasterService.updateRawMaterialSupplier).mockResolvedValue({
      id: 'sup-2',
      rawMaterialId: 'rm-1',
      rawMaterialSizeId: null,
      vendorId: null,
      rawSupplierText: 'Updated Unmatched Co',
      matchStatus: 'NEEDS_REVIEW',
      isActive: false,
      createdAt: '2026-03-02T10:00:00Z',
      updatedAt: '2026-03-04T10:00:00Z',
    });

    await renderAndOpenSuppliersTab();

    // Filter by NEEDS_REVIEW
    const matchFilter = container.querySelector(
      'select[aria-label="Filter by match status"]',
    ) as HTMLSelectElement;
    await act(async () => {
      setNativeValue(matchFilter, 'NEEDS_REVIEW');
    });
    await flushPromises();

    expect(itemMasterService.listRawMaterialSuppliers).toHaveBeenLastCalledWith(
      'rm-1',
      expect.objectContaining({ matchStatus: 'NEEDS_REVIEW', page: 1 }),
    );

    // Edit unmatched supplier
    const editBtn = container.querySelector(
      'button[aria-label="Edit supplier Unmatched Steel Co"]',
    ) as HTMLButtonElement;
    await act(async () => {
      editBtn.click();
    });

    const textInput = container.querySelector(
      'textarea[name="rawSupplierText"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textInput, 'Updated Unmatched Co');
    });

    const form = container.querySelector('#raw-material-supplier-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.updateRawMaterialSupplier).toHaveBeenCalledWith('rm-1', 'sup-2', {
      vendorId: null,
      sizeId: null,
      rawSupplierText: 'Updated Unmatched Co',
      matchStatus: 'NEEDS_REVIEW',
    });

    // Deactivate supplier
    const deactivateBtn = container.querySelector(
      'button[aria-label="Deactivate supplier Unmatched Steel Co"]',
    ) as HTMLButtonElement;
    await act(async () => {
      deactivateBtn.click();
    });

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Deactivate'),
    );
    await act(async () => {
      confirmBtn!.click();
    });
    await flushPromises();

    expect(itemMasterService.updateRawMaterialSupplier).toHaveBeenLastCalledWith('rm-1', 'sup-2', {
      isActive: false,
    });
  });
});
