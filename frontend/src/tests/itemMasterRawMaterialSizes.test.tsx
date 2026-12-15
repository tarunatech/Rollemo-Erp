import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@/app/router/routes';
import { RawMaterialDetailPage } from '@/modules/item-master/pages/RawMaterialDetailPage';
import { itemMasterService } from '@/modules/item-master/services/itemMaster.service';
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
  },
}));

const mockMaterialDetail = {
  id: 'rm-1',
  materialGrade: 'EN1A',
  materialNumber: '1.0715',
  description: 'EN1A, (H9), Bright Bar',
  isActive: true,
  createdAt: '2026-03-01T10:00:00Z',
  updatedAt: '2026-03-02T10:00:00Z',
  sizes: [
    {
      id: 'size-1',
      sizeLabel: 'Ø6.35',
      normalizedSize: 'Ø6.35',
      isActive: true,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
    {
      id: 'size-2',
      sizeLabel: 'Ø10.00',
      normalizedSize: 'Ø10.00',
      isActive: true,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
  ],
  suppliers: [],
};

const mockSizesListResponse = {
  data: [
    {
      id: 'size-1',
      rawMaterialId: 'rm-1',
      sizeLabel: 'Ø6.35',
      normalizedSize: 'Ø6.35',
      isActive: true,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
    {
      id: 'size-2',
      rawMaterialId: 'rm-1',
      sizeLabel: 'Ø10.00',
      normalizedSize: 'Ø10.00',
      isActive: true,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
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

function setNativeInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('Item Master - Stage 4.3 Raw Material Size Management Frontend', () => {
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
    vi.mocked(itemMasterService.listRawMaterialSizes).mockResolvedValue(mockSizesListResponse);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function renderDetailAndOpenSizesTab() {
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

    // Sizes should NOT be fetched before opening the Sizes tab
    expect(itemMasterService.listRawMaterialSizes).not.toHaveBeenCalled();

    const sizesTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Sizes (2)'),
    ) as HTMLButtonElement;
    expect(sizesTab).toBeDefined();

    await act(async () => {
      sizesTab.click();
    });
    await flushPromises();
  }

  it('loads sizes only when Sizes tab is opened and hides write actions without permissions', async () => {
    setUserPermissions(['item_master.raw_materials.view']);
    await renderDetailAndOpenSizesTab();

    expect(itemMasterService.listRawMaterialSizes).toHaveBeenCalledWith(
      'rm-1',
      expect.objectContaining({ page: 1, limit: 25 }),
    );
    expect(container.textContent).toContain('Ø6.35');
    expect(container.textContent).toContain('Ø10.00');
    expect(container.textContent).not.toContain('Add Size');
    expect(container.textContent).not.toContain('Bulk Add Sizes');
    expect(container.querySelector('button[aria-label="Edit size Ø6.35"]')).toBeNull();
  });

  it('supports single size creation preserving Ø symbol and trailing zeroes', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
      'item_master.raw_materials.update',
    ]);
    vi.mocked(itemMasterService.createRawMaterialSizes).mockResolvedValue([
      {
        id: 'size-3',
        rawMaterialId: 'rm-1',
        sizeLabel: 'Ø12.50',
        normalizedSize: 'Ø12.50',
        isActive: true,
        createdAt: '2026-03-03T10:00:00Z',
        updatedAt: '2026-03-03T10:00:00Z',
      },
    ]);

    await renderDetailAndOpenSizesTab();

    const addSizeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Add Size',
    );
    expect(addSizeBtn).toBeDefined();

    await act(async () => {
      addSizeBtn!.click();
    });

    const input = container.querySelector('input[name="sizeLabel"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(input, 'Ø12.50');
    });

    const form = container.querySelector('#raw-material-size-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterialSizes).toHaveBeenCalledWith('rm-1', {
      sizes: [{ sizeLabel: 'Ø12.50' }],
    });
  });

  it('validates intra-batch duplicates and submits bulk sizes in one API request', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
    ]);
    vi.mocked(itemMasterService.createRawMaterialSizes).mockResolvedValue([
      {
        id: 'size-4',
        rawMaterialId: 'rm-1',
        sizeLabel: '20',
        normalizedSize: '20',
        isActive: true,
        createdAt: '2026-03-03T10:00:00Z',
        updatedAt: '2026-03-03T10:00:00Z',
      },
      {
        id: 'size-5',
        rawMaterialId: 'rm-1',
        sizeLabel: '25',
        normalizedSize: '25',
        isActive: true,
        createdAt: '2026-03-03T10:00:00Z',
        updatedAt: '2026-03-03T10:00:00Z',
      },
    ]);

    await renderDetailAndOpenSizesTab();

    const bulkBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Bulk Add Sizes'),
    );
    expect(bulkBtn).toBeDefined();

    await act(async () => {
      bulkBtn!.click();
    });

    const row1 = container.querySelector('input[aria-label="Size label row 1"]') as HTMLInputElement;
    const row2 = container.querySelector('input[aria-label="Size label row 2"]') as HTMLInputElement;

    // Test duplicate prevention inside batch
    await act(async () => {
      setNativeInputValue(row1, '20');
      setNativeInputValue(row2, '20');
    });

    const form = container.querySelector('#bulk-raw-material-sizes-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterialSizes).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Duplicate of row 1');

    // Fix row 2 and submit valid batch
    await act(async () => {
      setNativeInputValue(row2, '25');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterialSizes).toHaveBeenCalledTimes(1);
    expect(itemMasterService.createRawMaterialSizes).toHaveBeenCalledWith('rm-1', {
      sizes: [{ sizeLabel: '20' }, { sizeLabel: '25' }],
    });
  });

  it('supports editing a size and shows 409 error when active parts block deactivation', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.update',
    ]);
    vi.mocked(itemMasterService.updateRawMaterialSize)
      .mockResolvedValueOnce({
        id: 'size-1',
        rawMaterialId: 'rm-1',
        sizeLabel: 'Ø6.50',
        normalizedSize: 'Ø6.50',
        isActive: true,
        createdAt: '2026-03-01T10:00:00Z',
        updatedAt: '2026-03-04T10:00:00Z',
      })
      .mockRejectedValueOnce({
        status: 409,
        code: 'CONFLICT',
        message: 'Cannot deactivate raw material size while active parts reference it',
      });

    await renderDetailAndOpenSizesTab();

    // Edit size Ø6.35 -> Ø6.50
    const editBtn = container.querySelector(
      'button[aria-label="Edit size Ø6.35"]',
    ) as HTMLButtonElement;
    await act(async () => {
      editBtn.click();
    });

    const input = container.querySelector('input[name="sizeLabel"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(input, 'Ø6.50');
    });

    const form = container.querySelector('#raw-material-size-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.updateRawMaterialSize).toHaveBeenCalledWith('rm-1', 'size-1', {
      sizeLabel: 'Ø6.50',
    });

    // Deactivate size Ø10.00 -> 409 conflict
    const deactivateBtn = container.querySelector(
      'button[aria-label="Deactivate size Ø10.00"]',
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

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      'Cannot deactivate raw material size while active parts reference it',
    );
  });

  it('debounces size search and passes search parameter to listRawMaterialSizes', async () => {
    vi.useFakeTimers();
    setUserPermissions(['item_master.raw_materials.view']);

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

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    const sizesTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Sizes (2)'),
    ) as HTMLButtonElement;
    await act(async () => {
      sizesTab.click();
      await vi.advanceTimersByTimeAsync(10);
    });

    const searchInput = container.querySelector(
      'input[aria-label="Search raw material sizes"]',
    ) as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(searchInput, 'Ø10.00');
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(itemMasterService.listRawMaterialSizes).toHaveBeenLastCalledWith(
      'rm-1',
      expect.objectContaining({
        page: 1,
        limit: 25,
        search: 'Ø10.00',
      }),
    );

    vi.useRealTimers();
  });
});
