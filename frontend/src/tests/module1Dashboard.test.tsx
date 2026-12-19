import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from '@/modules/dashboard/pages/DashboardPage';
import type { DashboardCockpitResponse } from '@/modules/dashboard/types/dashboard.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const superAdminCockpit: DashboardCockpitResponse = {
  generatedAt: '2026-12-18T11:00:00Z',
  organizationName: 'Rollamo Die & Tool',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  isSuperAdmin: true,
  diagnosticsAuthorized: true,
  appliedFilters: {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    comparePreviousPeriod: true,
  },
  commercial: {
    authorized: true,
    kpis: [
      {
        key: 'active_customers',
        label: 'Active Customers',
        unit: 'count',
        value: 14,
        displayValue: '14',
        comparisonValue: null,
        comparisonDeltaPct: null,
        sourceTables: ['customers'],
        formula: 'COUNT(customers.id)',
        drillDownRoute: '/customers',
      },
      {
        key: 'confirmed_sales_value_inr',
        label: 'Confirmed Sales Value (INR)',
        unit: 'currency_inr',
        value: 100000,
        displayValue: '₹1,00,000.00',
        comparisonValue: 80000,
        comparisonDeltaPct: 25,
        sourceTables: ['sales_order_headers'],
        formula: 'SUM(grand_total * exchange_rate_to_inr)',
        drillDownRoute: '/sales-orders',
      },
    ],
    pipelineStages: [
      { stageKey: 'ENQUIRY', label: 'Enquiries', count: 8, drillDownRoute: '/enquiries' },
      { stageKey: 'RFQ', label: 'RFQs Logged', count: 5, drillDownRoute: '/rfqs' },
      { stageKey: 'QUOTATION', label: 'Quotations Created', count: 3, drillDownRoute: '/quotations' },
      { stageKey: 'SALES_ORDER', label: 'Confirmed Orders', count: 2, drillDownRoute: '/sales-orders' },
    ],
    monthlySalesTrend: [{ period: '2026-12', label: '2026-12', count: 2, amountInr: 100000 }],
    customerDistribution: [
      { key: 'c1', label: 'Apex Automotive', count: 2, amountInr: 100000, percentage: 100 },
    ],
    drillDownRoute: '/sales-orders',
  },
  engineering: {
    authorized: true,
    kpis: [
      {
        key: 'dfm_pending_review',
        label: 'DFM Pending Review',
        unit: 'count',
        value: 3,
        displayValue: '3',
        sourceTables: ['dfm_reviews'],
        formula: 'COUNT pending',
        drillDownRoute: '/engineering',
      },
    ],
    workload: [
      {
        engineerUserId: 'eng-1',
        engineerEmail: 'eng@rollamo.in',
        activeQueueCount: 3,
        approvedCount: 7,
      },
    ],
    drillDownRoute: '/engineering',
  },
  machinesAndMaintenance: {
    authorized: true,
    kpis: [
      {
        key: 'active_fleet_machines',
        label: 'Active Machines',
        unit: 'count',
        value: 30,
        displayValue: '30',
        sourceTables: ['machines'],
        formula: 'COUNT active machines',
        drillDownRoute: '/machines',
      },
    ],
    statusDistribution: [{ key: 'RUNNING', label: 'RUNNING', count: 28, percentage: 93.3 }],
    maintenanceMonthlyTrend: [{ period: '2026-12', label: '2026-12', count: 2, secondaryCount: 45 }],
    drillDownRoute: '/machines/maintenance',
  },
  people: {
    authorized: true,
    scope: 'ORGANIZATION',
    kpis: [
      {
        key: 'active_employees',
        label: 'Active Employees',
        unit: 'count',
        value: 45,
        displayValue: '45',
        sourceTables: ['employee_profiles'],
        formula: 'COUNT active employees',
        drillDownRoute: '/people',
      },
    ],
    drillDownRoute: '/people',
  },
  procurement: {
    authorized: true,
    kpis: [
      {
        key: 'active_vendors',
        label: 'Active Vendors',
        unit: 'count',
        value: 12,
        displayValue: '12',
        sourceTables: ['vendors'],
        formula: 'COUNT active vendors',
        drillDownRoute: '/vendors',
      },
    ],
    unavailableIndicators: [
      {
        key: 'open_purchase_orders',
        label: 'Open Purchase Orders',
        reason: 'Purchase Order module not yet implemented.',
      },
    ],
    drillDownRoute: '/vendors',
  },
  quality: {
    authorized: true,
    kpis: [
      {
        key: 'quality_pending_inspections',
        label: 'Open / Pending Inspections',
        unit: 'count',
        value: 3,
        displayValue: '3',
        sourceTables: ['quality_inspections'],
        formula: 'COUNT open inspections',
        drillDownRoute: '/quality/handovers',
      },
      {
        key: 'quality_scrap_rate_pct',
        label: 'QC Scrap Rate (%)',
        unit: 'percent',
        value: 2.5,
        displayValue: '2.5%',
        sourceTables: ['quality_inspections'],
        formula: 'SUM(rejected_qty)/SUM(inspected_qty)*100',
        drillDownRoute: '/quality/reports',
      },
    ],
    statusDistribution: [{ key: 'PASS', label: 'PASS', count: 14, percentage: 87.5 }],
    drillDownRoute: '/quality',
  },
  unavailableModules: [
    {
      moduleKey: 'production',
      title: 'Production & Work Orders',
      availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
      missingReason: 'Module 11 tables are not yet implemented.',
      expectedMetrics: ['Active Work Orders', 'Good Qty vs Scrap Qty'],
    },
    {
      moduleKey: 'finance',
      title: 'Finance, Invoicing & Receivables',
      availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
      missingReason: 'Finance ledger tables are not yet implemented.',
      expectedMetrics: ['Invoiced Value (INR)', 'Receivables & Aging'],
    },
  ],
  alerts: [
    {
      id: 'machine-holds',
      severity: 'critical',
      moduleKey: 'machines',
      title: '1 Blocking Machine Maintenance Hold(s)',
      detail: 'Requires inspection release',
      count: 1,
      actionRoute: '/machines/maintenance',
    },
  ],
  queryDurationMs: 18,
};

