import { auditLogService } from '../audit/index.js';
import {
  assertCanAccessCategory,
  assertCanAccessReport,
  assertCanExportReport,
  canAccessCategory,
  canAccessSpecificReport,
  resolveReportActorPermissions,
  type ResolvedReportActorPermissions,
} from './reports.authz.js';
import { REPORT_CATALOG, REPORT_CATEGORY_MAP } from './reports.catalog.js';
import { generateReportExportFile, MAX_EXPORT_ROWS } from './reports.exporter.js';
import {
  computePreviousDateRange,
  reportsRepository,
  type ReportsRepositoryContract,
} from './reports.repository.js';
import type {
  ActiveReportKey,
  ExecutiveModuleSummaryCard,
  ExecutiveOverviewResponse,
  ExportFormat,
  ReportActorContext,
  ReportCategoryCatalogItem,
  ReportCategoryKey,
  ReportCategorySummaryResponse,
  ReportDetailResponse,
  ReportFilterInput,
  ReportFilterOptionsResponse,
  ReportKpiDefinition,
  ReportKpiMetric,
} from './reports.types.js';

function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatMetricValue(unit: ReportKpiDefinition['unit'], value: number): string {
  switch (unit) {
    case 'currency_inr':
      return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'percent':
      return `${round1(value)}%`;
    case 'minutes':
      return `${Math.round(value).toLocaleString('en-IN')} min`;
    case 'hours':
      return `${round1(value).toLocaleString('en-IN')} hrs`;
    case 'count':
    default:
      return Math.round(value).toLocaleString('en-IN');
  }
}

function computeDeltaPct(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return round1(((current - previous) / Math.abs(previous)) * 100);
}

function buildKpi(
  def: ReportKpiDefinition,
  value: number,
  comparisonValue?: number | null,
): ReportKpiMetric {
  const numericVal = def.unit === 'currency_inr' ? round2(value) : def.unit === 'percent' ? round1(value) : value;
  const cmpVal =
    comparisonValue === null || comparisonValue === undefined
      ? null
      : def.unit === 'currency_inr'
        ? round2(comparisonValue)
        : def.unit === 'percent'
          ? round1(comparisonValue)
          : comparisonValue;
  return {
    ...def,
    value: numericVal,
    displayValue: formatMetricValue(def.unit, numericVal),
    comparisonValue: cmpVal,
    comparisonDeltaPct: computeDeltaPct(numericVal, cmpVal),
  };
}

function findKpiDef(reportKey: ActiveReportKey, kpiKey: string, fallback: ReportKpiDefinition): ReportKpiDefinition {
  for (const cat of REPORT_CATALOG) {
    const rep = cat.reports.find((r) => r.reportKey === reportKey);
    const found = rep?.kpis.find((k) => k.key === kpiKey);
    if (found) return found;
  }
  return fallback;
}

