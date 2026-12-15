import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@/app/router/routes';
import { ItemMasterImportPage } from '@/modules/item-master/pages/ItemMasterImportPage';
import { RawMaterialsListPage } from '@/modules/item-master/pages/RawMaterialsListPage';
import { itemMasterService } from '@/modules/item-master/services/itemMaster.service';
import type {
  ImportPreviewResponse,
  ImportReconciliationReport,
  PreviewMaterialItem,
  PreviewPartItem,
} from '@/modules/item-master/types/itemMaster.types';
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
    uploadImportPreview: vi.fn(),
    getImportPreviewSlice: vi.fn(),
    updateImportPreviewDecisions: vi.fn(),
    commitImport: vi.fn(),
  },
}));

const PREVIEW_TOKEN = 'a'.repeat(64);

const mockMaterialUpdatePending: PreviewMaterialItem = {
  recordKey: 'material:1',
  sourceSheet: 'RAW MATERIAL DATA',
  excelRow: 4,
  materialGrade: 'EN1A',
  materialNumber: '1.0715',
  description: 'Updated EN1A Cold Drawn',
  existingMaterialId: 'rm-1',
  status: 'UPDATE_PENDING',
  validationStatus: 'WARNING',
  existingValues: {
    materialGrade: 'EN1A',
    materialNumber: '1.0715',
    description: 'Old EN1A Description',
  },
  incomingValues: {
    materialGrade: 'EN1A',
    materialNumber: '1.0715',
    description: 'Updated EN1A Cold Drawn',
  },
  changedFields: ['description'],
  warnings: ['Existing raw material has changed fields: description'],
  errors: [],
};

const mockPartReady: PreviewPartItem = {
  recordKey: 'part:2',
  sourceSheet: 'LIST OF PARTS',
  excelRow: 2,
  serialNumber: '001',
  partNumber: '0043181',
  drawingRevision: '02',
  drawingRevisionDate: '2016-11-07',
  codeNumber: '0232',
  partDescription: 'AEGIS B15 SW MECH INPUT SHAFT',
  materialGradeInput: 'EN3B',
  rawMaterialSizeInput: 'Ø25.00',
  weightPerPieceKg: '0.3560',
  matchedMaterial: { id: 'rm-2', materialGrade: 'EN3B', matchType: 'EXACT' },
  matchedSize: { id: 'size-2', sizeLabel: 'Ø25.00' },
  existingPartId: null,
  status: 'READY_TO_INSERT',
  validationStatus: 'VALID',
  existingValues: null,
  incomingValues: {
    partNumber: '0043181',
    partDescription: 'AEGIS B15 SW MECH INPUT SHAFT',
    weightPerPieceKg: '0.3560',
  },
  changedFields: [],
  warnings: [],
  errors: [],
};

const mockPreviewResponse: ImportPreviewResponse = {
  previewToken: PREVIEW_TOKEN,
  expiresAt: '2026-12-15T18:00:00Z',
  originalFilename: 'ERP Data.xlsx',
  summary: {
    totalMaterials: 1,
    totalSizes: 2,
    totalSuppliers: 1,
    totalParts: 1,
    readyToInsertCount: 3,
    unchangedCount: 0,
    updatePendingCount: 1,
    updateApprovedCount: 0,
    keepExistingCount: 0,
    reviewCount: 1,
    errorCount: 0,
  },
  materials: [mockMaterialUpdatePending],
  sizes: [],
  suppliers: [],
  parts: [mockPartReady],
  truncated: false,
};

