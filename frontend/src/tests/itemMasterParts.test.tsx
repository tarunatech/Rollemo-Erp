import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { PartDetailPage } from '@/modules/item-master/pages/PartDetailPage';
import { PartsListPage } from '@/modules/item-master/pages/PartsListPage';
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
    listParts: vi.fn(),
    getPartById: vi.fn(),
    createPart: vi.fn(),
    updatePart: vi.fn(),
  },
}));

const RM_ID_1 = '11111111-1111-4111-8111-111111111111';
const RM_ID_2 = '22222222-2222-4222-8222-222222222222';
const SIZE_ID_1 = '33333333-3333-4333-8333-333333333333';
const SIZE_ID_2 = '44444444-4444-4444-8444-444444444444';
const PART_ID_1 = '55555555-5555-4555-8555-555555555555';

const mockRawMaterialsResponse = {
  data: [
    {
      id: RM_ID_1,
      materialGrade: 'EN3B',
      materialNumber: '1.0715',
      description: 'Mild Steel',
      isActive: true,
      activeSizeCount: 1,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
    {
      id: RM_ID_2,
      materialGrade: 'SS431',
      materialNumber: '1.4057',
      description: 'Stainless Steel',
      isActive: true,
      activeSizeCount: 1,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-01T10:00:00Z',
    },
  ],
  meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
};

const mockPartsListResponse = {
  data: [
    {
      id: PART_ID_1,
      serialNumber: '001',
      partNumber: '0043181',
      drawingRevision: '02',
      drawingRevisionDate: '2016-11-07',
      codeNumber: '0232',
      partDescription: 'AEGIS B15 SW MECH INPUT SHAFT',
      weightPerPieceKg: '0.3560',
      isActive: true,
      rawMaterial: {
        id: RM_ID_1,
        materialGrade: 'EN3B',
        materialNumber: '1.0715',
        isActive: true,
      },
      rawMaterialSize: {
        id: SIZE_ID_1,
        sizeLabel: 'Ø25.00',
        isActive: true,
      },
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-02T10:00:00Z',
    },
  ],
  meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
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

function setNativeInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('Item Master - Stage 4.5 Parts Master Frontend', () => {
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

    vi.mocked(itemMasterService.listRawMaterials).mockResolvedValue(mockRawMaterialsResponse);
    vi.mocked(itemMasterService.listRawMaterialSizes).mockImplementation(async (rmId) => {
      if (rmId === RM_ID_1) {
        return {
          data: [
            {
              id: SIZE_ID_1,
              rawMaterialId: RM_ID_1,
              sizeLabel: 'Ø25.00',
              normalizedSize: 'Ø25.00',
              isActive: true,
              createdAt: '2026-03-01T10:00:00Z',
              updatedAt: '2026-03-01T10:00:00Z',
            },
          ],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        };
      }
      return {
        data: [
          {
            id: SIZE_ID_2,
            rawMaterialId: RM_ID_2,
            sizeLabel: 'Ø12.50',
            normalizedSize: 'Ø12.50',
            isActive: true,
            createdAt: '2026-03-01T10:00:00Z',
            updatedAt: '2026-03-01T10:00:00Z',
          },
        ],
        meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
      };
    });
    vi.mocked(itemMasterService.listParts).mockResolvedValue(mockPartsListResponse);
    vi.mocked(itemMasterService.getPartById).mockResolvedValue(mockPartsListResponse.data[0]);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  it('registers Parts in sidebar navigation with view permission', () => {
    const navItem = MODULE_NAVIGATION.find((item) => item.id === 'parts');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.ITEM_MASTER_PARTS);
    expect(navItem?.permission).toBe('item_master.parts.view');
  });

  it('renders parts list with leading zeroes, formatted date, decimal weight, and RBAC visibility', async () => {
    setUserPermissions(['item_master.parts.view']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_PARTS]}>
            <PartsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(container.textContent).toContain('001');
    expect(container.textContent).toContain('0043181');
    expect(container.textContent).toContain('02');
    expect(container.textContent).toContain('07.11.2016');
    expect(container.textContent).toContain('0232');
    expect(container.textContent).toContain('AEGIS B15 SW MECH INPUT SHAFT');
    expect(container.textContent).toContain('EN3B');
    expect(container.textContent).toContain('Ø25.00');
    expect(container.textContent).toContain('0.3560');
    expect(container.textContent).not.toContain('New Part');
    expect(container.querySelector('button[aria-label="Edit 0043181"]')).toBeNull();
  });

  it('supports dependent material/size loading, resets size on material change, and preserves strings/weights on create', async () => {
    setUserPermissions([
      'item_master.parts.view',
      'item_master.parts.create',
      'item_master.parts.update',
    ]);
    vi.mocked(itemMasterService.createPart).mockResolvedValue({
      id: 'part-new',
      serialNumber: '009',
      partNumber: '0099123',
      drawingRevision: '01',
      drawingRevisionDate: '2026-01-15',
      codeNumber: '0450',
      partDescription: 'PRECISION SPINDLE',
      rawMaterialId: RM_ID_2,
      rawMaterialSizeId: SIZE_ID_2,
      weightPerPieceKg: '1.2500',
      isActive: true,
      createdAt: '2026-03-03T10:00:00Z',
      updatedAt: '2026-03-03T10:00:00Z',
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_PARTS]}>
            <PartsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    const newPartBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('New Part'),
    );
    expect(newPartBtn).toBeDefined();

    await act(async () => {
      newPartBtn!.click();
    });
    await flushPromises();

    const materialSelect = container.querySelector(
      'select[name="rawMaterialId"]',
    ) as HTMLSelectElement;
    const sizeSelect = container.querySelector(
      'select[name="rawMaterialSizeId"]',
    ) as HTMLSelectElement;

    // Select Material 1 -> loads sizes for RM_ID_1 -> select SIZE_ID_1
    await act(async () => {
      setNativeInputValue(materialSelect, RM_ID_1);
    });
    await flushPromises();

    expect(itemMasterService.listRawMaterialSizes).toHaveBeenCalledWith(
      RM_ID_1,
      expect.objectContaining({ isActive: 'true', limit: 100 }),
    );

    await act(async () => {
      setNativeInputValue(sizeSelect, SIZE_ID_1);
    });
    expect(sizeSelect.value).toBe(SIZE_ID_1);

    // Change to Material 2 -> clears sizeSelect and loads sizes for RM_ID_2
    await act(async () => {
      setNativeInputValue(materialSelect, RM_ID_2);
    });
    await flushPromises();

    expect(sizeSelect.value).toBe('');
    expect(itemMasterService.listRawMaterialSizes).toHaveBeenCalledWith(
      RM_ID_2,
      expect.objectContaining({ isActive: 'true', limit: 100 }),
    );

    // Fill remaining fields and submit
    await act(async () => {
      setNativeInputValue(sizeSelect, SIZE_ID_2);
      setNativeInputValue(
        container.querySelector('input[name="partNumber"]') as HTMLInputElement,
        '0099123',
      );
      setNativeInputValue(
        container.querySelector('input[name="serialNumber"]') as HTMLInputElement,
        '009',
      );
      setNativeInputValue(
        container.querySelector('input[name="drawingRevision"]') as HTMLInputElement,
        '01',
      );
      setNativeInputValue(
        container.querySelector('input[name="drawingRevisionDate"]') as HTMLInputElement,
        '2026-01-15',
      );
      setNativeInputValue(
        container.querySelector('input[name="codeNumber"]') as HTMLInputElement,
        '0450',
      );
      setNativeInputValue(
        container.querySelector('input[name="partDescription"]') as HTMLInputElement,
        'PRECISION SPINDLE',
      );
      setNativeInputValue(
        container.querySelector('input[name="weightPerPieceKg"]') as HTMLInputElement,
        '1.2500',
      );
    });

    const form = container.querySelector('#part-form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(itemMasterService.createPart).toHaveBeenCalledWith({
      serialNumber: '009',
      partNumber: '0099123',
      drawingRevision: '01',
      drawingRevisionDate: '2026-01-15',
      codeNumber: '0450',
      partDescription: 'PRECISION SPINDLE',
      rawMaterialId: RM_ID_2,
      rawMaterialSizeId: SIZE_ID_2,
      weightPerPieceKg: '1.2500',
    });
  });

  it('debounces search and passes search parameters to listParts', async () => {
    vi.useFakeTimers();
    setUserPermissions(['item_master.parts.view']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_PARTS]}>
            <PartsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    const searchInput = container.querySelector(
      'input[aria-label="Search parts"]',
    ) as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(searchInput, '0043181');
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(itemMasterService.listParts).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        limit: 25,
        search: '0043181',
      }),
    );

    vi.useRealTimers();
  });

  it('renders PartDetailPage and surfaces 409 error when deactivation fails', async () => {
    setUserPermissions(['item_master.parts.view', 'item_master.parts.update']);
    vi.mocked(itemMasterService.updatePart).mockRejectedValue({
      status: 409,
      code: 'CONFLICT',
      message: 'Part cannot be deactivated due to active references',
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`/item-master/parts/${PART_ID_1}`]}>
            <Routes>
              <Route path={ROUTES.ITEM_MASTER_PART_DETAIL} element={<PartDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(container.textContent).toContain('0043181');
    expect(container.textContent).toContain('07.11.2016');
    expect(container.textContent).toContain('0.3560 kg');
    expect(container.textContent).toContain('EN3B');
    expect(container.textContent).toContain('Ø25.00');

    const deactivateBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Deactivate',
    );
    expect(deactivateBtn).toBeDefined();

    await act(async () => {
      deactivateBtn!.click();
    });

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Deactivate'),
    );
    await act(async () => {
      confirmBtn!.click();
    });
    await flushPromises();

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Part cannot be deactivated due to active references');
  });

  it('safely renders PartsListPage, PartDetailPage, and Edit modal when rawMaterial/rawMaterialSize/weightPerPieceKg are null', async () => {
    setUserPermissions(['item_master.parts.view', 'item_master.parts.update']);
    const nullablePart = {
      id: '66666666-6666-4666-8666-666666666666',
      serialNumber: null,
      partNumber: 'BOUGHT-BUSH-01',
      drawingRevision: null,
      drawingRevisionDate: null,
      codeNumber: null,
      partDescription: 'Standard Bought-Out Bush',
      weightPerPieceKg: null,
      isActive: true,
      rawMaterial: null,
      rawMaterialSize: null,
      createdAt: '2026-03-01T10:00:00Z',
      updatedAt: '2026-03-02T10:00:00Z',
    };
    vi.mocked(itemMasterService.listParts).mockResolvedValue({
      data: [nullablePart],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    vi.mocked(itemMasterService.getPartById).mockResolvedValue(nullablePart);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_PARTS]}>
            <PartsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(container.textContent).toContain('BOUGHT-BUSH-01');
    expect(container.textContent).toContain('Standard Bought-Out Bush');

    const editBtn = container.querySelector('button[aria-label="Edit BOUGHT-BUSH-01"]') as HTMLButtonElement | null;
    expect(editBtn).not.toBeNull();
    await act(async () => {
      editBtn!.click();
    });
    await flushPromises();
    expect(container.textContent).toContain('Edit Part');

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter key="detail" initialEntries={[`/item-master/parts/${nullablePart.id}`]}>
            <Routes>
              <Route path={ROUTES.ITEM_MASTER_PART_DETAIL} element={<PartDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();
    expect(container.textContent).toContain('BOUGHT-BUSH-01');
  });
});