const KPI_DEFS = {
  confirmedSalesInr: findKpiDef('sales_order_register', 'confirmed_sales_inr', {
    key: 'confirmed_sales_inr',
    label: 'Confirmed Sales Revenue (INR)',
    unit: 'currency_inr',
    formula: 'SUM(sales_order_headers.grand_total * exchange_rate_to_inr)',
    sourceTables: ['sales_order_headers'],
    dateBasis: 'sales_order_headers.order_date',
    inclusionRule: 'CONFIRMED, ON_HOLD, PARTIALLY_COMPLETED, COMPLETED sales orders',
    exclusionRule: 'DRAFT, PENDING_APPROVAL, CANCELLED sales orders and all quotations excluded',
    permissionRequired: 'sales_orders.records.read',
  }),
  confirmedSalesCount: findKpiDef('sales_order_register', 'confirmed_order_count', {
    key: 'confirmed_order_count',
    label: 'Confirmed Sales Orders',
    unit: 'count',
    formula: 'COUNT(sales_order_headers.id)',
    sourceTables: ['sales_order_headers'],
    dateBasis: 'sales_order_headers.order_date',
    inclusionRule: 'CONFIRMED, ON_HOLD, PARTIALLY_COMPLETED, COMPLETED orders',
    exclusionRule: 'DRAFT, PENDING_APPROVAL, CANCELLED orders excluded',
    permissionRequired: 'sales_orders.records.read',
  }),
  openQuotePipelineInr: findKpiDef('sales_quotation_register', 'active_quotation_pipeline_inr', {
    key: 'active_quotation_pipeline_inr',
    label: 'Open Quote Pipeline (INR)',
    unit: 'currency_inr',
    formula: 'SUM(quotation_headers.grand_total * exchange_rate_to_inr) WHERE status IN (ISSUED, SENT)',
    sourceTables: ['quotation_headers'],
    dateBasis: 'quotation_headers.created_at',
    inclusionRule: 'Quotations currently ISSUED or SENT awaiting customer decision',
    exclusionRule: 'Never added to confirmed sales revenue',
    permissionRequired: 'quotations.records.read',
  }),
  quoteToSoPct: findKpiDef('sales_quotation_register', 'quote_to_so_conversion_pct', {
    key: 'quote_to_so_conversion_pct',
    label: 'Quote-to-Order Conversion',
    unit: 'percent',
    formula: '(COUNT DISTINCT quotations converted to non-cancelled sales order / COUNT quotations) * 100',
    sourceTables: ['quotation_headers', 'sales_order_headers'],
    dateBasis: 'quotation_headers.created_at',
    inclusionRule: 'Quotations linked to sales_order_headers with status <> CANCELLED',
    exclusionRule: 'Cancelled sales orders excluded',
    permissionRequired: 'quotations.records.read',
  }),
  enquiryTotal: findKpiDef('sales_enquiry_register', 'total_enquiries', {
    key: 'total_enquiries',
    label: 'Total Enquiries',
    unit: 'count',
    formula: 'COUNT(enquiries.id)',
    sourceTables: ['enquiries'],
    dateBasis: 'enquiries.received_at',
    inclusionRule: 'All enquiries in selected window',
    exclusionRule: 'None',
    permissionRequired: 'enquiries.records.read',
  }),
  enquiryConvPct: findKpiDef('sales_enquiry_register', 'enquiry_to_rfq_conversion_pct', {
    key: 'enquiry_to_rfq_conversion_pct',
    label: 'Enquiry-to-RFQ Conversion',
    unit: 'percent',
    formula: '(COUNT enquiries with non-cancelled RFQ / COUNT enquiries) * 100',
    sourceTables: ['enquiries', 'rfqs'],
    dateBasis: 'enquiries.received_at',
    inclusionRule: 'Enquiries converted to non-cancelled RFQs',
    exclusionRule: 'Cancelled RFQs excluded',
    permissionRequired: 'enquiries.records.read',
  }),
  costingApprovedCount: findKpiDef('costing_sheet_register', 'approved_costing_count', {
    key: 'approved_costing_count',
    label: 'Approved Costing Sheets',
    unit: 'count',
    formula: "COUNT(costing_sheets.id) WHERE status = 'APPROVED'",
    sourceTables: ['costing_sheets'],
    dateBasis: 'costing_sheets.created_at',
    inclusionRule: 'Approved frozen costing sheets',
    exclusionRule: 'Draft, rejected, superseded, cancelled excluded',
    permissionRequired: 'costing.sheets.read',
  }),
  costingInvalidationCount: findKpiDef('costing_sheet_register', 'costing_invalidation_events', {
    key: 'costing_invalidation_events',
    label: 'Engineering Invalidations',
    unit: 'count',
    formula: 'COUNT(costing_engineering_invalidations.id)',
    sourceTables: ['costing_engineering_invalidations'],
    dateBasis: 'costing_engineering_invalidations.invalidated_at',
    inclusionRule: 'Append-only costing invalidation events triggered by engineering changes',
    exclusionRule: 'None',
    permissionRequired: 'costing.sheets.read',
  }),
  dfmApprovalRate: {
    key: 'dfm_approval_rate_pct',
    label: 'DFM Approval Rate',
    unit: 'percent',
    formula: "(COUNT dfm_reviews WHERE status = 'APPROVED' / COUNT dfm_reviews) * 100",
    sourceTables: ['dfm_reviews'],
    dateBasis: 'dfm_reviews.created_at',
    inclusionRule: 'All DFM review cycles in selected period',
    exclusionRule: 'None',
    permissionRequired: 'engineering.dfm.read',
  },
  machineActiveCount: findKpiDef('machine_master_register', 'active_machines', {
    key: 'active_machines',
    label: 'Active Fleet Machines',
    unit: 'count',
    formula: "COUNT(machines.id) WHERE is_active = true AND status <> 'RETIRED'",
    sourceTables: ['machines'],
    dateBasis: 'Live machine register state',
    inclusionRule: 'Active, non-retired machines',
    exclusionRule: 'Deactivated or RETIRED machines excluded',
    permissionRequired: 'machines.master.read',
  }),
  maintDowntimeMins: findKpiDef('machine_master_register', 'total_maint_downtime_mins', {
    key: 'total_maint_downtime_mins',
    label: 'Recorded Maintenance Downtime',
    unit: 'minutes',
    formula: 'SUM(machine_maintenance_orders.downtime_minutes)',
    sourceTables: ['machine_maintenance_orders'],
    dateBasis: 'machine_maintenance_orders.reported_at',
    inclusionRule: 'Explicitly logged maintenance downtime across maintenance orders',
    exclusionRule: 'No inferred downtime or OEE fabricated',
    permissionRequired: 'machines.maintenance.read',
  }),
  maintOverduePm: {
    key: 'overdue_pm_plans',
    label: 'Overdue PM Plans',
    unit: 'count',
    formula: 'COUNT(machine_maintenance_plans.id) WHERE is_active = true AND next_due_date < org_today',
    sourceTables: ['machine_maintenance_plans'],
    dateBasis: 'Organization local date (Asia/Kolkata)',
    inclusionRule: 'Active recurring PM plans past next_due_date',
    exclusionRule: 'Inactive PM plans excluded',
    permissionRequired: 'machines.maintenance.read',
  },
  activeVendorsCount: findKpiDef('procurement_vendor_register', 'active_vendors', {
    key: 'active_vendors',
    label: 'Active Vendors',
    unit: 'count',
    formula: "COUNT(vendors.id) WHERE status = 'ACTIVE'",
    sourceTables: ['vendors'],
    dateBasis: 'Current vendor status',
    inclusionRule: 'Active registered suppliers',
    exclusionRule: 'Inactive and blocked vendors excluded',
    permissionRequired: 'vendors.vendor.view',
  }),
  needsReviewLinksCount: findKpiDef('procurement_vendor_register', 'needs_review_suppliers', {
    key: 'needs_review_suppliers',
    label: 'Supplier Links Needing Review',
    unit: 'count',
    formula: "COUNT(raw_material_suppliers.id) WHERE is_active = true AND match_status = 'NEEDS_REVIEW'",
    sourceTables: ['raw_material_suppliers'],
    dateBasis: 'Live item master linkage state',
    inclusionRule: 'Imported raw material supplier labels awaiting canonical Vendor Master mapping',
    exclusionRule: 'Verified vendor links excluded',
    permissionRequired: 'item_master.raw_materials.view',
  }),
  activeShiftAssignments: findKpiDef('people_shift_coverage', 'active_shift_assignments', {
    key: 'active_shift_assignments',
    label: 'Active Shift Assignments',
    unit: 'count',
    formula: "COUNT(employee_shift_assignments.id) WHERE status = 'ACTIVE'",
    sourceTables: ['employee_shift_assignments'],
    dateBasis: 'Live shift roster assignment state',
    inclusionRule: 'Current active shift assignments',
    exclusionRule: 'Closed and cancelled assignments excluded',
    permissionRequired: 'people.shift_assignments.read',
  }),
  verifiedSkillsCount: findKpiDef('people_shift_coverage', 'verified_skills_count', {
    key: 'verified_skills_count',
    label: 'Verified Active Skills',
    unit: 'count',
    formula: "COUNT(employee_skills.id) WHERE status = 'VERIFIED' AND (expiry_date IS NULL OR expiry_date >= org_today)",
    sourceTables: ['employee_skills'],
    dateBasis: 'Organization local date (Asia/Kolkata)',
    inclusionRule: 'Verified skills not past expiry_date',
    exclusionRule: 'Expired, pending, rejected, revoked, superseded excluded',
    permissionRequired: 'people.skills.read',
  }),
} satisfies Record<string, ReportKpiDefinition>;

