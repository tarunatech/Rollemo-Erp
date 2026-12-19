// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { ReportCategoryPage } from '@/modules/reports/pages/ReportCategoryPage';
import { ReportsLandingPage } from '@/modules/reports/pages/ReportsLandingPage';
import { ReportViewerPage } from '@/modules/reports/pages/ReportViewerPage';
import { reportsService } from '@/modules/reports/services/reports.service';
import type {
  ExecutiveOverviewResponse,
  ReportCatalogResponse,
  ReportCategorySummaryResponse,
  ReportDetailResponse,
} from '@/modules/reports/types/reports.types';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function buildUser(permissions: string[], roleCode = 'SUPER_ADMIN'): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: `${roleCode.toLowerCase()}@rollamo.in`,
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: `role-${roleCode}`, code: roleCode, name: roleCode }],
    permissions,
  };
}

const SAMPLE_CATALOG: ReportCatalogResponse = {
  exportAllowed: true,
  categories: [
    {
      category: 'executive',
      title: 'Executive & Business Overview',
      description: 'Cross-module KPIs',
      availabilityStatus: 'ACTIVE',
      missingSourceReason: null,
      requiredCategoryPermission: 'reports.executive.read',
      requiredDomainPermissions: ['sales_orders.records.read'],
      reports: [],
    },
    {
      category: 'sales',
      title: 'Sales & Commercial Reports',
      description: 'Commercial funnel and confirmed sales orders',
      availabilityStatus: 'ACTIVE',
      missingSourceReason: null,
      requiredCategoryPermission: 'reports.sales.read',
      requiredDomainPermissions: ['sales_orders.records.read'],
      reports: [
        {
          reportKey: 'sales_order_register',
          category: 'sales',
          title: 'Sales Order Register & Status',
          description: 'Confirmed orders with PO and INR totals',
          defaultSortBy: 'orderDate',
          defaultSortDir: 'desc',
          supportedFilters: ['dateRange', 'customerId', 'status', 'search'],
          requiredPermissions: ['reports.sales.read', 'sales_orders.records.read'],
          drillDownRouteTemplate: '/sales-orders/{id}',
          columns: [
            { key: 'displayNumber', label: 'Sales Order #', format: 'link', linkTemplate: '/sales-orders/{id}' },
            { key: 'customerName', label: 'Customer', format: 'text' },
            { key: 'status', label: 'Status', format: 'status' },
            { key: 'grandTotalInr', label: 'Order Value (INR)', align: 'right', format: 'currency_inr' },
          ],
        },
      ],
    },
    {
      category: 'production',
      title: 'Production & Shop Floor EOD Reports',
      description: 'Work order execution and EOD output',
      availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
      missingSourceReason: 'Modules 8 and 11 are not implemented yet.',
      requiredCategoryPermission: 'reports.production.read',
      requiredDomainPermissions: ['production.orders.read'],
      reports: [],
    },
  ],
};

const SAMPLE_EXEC: ExecutiveOverviewResponse = {
  organizationName: 'Rollamo Die & Tool Pvt. Ltd.',
  currency: 'INR',
  appliedFilters: { dateFrom: null, dateTo: null, comparePreviousPeriod: false },
  headlineKpis: [
    {
      key: 'confirmed_sales_inr',
      label: 'Confirmed Sales Value (INR)',
      unit: 'currency_inr',
      formula: 'SUM(sales_order_headers.grand_total * exchange_rate_to_inr)',
      sourceTables: ['sales_order_headers'],
      dateBasis: 'sales_order_headers.order_date',
      inclusionRule: 'CONFIRMED sales orders',
      exclusionRule: 'Quotations excluded',
      permissionRequired: 'sales_orders.records.read',
      value: 118000,
      displayValue: '₹1,18,000.00',
      comparisonValue: null,
      comparisonDeltaPct: null,
    },
    {
      key: 'active_quotation_pipeline_inr',
      label: 'Open Quote Pipeline (INR)',
      unit: 'currency_inr',
      formula: 'SUM(quotation_headers.grand_total * exchange_rate_to_inr)',
      sourceTables: ['quotation_headers'],
      dateBasis: 'quotation_headers.created_at',
      inclusionRule: 'ISSUED or SENT quotations',
      exclusionRule: 'Not confirmed revenue',
      permissionRequired: 'quotations.records.read',
      value: 59000,
      displayValue: '₹59,000.00',
      comparisonValue: null,
      comparisonDeltaPct: null,
    },
  ],
  modules: [
    {
      moduleKey: 'sales_orders',
      title: 'Confirmed Sales Orders',
      availabilityStatus: 'ACTIVE',
      authorized: true,
      missingReason: null,
      kpis: [],
      drillDownRoute: '/reports/view/sales_order_register',
    },
    {
      moduleKey: 'production',
      title: 'Production & Shop Floor EOD Reports',
      availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
      authorized: true,
      missingReason: 'Modules 8 and 11 are not implemented yet.',
      kpis: [],
      drillDownRoute: '/reports/category/production',
    },
  ],
  commercialMonthlyTrend: [{ period: '2026-06', label: '2026-06', count: 1, amountInr: 118000 }],
  maintenanceMonthlyTrend: [{ period: '2026-06', label: '2026-06', count: 1, secondaryCount: 95 }],
  queryDurationMs: 12,
};

