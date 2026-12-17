import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { BomCreatePage } from '@/modules/bom/pages/BomCreatePage';
import { BomDetailPage } from '@/modules/bom/pages/BomDetailPage';
import { BomsListPage } from '@/modules/bom/pages/BomsListPage';
import { BomWhereUsedPage } from '@/modules/bom/pages/BomWhereUsedPage';
import { getAllowedMakeBuyOptions } from '@/modules/bom/schemas/bom.schema';
import { bomService } from '@/modules/bom/services/bom.service';
import { itemMasterService } from '@/modules/item-master/services/itemMaster.service';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/bom/services/bom.service', () => ({
  bomService: {
    listBoms: vi.fn(),
    createBom: vi.fn(),
    getBomById: vi.fn(),
    updateBomHeader: vi.fn(),
    setBomActiveStatus: vi.fn(),
    listRevisions: vi.fn(),
    createRevision: vi.fn(),
    getRevisionDetail: vi.fn(),
    activateRevision: vi.fn(),
    listLines: vi.fn(),
    addLine: vi.fn(),
    updateLine: vi.fn(),
    removeLine: vi.fn(),
    getTree: vi.fn(),
    getExplosion: vi.fn(),
    whereUsedForPart: vi.fn(),
    whereUsedForMaterialSize: vi.fn(),
  },
}));

vi.mock('@/modules/item-master/services/itemMaster.service', () => ({
  itemMasterService: {
    listRawMaterials: vi.fn(),
    listRawMaterialSizes: vi.fn(),
    listParts: vi.fn(),
  },
}));

const BOM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const REV_1_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const REV_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PART_FG_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const PART_SUB_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const PART_BO_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const LINE_1_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

const mockParentPart = {
  id: PART_FG_ID,
  partNumber: 'FG-100',
  partDescription: 'Finished Valve Assembly',
  itemType: 'FINISHED_GOOD' as const,
  uom: 'NOS',
  drawingRevision: '01',
  isActive: true,
};

const mockBomListResponse = {
  data: [
    {
      id: BOM_ID,
      bomNumber: 'BOM-2026-000001',
      description: 'Main valve BOM',
      isActive: true,
      parentPart: mockParentPart,
      activeRevision: {
        id: REV_1_ID,
        revisionNumber: 1,
        status: 'ACTIVE' as const,
        effectiveFrom: '2026-12-01',
        activatedAt: '2026-12-01T10:00:00Z',
      },
      revisionCount: 2,
      latestRevisionStatus: 'DRAFT' as const,
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
  ],
  meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
};

const mockBomDetail = {
  id: BOM_ID,
  bomNumber: 'BOM-2026-000001',
  description: 'Main valve BOM',
  isActive: true,
  parentPart: mockParentPart,
  activeRevision: {
    id: REV_1_ID,
    bomId: BOM_ID,
    revisionNumber: 1,
    status: 'ACTIVE' as const,
    effectiveFrom: '2026-12-01',
    notes: 'Initial release',
    activatedBy: 'u1',
    activatedAt: '2026-12-01T10:00:00Z',
    lineCount: 1,
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
  },
  revisions: [
    {
      id: REV_2_ID,
      bomId: BOM_ID,
      revisionNumber: 2,
      status: 'DRAFT' as const,
      effectiveFrom: null,
      notes: 'Draft update',
      activatedBy: null,
      activatedAt: null,
      lineCount: 1,
      createdAt: '2026-12-02T09:00:00Z',
      updatedAt: '2026-12-02T09:00:00Z',
    },
    {
      id: REV_1_ID,
      bomId: BOM_ID,
      revisionNumber: 1,
      status: 'ACTIVE' as const,
      effectiveFrom: '2026-12-01',
      notes: 'Initial release',
      activatedBy: 'u1',
      activatedAt: '2026-12-01T10:00:00Z',
      lineCount: 1,
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
  ],
  componentCount: 1,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-02T09:00:00Z',
};

const mockRev1Detail = {
  ...mockBomDetail.revisions[1],
  bomNumber: 'BOM-2026-000001',
  parentPartId: PART_FG_ID,
  lines: [
    {
      id: LINE_1_ID,
      bomRevisionId: REV_1_ID,
      lineNumber: 10,
      componentType: 'PART' as const,
      quantityPerParent: '2.0000',
      uom: 'PCS',
      scrapPct: '5.0000',
      makeBuy: 'MAKE' as const,
      notes: null,
      componentPart: {
        id: PART_SUB_ID,
        partNumber: 'SUB-200',
        partDescription: 'Valve Body Subassembly',
        itemType: 'SUBASSEMBLY' as const,
        uom: 'PCS',
        isActive: true,
      },
      rawMaterial: null,
      rawMaterialSize: null,
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: '2026-12-01T09:00:00Z',
    },
  ],
};

const mockRev2Detail = {
  ...mockBomDetail.revisions[0],
  bomNumber: 'BOM-2026-000001',
  parentPartId: PART_FG_ID,
  lines: mockRev1Detail.lines.map((l) => ({ ...l, bomRevisionId: REV_2_ID })),
};

function setTestUserPermissions(permissions: string[]) {
  useAuthStore.setState({
    user: {
      id: 'user-1',
      email: 'eng@rollamo.local',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
      permissions,
    },
  });
}

async function flushUi() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 15));
  });
}