function computeCategoryKpisFromSummary(
  categoryKey: ReportCategoryKey,
  perms: ResolvedReportActorPermissions,
  totals: Record<string, string>,
): ReportKpiMetric[] {
  switch (categoryKey) {
    case 'sales': {
      const kpis: ReportKpiMetric[] = [];
      if (perms.canReadSalesOrders) {
        kpis.push(buildKpi(KPI_DEFS.confirmedSalesInr, toNum(totals.confirmed_sales_inr)));
        kpis.push(buildKpi(KPI_DEFS.confirmedSalesCount, toNum(totals.confirmed_so_count)));
      }
      if (perms.canReadQuotations) {
        kpis.push(buildKpi(KPI_DEFS.openQuotePipelineInr, toNum(totals.open_quotes_inr)));
      }
      if (perms.canReadEnquiries) {
        const totalEnq = toNum(totals.enquiries_total);
        const convEnq = toNum(totals.enquiries_converted);
        kpis.push(buildKpi(KPI_DEFS.enquiryTotal, totalEnq));
        kpis.push(
          buildKpi(KPI_DEFS.enquiryConvPct, totalEnq > 0 ? (convEnq / totalEnq) * 100 : 0),
        );
      }
      return kpis;
    }
    case 'costing': {
      const kpis: ReportKpiMetric[] = [];
      if (perms.canReadCosting) {
        kpis.push(buildKpi(KPI_DEFS.costingApprovedCount, toNum(totals.approved_count)));
        kpis.push(buildKpi(KPI_DEFS.costingInvalidationCount, toNum(totals.invalidations)));
        kpis.push(
          buildKpi(
            {
              key: 'avg_approved_margin_pct',
              label: 'Avg Approved Margin',
              unit: 'percent',
              formula: "AVG(costing_sheets.effective_margin_pct) WHERE status = 'APPROVED'",
              sourceTables: ['costing_sheets'],
              dateBasis: 'costing_sheets.created_at',
              inclusionRule: 'Approved frozen costing sheets',
              exclusionRule: 'Unapproved or cancelled sheets excluded',
              permissionRequired: 'costing.sheets.read',
            },
            toNum(totals.avg_margin_pct),
          ),
        );
      }
      return kpis;
    }
    case 'engineering': {
      const totalDfm = toNum(totals.total_dfm);
      const approvedDfm = toNum(totals.approved_dfm);
      const convertedToCosting = toNum(totals.converted_to_costing);
      return [
        buildKpi(
          {
            key: 'total_dfm_reviews',
            label: 'Total DFM Reviews',
            unit: 'count',
            formula: 'COUNT(dfm_reviews.id)',
            sourceTables: ['dfm_reviews'],
            dateBasis: 'dfm_reviews.created_at',
            inclusionRule: 'All DFM review cycles in period',
            exclusionRule: 'None',
            permissionRequired: 'engineering.dfm.read',
          },
          totalDfm,
        ),
        buildKpi(KPI_DEFS.dfmApprovalRate, totalDfm > 0 ? (approvedDfm / totalDfm) * 100 : 0),
        buildKpi(
          {
            key: 'dfm_to_costing_pct',
            label: 'Approved DFM -> Costing Rate',
            unit: 'percent',
            formula: '(COUNT approved DFM with linked costing_sheets / COUNT approved DFM) * 100',
            sourceTables: ['dfm_reviews', 'costing_sheets'],
            dateBasis: 'dfm_reviews.created_at',
            inclusionRule: 'Approved DFM reviews handed off to costing',
            exclusionRule: 'Unapproved DFMs excluded from denominator',
            permissionRequired: 'engineering.dfm.read',
          },
          approvedDfm > 0 ? (convertedToCosting / approvedDfm) * 100 : 0,
        ),
        buildKpi(
          {
            key: 'active_drawing_revisions',
            label: 'Active Drawing Revisions',
            unit: 'count',
            formula: "COUNT(engineering_drawing_revisions.id) WHERE status = 'ACTIVE'",
            sourceTables: ['engineering_drawing_revisions'],
            dateBasis: 'Live drawing revision state',
            inclusionRule: 'Active released customer drawings',
            exclusionRule: 'Superseded drawings excluded',
            permissionRequired: 'engineering.dfm.read',
          },
          toNum(totals.active_drawings),
        ),
      ];
    }
    case 'machines': {
      const kpis: ReportKpiMetric[] = [
        buildKpi(KPI_DEFS.machineActiveCount, toNum(totals.active_machines)),
        buildKpi(
          {
            key: 'available_machines_count',
            label: 'Available Machines',
            unit: 'count',
            formula: "COUNT(machines.id) WHERE is_active = true AND status = 'IDLE'",
            sourceTables: ['machines'],
            dateBasis: 'Live machine status',
            inclusionRule: 'Active machines currently in IDLE (Available) status',
            exclusionRule: 'Running, Maintenance, Breakdown, Inactive, Retired excluded',
            permissionRequired: 'machines.master.read',
          },
          toNum(totals.available_count),
        ),
        buildKpi(
          {
            key: 'running_machines_count',
            label: 'Running Machines',
            unit: 'count',
            formula: "COUNT(machines.id) WHERE is_active = true AND status = 'RUNNING'",
            sourceTables: ['machines'],
            dateBasis: 'Live machine status',
            inclusionRule: 'Active machines currently RUNNING',
            exclusionRule: 'Non-running machines excluded',
            permissionRequired: 'machines.master.read',
          },
          toNum(totals.running_count),
        ),
        buildKpi(
          {
            key: 'breakdown_machines_count',
            label: 'Machines In Breakdown',
            unit: 'count',
            formula: "COUNT(machines.id) WHERE is_active = true AND status = 'BREAKDOWN'",
            sourceTables: ['machines'],
            dateBasis: 'Live machine status',
            inclusionRule: 'Active machines currently in BREAKDOWN status',
            exclusionRule: 'Retired/inactive machines excluded',
            permissionRequired: 'machines.master.read',
          },
          toNum(totals.breakdown_count),
        ),
      ];
      if (perms.canReadMaintenance) {
        kpis.push(buildKpi(KPI_DEFS.maintDowntimeMins, toNum(totals.downtime_mins)));
        kpis.push(buildKpi(KPI_DEFS.maintOverduePm, toNum(totals.overdue_pm)));
      }
      return kpis;
    }
    case 'procurement': {
      const kpis: ReportKpiMetric[] = [];
      if (perms.canReadVendors) {
        kpis.push(buildKpi(KPI_DEFS.activeVendorsCount, toNum(totals.active_vendors)));
      }
      if (perms.canReadRawMaterials) {
        kpis.push(buildKpi(KPI_DEFS.needsReviewLinksCount, toNum(totals.needs_review_links)));
        kpis.push(
          buildKpi(
            {
              key: 'active_raw_materials',
              label: 'Active Raw Materials',
              unit: 'count',
              formula: 'COUNT(raw_materials.id) WHERE is_active = true',
              sourceTables: ['raw_materials'],
              dateBasis: 'Live item master catalog',
              inclusionRule: 'Active raw material master items',
              exclusionRule: 'Deactivated items excluded',
              permissionRequired: 'item_master.raw_materials.view',
            },
            toNum(totals.active_materials),
          ),
        );
      }
      if (perms.canReadParts) {
        kpis.push(
          buildKpi(
            {
              key: 'active_parts_catalog',
              label: 'Active Parts Catalog',
              unit: 'count',
              formula: 'COUNT(parts.id) WHERE is_active = true',
              sourceTables: ['parts'],
              dateBasis: 'Live item master parts catalog',
              inclusionRule: 'Active manufactured/purchased parts',
              exclusionRule: 'Deactivated parts excluded',
              permissionRequired: 'item_master.parts.view',
            },
            toNum(totals.active_parts),
          ),
        );
      }
      return kpis;
    }
    case 'people': {
      const kpis: ReportKpiMetric[] = [];
      if (perms.canReadShiftAssignments) {
        kpis.push(buildKpi(KPI_DEFS.activeShiftAssignments, toNum(totals.active_assignments)));
      }
      if (perms.canReadSkills) {
        kpis.push(buildKpi(KPI_DEFS.verifiedSkillsCount, toNum(totals.verified_skills)));
        kpis.push(
          buildKpi(
            {
              key: 'pending_skill_verifications',
              label: 'Skills Pending Verification',
              unit: 'count',
              formula: "COUNT(employee_skills.id) WHERE status = 'PENDING_VERIFICATION'",
              sourceTables: ['employee_skills'],
              dateBasis: 'Live skill matrix state',
              inclusionRule: 'Submitted skill records awaiting supervisor verification',
              exclusionRule: 'Draft, verified, expired, rejected, revoked excluded',
              permissionRequired: 'people.skills.read',
            },
            toNum(totals.pending_verify_skills),
          ),
        );
      }
      if (perms.canReadEmployees) {
        kpis.push(
          buildKpi(
            {
              key: 'active_employees_count',
              label: 'Active Employees',
              unit: 'count',
              formula: "COUNT(employee_profiles.id) WHERE is_active = true AND employment_status = 'ACTIVE'",
              sourceTables: ['employee_profiles'],
              dateBasis: 'Live HR employee profile status',
              inclusionRule: 'Active employees with HR directory visibility',
              exclusionRule: 'Terminated/inactive/on-leave profiles excluded',
              permissionRequired: 'employees.profiles.read',
            },
            toNum(totals.active_employees),
          ),
        );
      }
      return kpis;
    }
    case 'inventory': {
      const kpis: ReportKpiMetric[] = [
        buildKpi(
          {
            key: 'configured_items',
            label: 'Configured Items',
            unit: 'count',
            formula: 'COUNT(inventory_item_configs.id) WHERE is_active = true',
            sourceTables: ['inventory_item_configs'],
            dateBasis: 'Live item registry',
            inclusionRule: 'Active configured inventory items',
            exclusionRule: 'Inactive items excluded',
            permissionRequired: 'inventory.stock.read',
          },
          toNum(totals.configured_items),
        ),
        buildKpi(
          {
            key: 'available_qty',
            label: 'Available Stock Qty',
            unit: 'count',
            formula: 'SUM(inventory_lots.available_qty)',
            sourceTables: ['inventory_lots'],
            dateBasis: 'Live lot balance',
            inclusionRule: 'Unheld, unexpired accepted available stock',
            exclusionRule: 'Reserved, quarantined, consumed, rejected excluded',
            permissionRequired: 'inventory.stock.read',
          },
          toNum(totals.available_qty),
        ),
        buildKpi(
          {
            key: 'reserved_qty',
            label: 'Reserved Stock Qty',
            unit: 'count',
            formula: 'SUM(inventory_lots.reserved_qty)',
            sourceTables: ['inventory_lots'],
            dateBasis: 'Live lot balance',
            inclusionRule: 'Open lot allocations pinned to work/sales orders',
            exclusionRule: 'Available and consumed stock excluded',
            permissionRequired: 'inventory.stock.read',
          },
          toNum(totals.reserved_qty),
        ),
        buildKpi(
          {
            key: 'quarantined_qty',
            label: 'Quarantined Stock Qty',
            unit: 'count',
            formula: 'SUM(inventory_lots.quarantined_qty)',
            sourceTables: ['inventory_lots'],
            dateBasis: 'Live lot balance',
            inclusionRule: 'Pending QC, QC-held, and expiry-quarantined stock',
            exclusionRule: 'Released available stock excluded',
            permissionRequired: 'inventory.stock.read',
          },
          toNum(totals.quarantined_qty),
        ),
      ];
      if (perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read')) {
        kpis.push(
          buildKpi(
            {
              key: 'total_valuation_inr',
              label: 'Total On-Hand FIFO Valuation',
              unit: 'currency_inr',
              formula: 'SUM((available_qty + reserved_qty + quarantined_qty) * unit_cost_inr)',
              sourceTables: ['inventory_lots'],
              dateBasis: 'Live FIFO lot cost',
              inclusionRule: 'On-hand lots weighted by lot INR unit cost',
              exclusionRule: 'Consumed and rejected stock excluded',
              permissionRequired: 'inventory.valuation.read',
            },
            toNum(totals.total_valuation_inr),
          ),
        );
      }
      return kpis;
    }
    case 'production': {
      return [
        buildKpi(
          {
            key: 'active_work_orders',
            label: 'Active Work Orders',
            unit: 'count',
            formula: "COUNT(production_work_orders.id) WHERE status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD')",
            sourceTables: ['production_work_orders'],
            dateBasis: 'production_work_orders.created_at',
            inclusionRule: 'Released, in-progress, and on-hold work orders',
            exclusionRule: 'Draft, completed, and cancelled work orders excluded',
            permissionRequired: 'production.orders.read',
          },
          toNum(totals.active_work_orders),
        ),
        buildKpi(
          {
            key: 'completed_good_qty',
            label: 'QC-Accepted Good Output',
            unit: 'count',
            formula: 'SUM(production_work_orders.completed_good_qty)',
            sourceTables: ['production_work_orders'],
            dateBasis: 'production_work_orders.created_at',
            inclusionRule: 'Units approved through final Quality Control gate',
            exclusionRule: 'Uninspected operator output, rework, and scrap excluded',
            permissionRequired: 'production.orders.read',
          },
          toNum(totals.completed_good_qty),
        ),
        buildKpi(
          {
            key: 'awaiting_qc_operations',
            label: 'Operations Awaiting QC',
            unit: 'count',
            formula: "COUNT(work_order_operations.id) WHERE status = 'AWAITING_QC'",
            sourceTables: ['work_order_operations'],
            dateBasis: 'Live operation gate status',
            inclusionRule: 'Operations locked pending QC inspection disposition',
            exclusionRule: 'Completed and locked upstream operations excluded',
            permissionRequired: 'production.orders.read',
          },
          toNum(totals.awaiting_qc_operations),
        ),
        buildKpi(
          {
            key: 'production_scrap_qty',
            label: 'Total Production Scrap Qty',
            unit: 'count',
            formula: 'SUM(production_work_orders.scrap_qty)',
            sourceTables: ['production_work_orders'],
            dateBasis: 'production_work_orders.created_at',
            inclusionRule: 'Combined operator-logged scrap and QC-rejected scrap',
            exclusionRule: 'Reworkable and accepted units excluded',
            permissionRequired: 'production.orders.read',
          },
          toNum(totals.production_scrap_qty),
        ),
      ];
    }
    case 'quality': {
      return [
        buildKpi(
          {
            key: 'pending_inspections_count',
            label: 'Pending / Open Inspections',
            unit: 'count',
            formula: "COUNT(quality_inspections.id) WHERE status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED')",
            sourceTables: ['quality_inspections'],
            dateBasis: 'quality_inspections.created_at',
            inclusionRule: 'Inspections awaiting measurement, submission, or QC approval',
            exclusionRule: 'Finalized and closed inspections excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.pending_inspections_count),
        ),
        buildKpi(
          {
            key: 'total_accepted_qty',
            label: 'QC Accepted Qty',
            unit: 'count',
            formula: 'SUM(quality_inspections.accepted_qty)',
            sourceTables: ['quality_inspections'],
            dateBasis: 'quality_inspections.created_at',
            inclusionRule: 'Accepted units released to production or finished goods',
            exclusionRule: 'Rework and rejected quantities strictly excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.total_accepted_qty),
        ),
        buildKpi(
          {
            key: 'total_rework_qty',
            label: 'QC Rework Isolated Qty',
            unit: 'count',
            formula: 'SUM(quality_inspections.rework_qty)',
            sourceTables: ['quality_inspections'],
            dateBasis: 'quality_inspections.created_at',
            inclusionRule: 'Units isolated in rework queue awaiting reinspection',
            exclusionRule: 'Accepted and rejected scrap quantities excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.total_rework_qty),
        ),
        buildKpi(
          {
            key: 'total_rejected_qty',
            label: 'QC Rejected / Scrap Qty',
            unit: 'count',
            formula: 'SUM(quality_inspections.rejected_qty)',
            sourceTables: ['quality_inspections'],
            dateBasis: 'quality_inspections.created_at',
            inclusionRule: 'Units rejected or scrapped at inspection gates',
            exclusionRule: 'Accepted and rework quantities strictly excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.total_rejected_qty),
        ),
        buildKpi(
          {
            key: 'open_rework_orders_count',
            label: 'Open Rework Orders',
            unit: 'count',
            formula: "COUNT(quality_rework_orders.id) WHERE status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION')",
            sourceTables: ['quality_rework_orders'],
            dateBasis: 'Live rework order balance',
            inclusionRule: 'Active rework orders pending completion or reinspection',
            exclusionRule: 'Closed and fully reinspected rework orders excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.open_rework_orders_count),
        ),
        buildKpi(
          {
            key: 'open_ncrs_count',
            label: 'Open NCRs',
            unit: 'count',
            formula: "COUNT(quality_ncrs.id) WHERE status <> 'CLOSED'",
            sourceTables: ['quality_ncrs'],
            dateBasis: 'Live NCR ledger state',
            inclusionRule: 'Open non-conformance reports awaiting closure verification',
            exclusionRule: 'Closed NCRs excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.open_ncrs_count),
        ),
        buildKpi(
          {
            key: 'overdue_capas_count',
            label: 'Overdue CAPAs',
            unit: 'count',
            formula:
              "COUNT(quality_capas.id) WHERE status IN ('OPEN', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'INEFFECTIVE') AND target_date < CURRENT_ORG_DATE",
            sourceTables: ['quality_capas'],
            dateBasis: 'quality_capas.target_date in organization timezone',
            inclusionRule: 'Unverified/open CAPAs whose target completion date has elapsed',
            exclusionRule: 'Verified effective and closed CAPAs excluded',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.overdue_capas_count),
        ),
        buildKpi(
          {
            key: 'operator_scrap_qty',
            label: 'Operator Stage Scrap Qty',
            unit: 'count',
            formula: 'SUM(qc_production_phases.operator_rejected_qty)',
            sourceTables: ['qc_production_phases'],
            dateBasis: 'qc_production_phases.created_at',
            inclusionRule: 'Scrap recorded directly by operators during shop-floor stage completion',
            exclusionRule: 'QC gate disposition rejections excluded to avoid double counting',
            permissionRequired: 'quality.inspections.read',
          },
          toNum(totals.operator_scrap_qty),
        ),
      ];
    }
    default:
      return [];
  }
}

export function createReportsService(repo: ReportsRepositoryContract = reportsRepository) {
  return {
    async getCatalog(actor: ReportActorContext): Promise<{
      categories: ReportCategoryCatalogItem[];
      exportAllowed: boolean;
    }> {
      const perms = await resolveReportActorPermissions(actor);
      const categories = REPORT_CATALOG.filter((cat) => canAccessCategory(perms, cat)).map((cat) => ({
        ...cat,
        reports: cat.reports.filter((rep) => canAccessSpecificReport(perms, rep)),
      }));
      return {
        categories,
        exportAllowed: perms.canExportAnalytics,
      };
    },

    async getExecutiveOverview(
      actor: ReportActorContext,
      filters: ReportFilterInput,
    ): Promise<ExecutiveOverviewResponse> {
      const startMs = Date.now();
      const { perms } = await assertCanAccessCategory(actor, 'executive');

      const currentAgg = await repo.getExecutiveAggregates(perms, filters);
      const prevRange = filters.comparePreviousPeriod
        ? computePreviousDateRange(filters.dateFrom, filters.dateTo)
        : null;
      const prevAgg = prevRange
        ? await repo.getExecutiveAggregates(perms, {
            ...filters,
            dateFrom: prevRange.dateFrom,
            dateTo: prevRange.dateTo,
          })
        : null;

      const headlineKpis: ReportKpiMetric[] = [];
      const modules: ExecutiveModuleSummaryCard[] = [];

      if (perms.canReadSalesOrders && currentAgg.salesOrder) {
        const curRev = toNum(currentAgg.salesOrder.confirmed_value_inr);
        const prevRev = prevAgg?.salesOrder ? toNum(prevAgg.salesOrder.confirmed_value_inr) : null;
        const curCnt = toNum(currentAgg.salesOrder.confirmed_count);
        const prevCnt = prevAgg?.salesOrder ? toNum(prevAgg.salesOrder.confirmed_count) : null;
        headlineKpis.push(buildKpi(KPI_DEFS.confirmedSalesInr, curRev, prevRev));
        headlineKpis.push(buildKpi(KPI_DEFS.confirmedSalesCount, curCnt, prevCnt));
        modules.push({
          moduleKey: 'sales_orders',
          title: 'Confirmed Sales Orders',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [
            buildKpi(KPI_DEFS.confirmedSalesInr, curRev, prevRev),
            buildKpi(KPI_DEFS.confirmedSalesCount, curCnt, prevCnt),
          ],
          drillDownRoute: '/reports/view/sales_order_register',
        });
      }

      if (perms.canReadQuotations && currentAgg.quote) {
        const curPipe = toNum(currentAgg.quote.open_pipeline_inr);
        const prevPipe = prevAgg?.quote ? toNum(prevAgg.quote.open_pipeline_inr) : null;
        const totalQ = toNum(currentAgg.quote.total);
        const convQ = toNum(currentAgg.quote.converted_to_so_count);
        const curConvPct = totalQ > 0 ? (convQ / totalQ) * 100 : 0;
        const prevTotalQ = prevAgg?.quote ? toNum(prevAgg.quote.total) : null;
        const prevConvPct =
          prevAgg?.quote && prevTotalQ !== null
            ? prevTotalQ > 0
              ? (toNum(prevAgg.quote.converted_to_so_count) / prevTotalQ) * 100
              : 0
            : null;
        headlineKpis.push(buildKpi(KPI_DEFS.openQuotePipelineInr, curPipe, prevPipe));
        headlineKpis.push(buildKpi(KPI_DEFS.quoteToSoPct, curConvPct, prevConvPct));
        modules.push({
          moduleKey: 'quotations',
          title: 'Commercial Quote Pipeline',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [
            buildKpi(KPI_DEFS.openQuotePipelineInr, curPipe, prevPipe),
            buildKpi(KPI_DEFS.quoteToSoPct, curConvPct, prevConvPct),
          ],
          drillDownRoute: '/reports/view/sales_quotation_register',
        });
      }

      if (perms.canReadCosting && currentAgg.costing) {
        modules.push({
          moduleKey: 'costing',
          title: 'Costing & Snapshot Control',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [
            buildKpi(
              KPI_DEFS.costingApprovedCount,
              toNum(currentAgg.costing.approved_count),
              prevAgg?.costing ? toNum(prevAgg.costing.approved_count) : null,
            ),
            buildKpi(
              KPI_DEFS.costingInvalidationCount,
              toNum(currentAgg.costing.invalidation_count),
              prevAgg?.costing ? toNum(prevAgg.costing.invalidation_count) : null,
            ),
          ],
          drillDownRoute: '/reports/category/costing',
        });
      }

      if (perms.canReadEngineering && currentAgg.engineering) {
        const curTot = toNum(currentAgg.engineering.total_dfm);
        const curApp = toNum(currentAgg.engineering.approved_dfm);
        const curRate = curTot > 0 ? (curApp / curTot) * 100 : 0;
        const prevRate =
          prevAgg?.engineering
            ? toNum(prevAgg.engineering.total_dfm) > 0
              ? (toNum(prevAgg.engineering.approved_dfm) / toNum(prevAgg.engineering.total_dfm)) * 100
              : 0
            : null;
        headlineKpis.push(buildKpi(KPI_DEFS.dfmApprovalRate, curRate, prevRate));
        modules.push({
          moduleKey: 'engineering',
          title: 'Engineering & DFM',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [buildKpi(KPI_DEFS.dfmApprovalRate, curRate, prevRate)],
          drillDownRoute: '/reports/category/engineering',
        });
      }

      if (perms.canReadMachines || perms.canReadMaintenance) {
        const machineKpis: ReportKpiMetric[] = [];
        if (perms.canReadMachines && currentAgg.machine) {
          machineKpis.push(buildKpi(KPI_DEFS.machineActiveCount, toNum(currentAgg.machine.active_count)));
        }
        if (perms.canReadMaintenance && currentAgg.maintenance) {
          const holds = toNum(currentAgg.maintenance.active_holds);
          headlineKpis.push(buildKpi(
            {
              key: 'active_maintenance_holds',
              label: 'Active Maintenance Holds',
              unit: 'count',
              formula: 'COUNT(machine_maintenance_orders.id) WHERE blocking_hold_active = true',
              sourceTables: ['machine_maintenance_orders'],
              dateBasis: 'Live machine hold state',
              inclusionRule: 'Open maintenance orders with blocking production hold active',
              exclusionRule: 'Released/closed orders excluded',
              permissionRequired: 'machines.maintenance.read',
            },
            holds,
          ));
          machineKpis.push(buildKpi(KPI_DEFS.maintDowntimeMins, toNum(currentAgg.maintenance.downtime_mins)));
          machineKpis.push(buildKpi(KPI_DEFS.maintOverduePm, toNum(currentAgg.maintenance.overdue_pm)));
        }
        modules.push({
          moduleKey: 'machines',
          title: 'Machine Master & Maintenance',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: machineKpis,
          drillDownRoute: '/reports/category/machines',
        });
      }

      if (currentAgg.people && (perms.canReadShiftAssignments || perms.canReadSkills || perms.canReadEmployees)) {
        const peopleKpis: ReportKpiMetric[] = [];
        if (perms.canReadShiftAssignments) {
          peopleKpis.push(buildKpi(KPI_DEFS.activeShiftAssignments, toNum(currentAgg.people.active_assignments)));
        }
        if (perms.canReadSkills) {
          peopleKpis.push(buildKpi(KPI_DEFS.verifiedSkillsCount, toNum(currentAgg.people.verified_skills)));
        }
        modules.push({
          moduleKey: 'people',
          title: 'Employees, Shifts & Skills',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: peopleKpis,
          drillDownRoute: '/reports/category/people',
        });
      }

      if (currentAgg.production && perms.canReadProduction) {
        modules.push({
          moduleKey: 'production',
          title: 'Production & Shop Floor',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [
            buildKpi(
              {
                key: 'active_work_orders',
                label: 'Active Work Orders',
                unit: 'count',
                formula: "COUNT(production_work_orders.id) WHERE status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD')",
                sourceTables: ['production_work_orders'],
                dateBasis: 'production_work_orders.created_at',
                inclusionRule: 'Released, in-progress, and on-hold work orders',
                exclusionRule: 'Draft, completed, and cancelled work orders excluded',
                permissionRequired: 'production.orders.read',
              },
              toNum(currentAgg.production.active_work_orders),
            ),
            buildKpi(
              {
                key: 'completed_good_qty',
                label: 'QC-Accepted Good Output',
                unit: 'count',
                formula: 'SUM(production_work_orders.completed_good_qty)',
                sourceTables: ['production_work_orders'],
                dateBasis: 'production_work_orders.created_at',
                inclusionRule: 'Final-phase QC accepted units',
                exclusionRule: 'Uninspected output and scrap excluded',
                permissionRequired: 'production.orders.read',
              },
              toNum(currentAgg.production.completed_good_qty),
            ),
          ],
          drillDownRoute: '/reports/category/production',
        });
      }

      if (currentAgg.quality && perms.canReadQuality) {
        modules.push({
          moduleKey: 'quality',
          title: 'Quality Management & Inspections',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: [
            buildKpi(
              {
                key: 'pending_inspections',
                label: 'Pending Inspections',
                unit: 'count',
                formula: "COUNT(quality_inspections.id) WHERE status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED')",
                sourceTables: ['quality_inspections'],
                dateBasis: 'quality_inspections.created_at',
                inclusionRule: 'Open inspections requiring measurement or approval',
                exclusionRule: 'Finalized and closed inspections excluded',
                permissionRequired: 'quality.inspections.read',
              },
              toNum(currentAgg.quality.pending_inspections),
            ),
            buildKpi(
              {
                key: 'rejected_qty',
                label: 'Rejected / Scrap Qty',
                unit: 'count',
                formula: 'SUM(quality_inspections.rejected_qty)',
                sourceTables: ['quality_inspections'],
                dateBasis: 'quality_inspections.created_at',
                inclusionRule: 'Finalized rejected units excluded from production',
                exclusionRule: 'Accepted and rework units excluded',
                permissionRequired: 'quality.inspections.read',
              },
              toNum(currentAgg.quality.total_rejected_qty),
            ),
            buildKpi(
              {
                key: 'rework_qty',
                label: 'Rework Isolated Qty',
                unit: 'count',
                formula: 'SUM(quality_inspections.rework_qty)',
                sourceTables: ['quality_inspections'],
                dateBasis: 'quality_inspections.created_at',
                inclusionRule: 'Units held in isolated rework queue',
                exclusionRule: 'Accepted and rejected scrap units excluded',
                permissionRequired: 'quality.inspections.read',
              },
              toNum(currentAgg.quality.total_rework_qty),
            ),
          ],
          drillDownRoute: '/reports/category/quality',
        });
      }

      if (currentAgg.inventory && perms.canReadInventory) {
        const invKpis: ReportKpiMetric[] = [
          buildKpi(
            {
              key: 'available_qty',
              label: 'Available Stock Qty',
              unit: 'count',
              formula: 'SUM(inventory_lots.available_qty)',
              sourceTables: ['inventory_lots'],
              dateBasis: 'Live lot balance',
              inclusionRule: 'Unheld, unexpired accepted available stock',
              exclusionRule: 'Reserved and quarantined stock excluded',
              permissionRequired: 'inventory.stock.read',
            },
            toNum(currentAgg.inventory.available_qty),
          ),
          buildKpi(
            {
              key: 'quarantined_qty',
              label: 'Quarantined Stock Qty',
              unit: 'count',
              formula: 'SUM(inventory_lots.quarantined_qty)',
              sourceTables: ['inventory_lots'],
              dateBasis: 'Live lot balance',
              inclusionRule: 'Pending QC, QC-held, and expired lots',
              exclusionRule: 'Available stock excluded',
              permissionRequired: 'inventory.stock.read',
            },
            toNum(currentAgg.inventory.quarantined_qty),
          ),
        ];
        if (perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read')) {
          invKpis.push(
            buildKpi(
              {
                key: 'total_valuation_inr',
                label: 'FIFO On-Hand Valuation (INR)',
                unit: 'currency_inr',
                formula: 'SUM((available + reserved + quarantined) * unit_cost_inr)',
                sourceTables: ['inventory_lots'],
                dateBasis: 'Live FIFO lot cost',
                inclusionRule: 'Physical on-hand lots',
                exclusionRule: 'Consumed and rejected stock excluded',
                permissionRequired: 'inventory.valuation.read',
              },
              toNum(currentAgg.inventory.total_valuation_inr),
            ),
          );
        }
        modules.push({
          moduleKey: 'inventory',
          title: 'Inventory & FIFO Stores',
          availabilityStatus: 'ACTIVE',
          authorized: true,
          missingReason: null,
          kpis: invKpis,
          drillDownRoute: '/reports/category/inventory',
        });
      }

      // Transparent status cards for documented ERP modules not yet built (for permitted users)
      const pendingCategories: ReportCategoryKey[] = ['finance'];
      for (const pendingKey of pendingCategories) {
        const catMeta = REPORT_CATEGORY_MAP.get(pendingKey);
        if (catMeta && canAccessCategory(perms, catMeta)) {
          modules.push({
            moduleKey: pendingKey,
            title: catMeta.title,
            availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
            authorized: true,
            missingReason: catMeta.missingSourceReason,
            kpis: [],
            drillDownRoute: `/reports/category/${pendingKey}`,
          });
        }
      }

      return {
        organizationName: currentAgg.org.organizationName,
        currency: 'INR',
        appliedFilters: {
          dateFrom: filters.dateFrom ?? null,
          dateTo: filters.dateTo ?? null,
          comparePreviousPeriod: Boolean(filters.comparePreviousPeriod && prevRange),
        },
        headlineKpis,
        modules,
        commercialMonthlyTrend: perms.canReadSalesOrders ? currentAgg.commercialMonthlyTrend : [],
        maintenanceMonthlyTrend: perms.canReadMaintenance ? currentAgg.maintenanceMonthlyTrend : [],
        queryDurationMs: Date.now() - startMs,
      };
    },

    async getCategorySummary(
      actor: ReportActorContext,
      categoryKey: ReportCategoryKey,
      filters: ReportFilterInput,
    ): Promise<ReportCategorySummaryResponse> {
      const startMs = Date.now();
      const { perms, category } = await assertCanAccessCategory(actor, categoryKey);

      if (category.availabilityStatus === 'SOURCE_MODULE_NOT_IMPLEMENTED') {
        const org = await repo.resolveOrganizationContext();
        return {
          category: { ...category, reports: [] },
          organizationName: org.organizationName,
          appliedFilters: {
            dateFrom: filters.dateFrom ?? null,
            dateTo: filters.dateTo ?? null,
          },
          kpis: [],
          charts: [],
          availableReports: [],
          queryDurationMs: Date.now() - startMs,
        };
      }

      if (categoryKey === 'executive') {
        const exec = await this.getExecutiveOverview(actor, filters);
        return {
          category: { ...category, reports: [] },
          organizationName: exec.organizationName,
          appliedFilters: {
            dateFrom: exec.appliedFilters.dateFrom,
            dateTo: exec.appliedFilters.dateTo,
          },
          kpis: exec.headlineKpis,
          charts: [
            ...(exec.commercialMonthlyTrend.length > 0
              ? [
                  {
                    chartKey: 'exec_commercial_trend',
                    title: 'Confirmed Sales Monthly Trend (INR)',
                    subtitle: 'Confirmed Sales Orders (excludes quotes & cancelled orders)',
                    chartType: 'trend' as const,
                    series: exec.commercialMonthlyTrend,
                  },
                ]
              : []),
            ...(exec.maintenanceMonthlyTrend.length > 0
              ? [
                  {
                    chartKey: 'exec_maint_trend',
                    title: 'Maintenance Orders & Downtime Trend',
                    subtitle: 'Recorded maintenance tickets and downtime minutes',
                    chartType: 'trend' as const,
                    series: exec.maintenanceMonthlyTrend,
                  },
                ]
              : []),
          ],
          availableReports: [],
          queryDurationMs: Date.now() - startMs,
        };
      }

      const summary = await repo.getCategorySummaryData(categoryKey, perms, filters);
      const kpis = computeCategoryKpisFromSummary(
        categoryKey,
        perms,
        summary.totals as Record<string, string>,
      );
      const availableReports = category.reports.filter((rep) => canAccessSpecificReport(perms, rep));

      return {
        category: { ...category, reports: availableReports },
        organizationName: summary.org.organizationName,
        appliedFilters: {
          dateFrom: filters.dateFrom ?? null,
          dateTo: filters.dateTo ?? null,
        },
        kpis,
        charts: summary.charts,
        availableReports,
        queryDurationMs: Date.now() - startMs,
      };
    },

    async getReportDetail(
      actor: ReportActorContext,
      reportKey: ActiveReportKey,
      filters: ReportFilterInput,
    ): Promise<ReportDetailResponse> {
      const startMs = Date.now();
      const { perms, report } = await assertCanAccessReport(actor, reportKey);

      const [rowsResult, summary] = await Promise.all([
        repo.queryReportRows(reportKey, filters, undefined, perms),
        report.kpis.length > 0
          ? repo.getCategorySummaryData(report.category, perms, filters)
          : Promise.resolve(null),
      ]);

      const categoryKpis = summary
        ? computeCategoryKpisFromSummary(
            report.category,
            perms,
            summary.totals as Record<string, string>,
          )
        : [];
      const reportKpis = report.kpis.map((def) => {
        const matched = categoryKpis.find((k) => k.key === def.key);
        return matched ?? buildKpi(def, rowsResult.meta.total);
      });

      const effectiveSortBy = filters.sortBy || report.defaultSortBy;
      const effectiveSortDir = filters.sortDir || report.defaultSortDir;

      return {
        report,
        organizationName: rowsResult.organizationName,
        appliedFilters: {
          dateFrom: filters.dateFrom ?? null,
          dateTo: filters.dateTo ?? null,
          status: filters.status ?? null,
          search: filters.search ?? null,
          customerId: filters.customerId ?? null,
          vendorId: filters.vendorId ?? null,
          machineId: filters.machineId ?? null,
          shiftDefinitionId: filters.shiftDefinitionId ?? null,
          assignedToUserId: filters.assignedToUserId ?? null,
          sortBy: effectiveSortBy,
          sortDir: effectiveSortDir,
        },
        kpis: reportKpis,
        rows: rowsResult.rows,
        meta: rowsResult.meta,
        exportAllowed: perms.canExportAnalytics,
        queryDurationMs: Date.now() - startMs,
      };
    },

    async exportReport(
      actor: ReportActorContext,
      reportKey: ActiveReportKey,
      format: ExportFormat,
      filters: ReportFilterInput,
    ) {
      const { perms, report } = await assertCanExportReport(actor, reportKey);
      const [rowsResult, summary] = await Promise.all([
        repo.queryReportRows(reportKey, filters, MAX_EXPORT_ROWS, perms),
        report.kpis.length > 0
          ? repo.getCategorySummaryData(report.category, perms, filters)
          : Promise.resolve(null),
      ]);

      const categoryKpis = summary
        ? computeCategoryKpisFromSummary(
            report.category,
            perms,
            summary.totals as Record<string, string>,
          )
        : [];
      const reportKpis = report.kpis.map((def) => {
        const matched = categoryKpis.find((k) => k.key === def.key);
        return matched ?? buildKpi(def, rowsResult.meta.total);
      });

      const generatedAtIso = new Date().toISOString();
      const exportRows = rowsResult.rows.slice(0, MAX_EXPORT_ROWS);
      const fileResult = await generateReportExportFile({
        report,
        format,
        organizationName: rowsResult.organizationName,
        kpis: reportKpis,
        rows: exportRows,
        generatedAtIso,
      });

      await auditLogService.record({
        actorUserId: actor.userId,
        action: 'REPORT_EXPORTED',
        module: 'reports',
        entityType: 'report_definition',
        entityId: null,
        updatedValues: {
          reportKey,
          format,
          exportedRowCount: exportRows.length,
          totalMatchedRows: rowsResult.meta.total,
          truncated: rowsResult.meta.total > MAX_EXPORT_ROWS,
        },
        metadata: {
          filters: {
            dateFrom: filters.dateFrom ?? null,
            dateTo: filters.dateTo ?? null,
            status: filters.status ?? null,
            search: filters.search ?? null,
          },
        },
        ipAddress: actor.ipAddress ?? null,
        userAgent: actor.userAgent ?? null,
      });

      return {
        ...fileResult,
        rowCount: exportRows.length,
        totalMatched: rowsResult.meta.total,
        truncated: rowsResult.meta.total > MAX_EXPORT_ROWS,
      };
    },

    async getFilterOptions(actor: ReportActorContext): Promise<ReportFilterOptionsResponse> {
      const perms = await resolveReportActorPermissions(actor);
      return repo.loadFilterOptions(perms);
    },
  };
}

export const reportsService = createReportsService();
export type ReportsService = ReturnType<typeof createReportsService>;