const mockReconciliationReport: ImportReconciliationReport = {
  previewToken: PREVIEW_TOKEN,
  originalFilename: 'ERP Data.xlsx',
  totalProcessed: 5,
  inserted: 3,
  updated: 1,
  skipped: 0,
  keptExisting: 0,
  reviewRequired: 1,
  failedCount: 0,
  failedRecords: [],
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

function selectFileInInput(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', {
    value: [file],
    configurable: true,
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Item Master - Stage 4.6 Excel Import Frontend', () => {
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

    vi.mocked(itemMasterService.listRawMaterials).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
    });
    vi.mocked(itemMasterService.uploadImportPreview).mockResolvedValue(mockPreviewResponse);
    vi.mocked(itemMasterService.getImportPreviewSlice).mockImplementation(async (_token, params) => {
      if (params.section === 'parts') {
        return {
          data: [mockPartReady],
          meta: { page: params.page ?? 1, limit: 25, total: 1, totalPages: 1 },
        };
      }
      return {
        data: [mockMaterialUpdatePending],
        meta: { page: params.page ?? 1, limit: 25, total: 1, totalPages: 1 },
      };
    });
    vi.mocked(itemMasterService.updateImportPreviewDecisions).mockResolvedValue({
      previewToken: PREVIEW_TOKEN,
      expiresAt: '2026-12-15T18:00:00Z',
      summary: {
        ...mockPreviewResponse.summary,
        updatePendingCount: 0,
        updateApprovedCount: 1,
      },
    });
    vi.mocked(itemMasterService.commitImport).mockResolvedValue(mockReconciliationReport);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  it('shows Import Excel link only when user has item_master.master_data.import permission', async () => {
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
    expect(container.textContent).not.toContain('Import Excel');

    setUserPermissions(['item_master.raw_materials.view', 'item_master.master_data.import']);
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
    expect(container.textContent).toContain('Import Excel');
  });

  it('rejects non-.xlsx files on upload without calling the API', async () => {
    setUserPermissions(['item_master.master_data.import']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_IMPORT]}>
            <ItemMasterImportPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const fileInput = container.querySelector(
      'input[aria-label="Select Excel workbook"]',
    ) as HTMLInputElement;
    const csvFile = new File(['a,b'], 'bad.csv', { type: 'text/csv' });

    await act(async () => {
      selectFileInInput(fileInput, csvFile);
    });

    expect(container.textContent).toContain('Only .xlsx Excel workbooks are supported.');
    expect(itemMasterService.uploadImportPreview).not.toHaveBeenCalled();
  });

  it('uploads .xlsx, renders preview, switches sections, saves decisions, and commits reconciliation', async () => {
    setUserPermissions(['item_master.master_data.import']);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_IMPORT]}>
            <ItemMasterImportPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const fileInput = container.querySelector(
      'input[aria-label="Select Excel workbook"]',
    ) as HTMLInputElement;
    const xlsxFile = new File(['PK\x03\x04dummy'], 'ERP Data.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await act(async () => {
      selectFileInInput(fileInput, xlsxFile);
    });
    expect(container.textContent).toContain('ERP Data.xlsx');

    const previewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Preview Import'),
    );
    await act(async () => {
      previewBtn!.click();
    });
    await flushPromises();

    expect(itemMasterService.uploadImportPreview).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Update Pending: 1');
    expect(container.textContent).toContain('Old EN1A Description');
    expect(container.textContent).toContain('Updated EN1A Cold Drawn');

    // Click Update decision
    const updateBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Update',
    );
    await act(async () => {
      updateBtn!.click();
    });
    await flushPromises();

    expect(itemMasterService.updateImportPreviewDecisions).toHaveBeenCalledWith(PREVIEW_TOKEN, [
      { recordKey: 'material:1', decision: 'UPDATE' },
    ]);
    expect(container.textContent).toContain('Update Approved: 1');

    // Switch to Parts tab
    const partsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find((b) =>
      b.textContent?.includes('Parts (1)'),
    ) as HTMLButtonElement;
    await act(async () => {
      partsTab.click();
    });
    await flushPromises();

    expect(itemMasterService.getImportPreviewSlice).toHaveBeenCalledWith(PREVIEW_TOKEN, {
      section: 'parts',
      page: 1,
      limit: 25,
    });
    expect(container.textContent).toContain('0043181');

    // Open Commit Confirmation and commit
    const commitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Commit Import'),
    );
    await act(async () => {
      commitBtn!.click();
    });

    const confirmCommitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm & Commit Import'),
    );
    await act(async () => {
      confirmCommitBtn!.click();
    });
    await flushPromises();

    expect(itemMasterService.commitImport).toHaveBeenCalledWith(PREVIEW_TOKEN);
    expect(container.textContent).toContain('Import Reconciliation Report');
    expect(container.textContent).toContain('Total Processed');
    expect(container.textContent).toContain('Inserted');
  });

  it('displays expired preview token error gracefully on commit failure', async () => {
    setUserPermissions(['item_master.master_data.import']);
    vi.mocked(itemMasterService.commitImport).mockRejectedValue({
      status: 410,
      code: 'PREVIEW_EXPIRED',
      message: 'Preview token has expired or already been used',
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.ITEM_MASTER_IMPORT]}>
            <ItemMasterImportPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const fileInput = container.querySelector(
      'input[aria-label="Select Excel workbook"]',
    ) as HTMLInputElement;
    const xlsxFile = new File(['PK\x03\x04dummy'], 'ERP Data.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await act(async () => {
      selectFileInInput(fileInput, xlsxFile);
    });

    const previewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Preview Import'),
    );
    await act(async () => {
      previewBtn!.click();
    });
    await flushPromises();

    const commitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Commit Import'),
    );
    await act(async () => {
      commitBtn!.click();
    });

    const confirmCommitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm & Commit Import'),
    );
    await act(async () => {
      confirmCommitBtn!.click();
    });
    await flushPromises();

    expect(itemMasterService.commitImport).toHaveBeenCalledTimes(1);
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Preview token has expired or already been used');
  });
});
