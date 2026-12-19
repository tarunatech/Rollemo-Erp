import type { PaginationMeta } from '@/types/api.types';

export type ReportCategoryKey =
  | 'executive'
  | 'sales'
  | 'costing'
  | 'engineering'
  | 'production'
  | 'machines'
  | 'quality'
  | 'procurement'
  | 'inventory'
  | 'finance'
  | 'people';

export type ReportAvailabilityStatus = 'ACTIVE' | 'SOURCE_MODULE_NOT_IMPLEMENTED';

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface ReportKpiMetric {
  key: string;
  label: string;
  unit: 'count' | 'currency_inr' | 'percent' | 'minutes' | 'hours';
  formula: string;
  sourceTables: string[];
  dateBasis: string;
  inclusionRule: string;
  exclusionRule: string;
  permissionRequired: string;
  value: number;
  displayValue: string;
  comparisonValue?: number | null;
  comparisonDeltaPct?: number | null;
}

export interface ReportTrendPoint {
  period: string;
  label: string;
  count: number;
  secondaryCount?: number;
  amountInr?: number;
}

export interface ReportDistributionSlice {
  key: string;
  label: string;
  count: number;
  amountInr?: number;
  percentage: number;
}

export interface ReportColumnDef {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  format?: 'text' | 'currency_inr' | 'number' | 'percent' | 'date' | 'status' | 'link';
  linkTemplate?: string;
}

export type ReportFilterField =
  | 'dateRange'
  | 'customerId'
  | 'vendorId'
  | 'machineId'
  | 'shiftDefinitionId'
  | 'assignedToUserId'
  | 'status'
  | 'search';

export interface ReportDefinitionMeta {
  reportKey: string;
  category: ReportCategoryKey;
  title: string;
  description: string;
  defaultSortBy: string;
  defaultSortDir: 'asc' | 'desc';
  supportedFilters: ReportFilterField[];
  requiredPermissions: string[];
  drillDownRouteTemplate: string | null;
  columns: ReportColumnDef[];
}

export interface ReportCategoryCatalogItem {
  category: ReportCategoryKey;
  title: string;
  description: string;
  availabilityStatus: ReportAvailabilityStatus;
  missingSourceReason: string | null;
  requiredCategoryPermission: string;
  requiredDomainPermissions: string[];
  reports: ReportDefinitionMeta[];
}

export interface ReportCatalogResponse {
  categories: ReportCategoryCatalogItem[];
  exportAllowed: boolean;
}

export interface ReportQueryParams {
  dateFrom?: string;
  dateTo?: string;
  comparePreviousPeriod?: boolean;
  customerId?: string;
  vendorId?: string;
  machineId?: string;
  shiftDefinitionId?: string;
  assignedToUserId?: string;
  status?: string;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export type ReportTableRow = Record<string, string | number | boolean | null>;

export interface ExecutiveModuleSummaryCard {
  moduleKey: string;
  title: string;
  availabilityStatus: ReportAvailabilityStatus;
  authorized: boolean;
  missingReason: string | null;
  kpis: ReportKpiMetric[];
  drillDownRoute: string | null;
}

export interface ExecutiveOverviewResponse {
  organizationName: string;
  currency: 'INR';
  appliedFilters: {
    dateFrom: string | null;
    dateTo: string | null;
    comparePreviousPeriod: boolean;
  };
  headlineKpis: ReportKpiMetric[];
  modules: ExecutiveModuleSummaryCard[];
  commercialMonthlyTrend: ReportTrendPoint[];
  maintenanceMonthlyTrend: ReportTrendPoint[];
  queryDurationMs: number;
}

export interface ReportCategorySummaryResponse {
  category: ReportCategoryCatalogItem;
  organizationName: string;
  appliedFilters: {
    dateFrom: string | null;
    dateTo: string | null;
  };
  kpis: ReportKpiMetric[];
  charts: Array<{
    chartKey: string;
    title: string;
    subtitle: string;
    chartType: 'trend' | 'distribution';
    series: ReportTrendPoint[] | ReportDistributionSlice[];
  }>;
  availableReports: ReportDefinitionMeta[];
  queryDurationMs: number;
}

export interface ReportDetailResponse {
  report: ReportDefinitionMeta;
  organizationName: string;
  appliedFilters: {
    dateFrom: string | null;
    dateTo: string | null;
    status: string | null;
    search: string | null;
    customerId: string | null;
    vendorId: string | null;
    machineId: string | null;
    shiftDefinitionId: string | null;
    assignedToUserId: string | null;
    sortBy: string;
    sortDir: 'asc' | 'desc';
  };
  kpis: ReportKpiMetric[];
  rows: ReportTableRow[];
  meta: PaginationMeta;
  exportAllowed: boolean;
  queryDurationMs: number;
}

export interface ReportFilterOptionsResponse {
  customers: Array<{ id: string; label: string }>;
  vendors: Array<{ id: string; label: string }>;
  machines: Array<{ id: string; label: string }>;
  shifts: Array<{ id: string; label: string }>;
  users: Array<{ id: string; label: string }>;
}