let currentCockpitState: {
  data: DashboardCockpitResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isFetching: boolean;
} = {
  data: superAdminCockpit,
  isLoading: false,
  isError: false,
  error: null,
  isFetching: false,
};

const refetchMock = vi.fn();

vi.mock('../modules/dashboard/hooks/useDashboardCockpit', () => ({
  useDashboardCockpit: () => ({
    ...currentCockpitState,
    refetch: refetchMock,
  }),
}));

vi.mock('../modules/dashboard/hooks/useHealthStatus', () => ({
  useHealthStatus: () => ({
    data: {
      status: 'healthy',
      service: 'rollamo-erp-api',
      timestamp: '2026-12-18T11:00:00Z',
      uptimeSeconds: 120,
      database: { status: 'connected', latencyMs: 3 },
    },
    isLoading: false,
    isError: false,
    error: null,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

let container: HTMLDivElement;
let root: Root;

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <DashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

describe('Module 1 — Dashboard & Executive Cockpit Frontend', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    currentCockpitState = {
      data: superAdminCockpit,
      isLoading: false,
      isError: false,
      error: null,
      isFetching: false,
    };
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders SUPER_ADMIN executive cockpit with verified KPIs, charts, alerts, drill-downs, and zero foundation placeholder', () => {
    renderDashboard();

    expect(container.textContent).toContain('Executive Cockpit — Rollamo Engineering ERP');
    expect(container.textContent).toContain('₹1,00,000.00');
    expect(container.textContent).toContain('+25%');
    expect(container.textContent).toContain('1 Blocking Machine Maintenance Hold(s)');
    expect(container.textContent).toContain('Production & Work Orders');
    expect(container.textContent).toContain('Quality Control & Phase Gate Outcomes');
    expect(container.textContent).toContain('2.5%');
    expect(container.textContent).toContain('Source Module Pending');
    expect(container.textContent).toContain('eng@rollamo.in');

    // Must not display old placeholder copy on /
    expect(container.textContent).not.toContain('Architecture Readiness');
    expect(container.textContent).not.toContain('System & API Foundation Status');

    // Drill-down links resolve to ERP modules
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/sales-orders');
    expect(hrefs).toContain('/customers');
    expect(hrefs).toContain('/machines/maintenance');

    // Charts rendered
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2);

    // System Health button opens diagnostic modal on demand
    const healthBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('System Health'),
    )!;
    act(() => {
      healthBtn.click();
    });
    expect(document.body.textContent).toContain('System & Infrastructure Health Diagnostics');
    expect(document.body.textContent).toContain('PostgreSQL Pool');
  });

  it('renders empty baseline state for restricted EMPLOYEE role and hides diagnostics button', () => {
    currentCockpitState = {
      data: {
        ...superAdminCockpit,
        isSuperAdmin: false,
        diagnosticsAuthorized: false,
        commercial: null,
        engineering: null,
        machinesAndMaintenance: null,
        people: null,
        procurement: null,
        quality: null,
        unavailableModules: [],
        alerts: [],
      },
      isLoading: false,
      isError: false,
      error: null,
      isFetching: false,
    };

    renderDashboard();
    expect(container.textContent).toContain('Operations & Role Dashboard');
    expect(container.textContent).toContain('Welcome to Rollamo Engineering ERP');
    expect(container.textContent).not.toContain('System Health');
  });

  it('validates invalid date range and displays retryable error state on API failure', () => {
    renderDashboard();
    const dateInputs = container.querySelectorAll('input[type="date"]');
    expect(dateInputs.length).toBe(2);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(dateInputs[0], '2026-12-20');
      dateInputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
      dateInputs[0]!.dispatchEvent(new Event('change', { bubbles: true }));
      setter.call(dateInputs[1], '2026-12-10');
      dateInputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
      dateInputs[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain('Date From cannot be later than Date To');

    currentCockpitState = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('Cockpit service unavailable'),
      isFetching: false,
    };
    renderDashboard();
    expect(container.textContent).toContain('Unable to load dashboard cockpit');
    expect(container.textContent).toContain('Cockpit service unavailable');
  });
});