describe('BOM Phase 4 Frontend', () => {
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
    setTestUserPermissions([
      'bom.header.view',
      'bom.header.create',
      'bom.header.update',
      'bom.header.deactivate',
      'bom.revision.create',
      'bom.revision.activate',
    ]);
    vi.mocked(itemMasterService.listRawMaterials).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
    vi.mocked(itemMasterService.listParts).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  it('registers Bills of Materials in Engineering sidebar navigation', () => {
    const bomNav = MODULE_NAVIGATION.find((n) => n.id === 'boms');
    expect(bomNav).toBeDefined();
    expect(bomNav?.group).toBe('Engineering');
    expect(bomNav?.path).toBe(ROUTES.BOMS);
    expect(bomNav?.permission).toBe('bom.header.view');
  });

  it('enforces approved Make/Buy combinations in schema helper', () => {
    expect(getAllowedMakeBuyOptions('RAW_MATERIAL_SIZE')).toEqual(['BUY']);
    expect(getAllowedMakeBuyOptions('PART', 'BOUGHT_OUT')).toEqual(['BUY']);
    expect(getAllowedMakeBuyOptions('PART', 'ASSEMBLY')).toEqual(['MAKE']);
    expect(getAllowedMakeBuyOptions('PART', 'FINISHED_GOOD')).toEqual(['MAKE']);
    expect(getAllowedMakeBuyOptions('PART', 'MANUFACTURED')).toEqual(['MAKE', 'BUY']);
    expect(getAllowedMakeBuyOptions('PART', 'SUBASSEMBLY')).toEqual(['MAKE', 'BUY']);
  });

  it('renders BomsListPage with data, RBAC gating, and API error handling', async () => {
    vi.mocked(bomService.listBoms).mockResolvedValue(mockBomListResponse);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.BOMS]}>
            <BomsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('BOM-2026-000001');
    expect(container.textContent).toContain('FG-100');
    expect(container.textContent).toContain('Create BOM');

    // Without create permission, Create BOM button is hidden
    setTestUserPermissions(['bom.header.view']);
    await flushUi();
    expect(container.textContent).not.toContain('Create BOM');

    // API Error State
    vi.mocked(bomService.listBoms).mockRejectedValue(new Error('Network failure'));
    const qcErr = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const errDiv = document.createElement('div');
    document.body.appendChild(errDiv);
    const errRoot = createRoot(errDiv);
    await act(async () => {
      errRoot.render(
        <QueryClientProvider client={qcErr}>
          <MemoryRouter initialEntries={[ROUTES.BOMS]}>
            <BomsListPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();
    expect(errDiv.textContent).toContain('Unable to load BOMs');
    await act(async () => {
      errRoot.unmount();
    });
    errDiv.remove();
  });

  it('renders BomCreatePage filtering out BOUGHT_OUT parts and creates a BOM', async () => {
    vi.mocked(itemMasterService.listParts).mockResolvedValue({
      data: [
        {
          id: PART_FG_ID,
          partNumber: 'FG-100',
          partDescription: 'Finished Valve Assembly',
          itemType: 'FINISHED_GOOD',
          uom: 'NOS',
          drawingRevision: '01',
          drawingRevisionDate: null,
          serialNumber: null,
          codeNumber: null,
          weightPerPieceKg: null,
          isActive: true,
          rawMaterial: null,
          rawMaterialSize: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        {
          id: PART_BO_ID,
          partNumber: 'BO-999',
          partDescription: 'Bought-out Nut',
          itemType: 'BOUGHT_OUT',
          uom: 'NOS',
          drawingRevision: null,
          drawingRevisionDate: null,
          serialNumber: null,
          codeNumber: null,
          weightPerPieceKg: null,
          isActive: true,
          rawMaterial: null,
          rawMaterialSize: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 50, total: 2, totalPages: 1 },
    });

    vi.mocked(bomService.createBom).mockResolvedValue({
      header: {
        id: BOM_ID,
        bomNumber: 'BOM-2026-000001',
        parentPartId: PART_FG_ID,
        description: null,
        activeRevisionId: null,
        isActive: true,
        createdBy: 'u1',
        updatedBy: 'u1',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      initialRevision: {
        id: REV_1_ID,
        bomId: BOM_ID,
        revisionNumber: 1,
        status: 'DRAFT',
        effectiveFrom: null,
        notes: null,
        activatedBy: null,
        activatedAt: null,
        createdBy: 'u1',
        updatedBy: 'u1',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.BOM_CREATE]}>
            <Routes>
              <Route path={ROUTES.BOM_CREATE} element={<BomCreatePage />} />
              <Route path={ROUTES.BOM_DETAIL} element={<div>BOM_DETAIL_REDIRECT</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('FG-100');
    expect(container.textContent).not.toContain('BO-999');

    const select = container.querySelector('select')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(select, PART_FG_ID);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushUi();

    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(bomService.createBom).toHaveBeenCalledWith({
      parentPartId: PART_FG_ID,
      description: null,
      effectiveFrom: null,
      notes: null,
    });
    expect(container.textContent).toContain('BOM_DETAIL_REDIRECT');
  });

  it('renders BomDetailPage with read-only ACTIVE revision, editable DRAFT revision, tree, and explosion', async () => {
    vi.mocked(bomService.getBomById).mockResolvedValue(mockBomDetail);
    vi.mocked(bomService.getRevisionDetail).mockImplementation(async (_bomId, revId) =>
      revId === REV_2_ID ? mockRev2Detail : mockRev1Detail,
    );
    vi.mocked(bomService.getTree).mockResolvedValue({
      bomId: BOM_ID,
      bomNumber: 'BOM-2026-000001',
      revisionId: REV_1_ID,
      revisionNumber: 1,
      revisionStatus: 'ACTIVE',
      parentPart: mockParentPart,
      rootQuantity: '1.0000',
      maxDepth: 20,
      warnings: ['Component "SUB-200" (SUBASSEMBLY) has no ACTIVE child BOM; treated as terminal leaf'],
      nodes: [
        {
          level: 1,
          lineId: LINE_1_ID,
          lineNumber: 10,
          componentType: 'PART',
          componentId: PART_SUB_ID,
          componentCode: 'SUB-200',
          componentName: 'Valve Body Subassembly',
          itemType: 'SUBASSEMBLY',
          makeBuy: 'MAKE',
          uom: 'PCS',
          quantityPerParent: '2.0000',
          scrapPct: '5.0000',
          netQuantity: '2.0000',
          scrapQuantity: '0.1000',
          grossQuantity: '2.1000',
          childBomId: null,
          childBomNumber: null,
          childRevisionId: null,
          childRevisionNumber: null,
          missingActiveBom: true,
          children: [],
        },
      ],
    });
    vi.mocked(bomService.getExplosion).mockResolvedValue({
      bomId: BOM_ID,
      bomNumber: 'BOM-2026-000001',
      revisionId: REV_1_ID,
      revisionNumber: 1,
      revisionStatus: 'ACTIVE',
      parentPart: mockParentPart,
      rootQuantity: '1.0000',
      warnings: [],
      consolidatedItems: [
        {
          componentType: 'PART',
          componentId: PART_SUB_ID,
          componentCode: 'SUB-200',
          componentName: 'Valve Body Subassembly',
          itemType: 'SUBASSEMBLY',
          makeBuy: 'MAKE',
          uom: 'PCS',
          totalNetQuantity: '2.0000',
          totalScrapQuantity: '0.1000',
          totalGrossQuantity: '2.1000',
          sourceBomReferences: [
            {
              bomId: BOM_ID,
              bomNumber: 'BOM-2026-000001',
              revisionNumber: 1,
              lineNumber: 10,
              level: 1,
            },
          ],
        },
        {
          componentType: 'PART',
          componentId: PART_SUB_ID,
          componentCode: 'SUB-200',
          componentName: 'Valve Body Subassembly',
          itemType: 'SUBASSEMBLY',
          makeBuy: 'BUY',
          uom: 'PCS',
          totalNetQuantity: '1.0000',
          totalScrapQuantity: '0.0000',
          totalGrossQuantity: '1.0000',
          sourceBomReferences: [
            {
              bomId: BOM_ID,
              bomNumber: 'BOM-2026-000001',
              revisionNumber: 1,
              lineNumber: 20,
              level: 1,
            },
          ],
        },
      ],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.bomDetail(BOM_ID)]}>
            <Routes>
              <Route path={ROUTES.BOM_DETAIL} element={<BomDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();
    await flushUi();

    // Defaults to ACTIVE Rev 1 -> Read-Only, no Add Line
    expect(container.textContent).toContain('Read-Only');
    expect(container.textContent).not.toContain('Add Line');

    // Switch to Multi-Level Tree tab
    const treeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Multi-Level Tree',
    )!;
    await act(async () => {
      treeBtn.click();
    });
    await flushUi();
    expect(container.textContent).toContain('No Active Child BOM');
    expect(container.textContent).toContain('Gross: 2.1000 PCS');

    // Switch to Material Explosion tab -> MAKE and BUY rows shown separately
    const expBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Material Explosion',
    )!;
    await act(async () => {
      expBtn.click();
    });
    await flushUi();
    expect(container.textContent).toContain('MAKE');
    expect(container.textContent).toContain('BUY');
    expect(container.textContent).toContain('2.1000');
    expect(container.textContent).toContain('1.0000');

    // Switch back to Component Lines & select DRAFT Rev 2
    const linesBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Component Lines',
    )!;
    const viewBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'View',
    )!;
    await act(async () => {
      linesBtn.click();
      viewBtn.click();
    });
    await flushUi();
    expect(container.textContent).toContain('Add Line');
    expect(container.textContent).toContain('Activate Revision');
  });

  it('renders BomWhereUsedPage for PART lookup', async () => {
    vi.mocked(itemMasterService.listParts).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
    vi.mocked(itemMasterService.listRawMaterials).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
    vi.mocked(bomService.whereUsedForPart).mockResolvedValue([
      {
        level: 1,
        bomId: BOM_ID,
        bomNumber: 'BOM-2026-000001',
        bomIsActive: true,
        parentPart: mockParentPart,
        revisionId: REV_1_ID,
        revisionNumber: 1,
        revisionStatus: 'ACTIVE',
        lineId: LINE_1_ID,
        lineNumber: 10,
        quantityPerParent: '2.0000',
        uom: 'PCS',
        scrapPct: '5.0000',
        makeBuy: 'MAKE',
      },
    ]);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`/boms/where-used?type=part&id=${PART_SUB_ID}`]}>
            <BomWhereUsedPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('BOM-2026-000001');
    expect(container.textContent).toContain('FG-100');
    expect(container.textContent).toContain('L1');
  });
});
