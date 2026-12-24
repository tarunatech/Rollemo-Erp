import type {
  ReportDistributionSlice,
  ReportTrendPoint,
} from '@/modules/reports/types/reports.types';

export interface HealthStatusResponse {
  status: 'healthy' | 'degraded';
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  database: {
    status: 'connected' | 'disconnected';
    latencyMs: number;
  };
}

export interface DashboardQueryParams {
  dateFrom?: string;
  dateTo?: string;
  comparePreviousPeriod?: boolean;
}

export interface DashboardKpiMetricItem {
  key: string;
  label: string;
  unit: 'count' | 'currency_inr' | 'percent' | 'minutes';
  value: number;
  displayValue: string;
  comparisonValue?: number | null;
  comparisonDeltaPct?: number | null;
  sourceTables: string[];
  formula: string;
  drillDownRoute: string;
}

export interface DashboardPipelineStage {
  stageKey: 'ENQUIRY' | 'RFQ' | 'QUOTATION' | 'SALES_ORDER';
  label: string;
  count: number;
  drillDownRoute: string;
}

export interface DashboardEngineerWorkloadItem {
  engineerUserId: string | null;
  engineerEmail: string;
  activeQueueCount: number;
  approvedCount: number;
}

export interface DashboardOperationalAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  moduleKey: string;
  title: string;
  detail: string;
  count: number;
  actionRoute: string;
}

export interface DashboardUnavailableModuleBlock {
  moduleKey: 'production' | 'quality' | 'inventory' | 'finance';
  title: string;
  availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED';
  missingReason: string;
  expectedMetrics: string[];
}

export interface DashboardCockpitResponse {
  generatedAt: string;
  organizationName: string;
  currency: 'INR';
  timezone: string;
  isSuperAdmin: boolean;
  diagnosticsAuthorized: boolean;
  appliedFilters: {
    dateFrom: string | null;
    dateTo: string | null;
    comparePreviousPeriod: boolean;
  };
  commercial: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    pipelineStages: DashboardPipelineStage[];
    monthlySalesTrend: ReportTrendPoint[];
    customerDistribution: ReportDistributionSlice[];
    drillDownRoute: string;
  } | null;
  engineering: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    workload: DashboardEngineerWorkloadItem[];
    drillDownRoute: string;
  } | null;
  machinesAndMaintenance: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    statusDistribution: ReportDistributionSlice[];
    maintenanceMonthlyTrend: ReportTrendPoint[];
    drillDownRoute: string;
  } | null;
  people: {
    authorized: boolean;
    scope: 'ORGANIZATION' | 'SELF_SERVICE';
    kpis: DashboardKpiMetricItem[];
    drillDownRoute: string;
  } | null;
  procurement: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    unavailableIndicators: Array<{
      key: string;
      label: string;
      reason: string;
    }>;
    drillDownRoute: string;
  } | null;
  quality?: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    statusDistribution: ReportDistributionSlice[];
    drillDownRoute: string;
  } | null;
  production?: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    statusDistribution: ReportDistributionSlice[];
    drillDownRoute: string;
  } | null;
  inventory?: {
    authorized: boolean;
    kpis: DashboardKpiMetricItem[];
    drillDownRoute: string;
  } | null;
  unavailableModules: DashboardUnavailableModuleBlock[];
  alerts: DashboardOperationalAlert[];
  queryDurationMs: number;
}
