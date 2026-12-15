import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { RawMaterialDetailPage } from '@/modules/item-master/pages/RawMaterialDetailPage';
import { RawMaterialsListPage } from '@/modules/item-master/pages/RawMaterialsListPage';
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

const mockListResponse = {
  data: [
    {
      id: 'rm-1',
      materialGrade: 'EN1A',
      materialNumber: '1.0715',
      description: 'EN1A, (H9), Bright Bar (BS 970 : 1955) (Cold Drawn)',
      isActive: true,
      activeSizeCount: 8,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-02T10:00:00Z',
    },
    {
      id: 'rm-2',
      materialGrade: 'EN3B',
      materialNumber: null,
      description: 'Mild Steel Bright Bar',
      isActive: false,
      activeSizeCount: 0,
      createdAt: '2026-03-01T10:00:00Z',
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

const mockDetailResponse = {
  id: 'rm-1',
  materialGrade: 'EN1A',
  materialNumber: '1.0715',
  description: 'EN1A, (H9), Bright Bar (BS 970 : 1955) (Cold Drawn)',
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
  ],
  suppliers: [],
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

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('Item Master - Raw Material Master Frontend', () => {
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

    vi.mocked(itemMasterService.listRawMaterials).mockResolvedValue(mockListResponse);
    vi.mocked(itemMasterService.getRawMaterialById).mockResolvedValue(mockDetailResponse);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  it('registers Raw Materials in sidebar navigation with view permission', () => {
    const navItem = MODULE_NAVIGATION.find((item) => item.id === 'raw-materials');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.ITEM_MASTER_RAW_MATERIALS);
    expect(navItem?.permission).toBe('item_master.raw_materials.view');
  });

  it('renders raw materials list and respects RBAC create/update visibility', async () => {
    setUserPermissions(['item_master.raw_materials.view']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_RAW_MATERIALS]}>
            <RawMaterialsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(container.textContent).toContain('EN1A');
    expect(container.textContent).toContain('1.0715');
    expect(container.textContent).toContain('EN3B');
    expect(container.textContent).not.toContain('New Raw Material');
    expect(container.querySelector('button[aria-label="Edit EN1A"]')).toBeNull();
  });

  it('shows Create/Edit actions with permissions and supports creating a raw material', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.create',
      'item_master.raw_materials.update',
    ]);
    vi.mocked(itemMasterService.createRawMaterial).mockResolvedValue({
      id: 'rm-3',
      materialGrade: 'SS431',
      materialNumber: '1.4057',
      description: 'Martensitic stainless steel',
      isActive: true,
      createdAt: '2026-03-03T10:00:00Z',
      updatedAt: '2026-03-03T10:00:00Z',
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_RAW_MATERIALS]}>
            <RawMaterialsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    const createBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New Raw Material'),
    );
    expect(createBtn).toBeDefined();
    expect(container.querySelector('button[aria-label="Edit EN1A"]')).not.toBeNull();

    await act(async () => {
      createBtn!.click();
    });

    const gradeInput = container.querySelector('input[name="materialGrade"]') as HTMLInputElement;
    const numberInput = container.querySelector('input[name="materialNumber"]') as HTMLInputElement;
    const descInput = container.querySelector('textarea[name="description"]') as HTMLTextAreaElement;

    const setNativeValue = (el: HTMLInputElement | HTMLTextAreaElement, val: string) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      setter?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    await act(async () => {
      setNativeValue(gradeInput, 'SS431');
      setNativeValue(numberInput, '1.4057');
      setNativeValue(descInput, 'Martensitic stainless steel');
    });

    const form = container.querySelector('#raw-material-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createRawMaterial).toHaveBeenCalledWith({
      materialGrade: 'SS431',
      materialNumber: '1.4057',
      description: 'Martensitic stainless steel',
    });
  });

  it('debounces search and passes filter parameters to listRawMaterials', async () => {
    vi.useFakeTimers();
    setUserPermissions(['item_master.raw_materials.view']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_RAW_MATERIALS]}>
            <RawMaterialsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(itemMasterService.listRawMaterials).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        limit: 25,
      }),
    );

    const searchInput = container.querySelector(
      'input[aria-label="Search raw materials"]',
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

    await act(async () => {
      setter?.call(searchInput, 'EN1A');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(itemMasterService.listRawMaterials).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        limit: 25,
        search: 'EN1A',
      }),
    );

    vi.useRealTimers();
  });

  it('renders detail page, reserved tabs, and displays 409 conflict message on blocked deactivation', async () => {
    setUserPermissions([
      'item_master.raw_materials.view',
      'item_master.raw_materials.update',
    ]);
    vi.mocked(itemMasterService.updateRawMaterial).mockRejectedValue({
      status: 409,
      code: 'CONFLICT',
      message: 'Cannot deactivate raw material while active parts reference it',
    });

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

    expect(container.textContent).toContain('EN1A');
    expect(container.textContent).toContain('1.0715');
    expect(container.textContent).toContain('Sizes (1)');
    expect(container.textContent).toContain('Suppliers (0)');

    const deactivateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Deactivate',
    );
    expect(deactivateBtn).toBeDefined();

    await act(async () => {
      deactivateBtn!.click();
    });

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Deactivate'),
    );
    expect(confirmBtn).toBeDefined();

    await act(async () => {
      confirmBtn!.click();
    });
    await flushPromises();

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      'Cannot deactivate raw material while active parts reference it',
    );
  });
});