const SAMPLE_DETAIL: ReportDetailResponse = {
  report: SAMPLE_CATALOG.categories[1]!.reports[0]!,
  organizationName: 'Rollamo Die & Tool Pvt. Ltd.',
  appliedFilters: {
    dateFrom: null,
    dateTo: null,
    status: null,
    search: null,
    customerId: null,
    vendorId: null,
    machineId: null,
    shiftDefinitionId: null,
    assignedToUserId: null,
    sortBy: 'orderDate',
    sortDir: 'desc',
  },
  kpis: [SAMPLE_EXEC.headlineKpis[0]!],
  rows: [
    {
      id: '99999999-9999-4999-8999-999999999999',
      displayNumber: 'SO-2026-0001-R1',
      customerName: 'Apex Automotive',
      status: 'CONFIRMED',
      grandTotalInr: 118000,
    },
  ],
  meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
  exportAllowed: true,
  queryDurationMs: 8,
};

let container: HTMLDivElement;
let root: Root;

function createTestClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

async function flushUi() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
  }
}

describe('Module 25 — Reports & BI Frontend UI', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    useAuthStore.setState({ user: null, status: 'unauthenticated' });
  });

  it('registers Reports & BI in navigation and enforces ProtectedRoute RBAC', async () => {
    const reportsNav = MODULE_NAVIGATION.find((n) => n.id === 'reports');
    expect(reportsNav).toBeDefined();
    expect(reportsNav?.path).toBe(ROUTES.REPORTS);
    expect(reportsNav?.permissions).toContain('reports.sales.read');

    useAuthStore.setState({
      user: buildUser(['machines.master.read'], 'OPERATOR'),
      status: 'authenticated',
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={createTestClient()}>
          <MemoryRouter initialEntries={['/reports']}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermissions={['reports.sales.read', 'reports.executive.read']} />}>
                <Route path="/reports" element={<div>Reports Authorized</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).not.toContain('Reports Authorized');
  });

  it('renders Executive Hub KPIs, formula disclosure, charts, and pending-source module notice', async () => {
    useAuthStore.setState({ user: buildUser(['*']), status: 'authenticated' });
    vi.spyOn(reportsService, 'getCatalog').mockResolvedValue(SAMPLE_CATALOG);
    vi.spyOn(reportsService, 'getExecutiveOverview').mockResolvedValue(SAMPLE_EXEC);

    await act(async () => {
      root.render(
        <QueryClientProvider client={createTestClient()}>
          <MemoryRouter initialEntries={[ROUTES.REPORTS]}>
            <ReportsLandingPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('Reports & Business Intelligence');
    expect(container.textContent).toContain('₹1,18,000.00');
    expect(container.textContent).toContain('₹59,000.00');
    expect(container.textContent).toContain('Modules 8 and 11 are not implemented yet.');

    const ruleBtn = container.querySelector('button[aria-label*="Confirmed Sales Value"]') as HTMLButtonElement;
    expect(ruleBtn).toBeTruthy();
    await act(async () => {
      ruleBtn.click();
    });
    expect(container.textContent).toContain('sales_order_headers.order_date');
  });

  it('skips executive API call when user lacks reports.executive.read and renders permitted categories', async () => {
    useAuthStore.setState({
      user: buildUser(['reports.sales.read', 'sales_orders.records.read'], 'PRODUCTION_MANAGER'),
      status: 'authenticated',
    });
    const execSpy = vi.spyOn(reportsService, 'getExecutiveOverview');
    vi.spyOn(reportsService, 'getCatalog').mockResolvedValue({
      exportAllowed: false,
      categories: [SAMPLE_CATALOG.categories[1]!],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={createTestClient()}>
          <MemoryRouter initialEntries={[ROUTES.REPORTS]}>
            <ReportsLandingPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(execSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Read-Only Analytics');
    expect(container.textContent).toContain('Sales Order Register & Status');
  });

  it('renders transparent Source Module Not Implemented state on unimplemented categories', async () => {
    useAuthStore.setState({ user: buildUser(['*']), status: 'authenticated' });
    vi.spyOn(reportsService, 'getCatalog').mockResolvedValue(SAMPLE_CATALOG);
    const pendingResp: ReportCategorySummaryResponse = {
      category: SAMPLE_CATALOG.categories[2]!,
      organizationName: 'Rollamo Die & Tool Pvt. Ltd.',
      appliedFilters: { dateFrom: null, dateTo: null },
      kpis: [],
      charts: [],
      availableReports: [],
      queryDurationMs: 2,
    };
    vi.spyOn(reportsService, 'getCategorySummary').mockResolvedValue(pendingResp);

    await act(async () => {
      root.render(
        <QueryClientProvider client={createTestClient()}>
          <MemoryRouter initialEntries={['/reports/category/production']}>
            <Routes>
              <Route path={ROUTES.REPORTS_CATEGORY} element={<ReportCategoryPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('Source Module Not Implemented Yet');
    expect(container.textContent).toContain('never fabricates placeholder figures');
  });

  it('renders ReportViewerPage rows, drill-down links, export buttons, empty/error states, and hides export when forbidden', async () => {
    useAuthStore.setState({ user: buildUser(['*']), status: 'authenticated' });
    vi.spyOn(reportsService, 'getCatalog').mockResolvedValue(SAMPLE_CATALOG);
    vi.spyOn(reportsService, 'getFilterOptions').mockResolvedValue({
      customers: [{ id: 'c1', label: 'CUST-01 — Apex Automotive' }],
      vendors: [],
      machines: [],
      shifts: [],
      users: [],
    });
    vi.spyOn(reportsService, 'getReportDetail').mockResolvedValue(SAMPLE_DETAIL);
    const exportSpy = vi.spyOn(reportsService, 'exportReport').mockResolvedValue();

    await act(async () => {
      root.render(
        <QueryClientProvider client={createTestClient()}>
          <MemoryRouter initialEntries={['/reports/view/sales_order_register']}>
            <Routes>
              <Route path={ROUTES.REPORTS_VIEW} element={<ReportViewerPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    const soLink = container.querySelector('a[href="/sales-orders/99999999-9999-4999-8999-999999999999"]');
    expect(soLink).toBeTruthy();
    expect(container.textContent).toContain('Export CSV');
    expect(container.textContent).toContain('Export XLSX');
    expect(container.textContent).toContain('Export PDF');

    const csvBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Export CSV'),
    )!;
    await act(async () => {
      csvBtn.click();
    });
    expect(exportSpy).toHaveBeenCalledWith('sales_order_register', 'csv', expect.any(Object));

    // Re-render without exportAllowed using fresh QueryClient -> buttons must disappear
    vi.spyOn(reportsService, 'getReportDetail').mockResolvedValue({
      ...SAMPLE_DETAIL,
      rows: [],
      meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
      exportAllowed: false,
    });
    await act(async () => {
      root.render(
        <QueryClientProvider key="no-export" client={createTestClient()}>
          <MemoryRouter initialEntries={['/reports/view/sales_order_register']}>
            <Routes>
              <Route path={ROUTES.REPORTS_VIEW} element={<ReportViewerPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();

    expect(container.textContent).toContain('Export Locked');
    expect(container.textContent).not.toContain('Export CSV');
    expect(container.textContent).toContain('No matching rows found');

    // Error state check with fresh QueryClient
    vi.spyOn(reportsService, 'getReportDetail').mockRejectedValue(new Error('Network report error'));
    await act(async () => {
      root.render(
        <QueryClientProvider key="err-state" client={createTestClient()}>
          <MemoryRouter initialEntries={['/reports/view/sales_order_register']}>
            <Routes>
              <Route path={ROUTES.REPORTS_VIEW} element={<ReportViewerPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUi();
    expect(container.textContent).toContain('Unable to load report');
    expect(container.textContent).toContain('Network report error');
  });
});
