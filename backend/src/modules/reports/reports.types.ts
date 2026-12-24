import type { AuthenticatedUser } from '../../types/api.types.js';
import type { PaginationMeta } from '../../types/api.types.js';

export const REPORT_CATEGORY_KEYS = [
  'executive',
  'sales',
  'costing',
  'engineering',
  'production',
  'machines',
  'quality',
  'procurement',
  'inventory',
  'finance',
  'people',
] as const;

export type ReportCategoryKey = (typeof REPORT_CATEGORY_KEYS)[number];

export const ACTIVE_REPORT_KEYS = [
  'sales_enquiry_register',
  'sales_rfq_register',
  'sales_quotation_register',
  'sales_order_register',
  'sales_customer_summary',
  'sales_item_summary',
  'costing_sheet_register',
  'costing_breakdown_comparison',
  'costing_invalidations',
  'engineering_dfm_register',
  'engineering_drawing_revisions',
  'engineering_to_costing_conversion',
  'engineering_routing_register',
  'production_work_order_register',
  'production_shop_floor_entries',
  'machine_master_register',
  'machine_availability',
  'machine_utilization',
  'machine_downtime_analysis',
  'machine_production_output',
  'machine_expected_vs_actual',
  'machine_breakdown_history',
  'machine_maintenance_orders',
  'machine_pm_compliance',
  'quality_inspection_register',
  'quality_rejection_register',
  'quality_rework_register',
  'quality_ncr_register',
  'procurement_vendor_register',
  'procurement_raw_material_suppliers',
  'procurement_parts_bom_coverage',
  'inventory_stock_on_hand',
  'inventory_stock_by_item',
  'inventory_stock_by_lot',
  'inventory_bucket_breakdown',
  'inventory_fifo_valuation',
  'inventory_movement_register',
  'inventory_receipt_register',
  'inventory_issue_register',
  'inventory_reservation_register',
  'inventory_production_consumption',
  'inventory_production_returns',
  'inventory_supplier_returns',
  'inventory_adjustments_register',
  'inventory_expiry_near_expiry',
  'inventory_qc_quarantine_rejection',
  'inventory_reversal_history',
  'people_shift_coverage',
  'people_skill_matrix',
  'people_employee_directory',
] as const;

export type ActiveReportKey = (typeof ACTIVE_REPORT_KEYS)[number];

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export type ReportAvailabilityStatus = 'ACTIVE' | 'SOURCE_MODULE_NOT_IMPLEMENTED';

export interface ReportKpiDefinition {
  key: string;
  label: string;
  unit: 'count' | 'currency_inr' | 'percent' | 'minutes' | 'hours';
  formula: string;
  sourceTables: string[];
  dateBasis: string;
  inclusionRule: string;
  exclusionRule: string;
  permissionRequired: string;
}

export interface ReportKpiMetric extends ReportKpiDefinition {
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

export interface ReportDefinitionMeta {
  reportKey: ActiveReportKey;
  category: ReportCategoryKey;
  title: string;
  description: string;
  defaultSortBy: string;
  defaultSortDir: 'asc' | 'desc';
  supportedFilters: Array<
    | 'dateRange'
    | 'customerId'
    | 'vendorId'
    | 'machineId'
    | 'shiftDefinitionId'
    | 'assignedToUserId'
    | 'status'
    | 'search'
  >;
  requiredPermissions: string[];
  drillDownRouteTemplate: string | null;
  columns: ReportColumnDef[];
  kpis: ReportKpiDefinition[];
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

export interface ReportFilterInput {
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
  page: number;
  limit: number;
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

export interface ReportActorContext {
  userId: string;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}
