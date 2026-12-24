import type { DbExecutor } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { userRepository } from '../auth/index.js';
import { REPORT_CATEGORY_MAP, REPORT_DEFINITION_MAP } from './reports.catalog.js';
import type {
  ActiveReportKey,
  ReportActorContext,
  ReportCategoryCatalogItem,
  ReportCategoryKey,
  ReportDefinitionMeta,
} from './reports.types.js';

export interface ResolvedReportActorPermissions {
  userId: string;
  isSuperAdmin: boolean;
  permissionSet: Set<string>;
  canReadAnalytics: boolean;
  canExportAnalytics: boolean;
  canReadEmployees: boolean;
  canReadCustomers: boolean;
  canReadEnquiries: boolean;
  canReadRfqs: boolean;
  canReadQuotations: boolean;
  canReadSalesOrders: boolean;
  canReadCosting: boolean;
  canReadEngineering: boolean;
  canReadRouting: boolean;
  canReadBom: boolean;
  canReadMachines: boolean;
  canReadMaintenance: boolean;
  canReadVendors: boolean;
  canReadRawMaterials: boolean;
  canReadParts: boolean;
  canReadShifts: boolean;
  canReadShiftCalendars: boolean;
  canReadShiftAssignments: boolean;
  canReadSkills: boolean;
  canReadProduction: boolean;
  canReadQuality: boolean;
  canReadInventory: boolean;
  canReadFinance: boolean;
}

function hasAny(perms: Set<string>, keys: readonly string[]): boolean {
  if (perms.has('*')) return true;
  return keys.some((k) => perms.has(k));
}

export async function resolveReportActorPermissions(
  actor: ReportActorContext | undefined,
  tx?: DbExecutor,
): Promise<ResolvedReportActorPermissions> {
  if (!actor?.userId) {
    throw ApiError.unauthorized('Authentication is required for reports access');
  }

  let permList: string[];
  let roleCodes: string[];
  if (actor.authenticatedUser) {
    permList = actor.authenticatedUser.permissions;
    roleCodes = actor.authenticatedUser.roles.map((r) => r.code);
  } else {
    const authCtx = await userRepository.findAuthoritativeContextById(actor.userId, tx);
    if (!authCtx || authCtx.status !== 'ACTIVE') {
      throw ApiError.forbidden('User account is inactive or unauthorized');
    }
    permList = authCtx.permissions;
    roleCodes = authCtx.roles.map((r) => r.code);
  }

  const isSuperAdmin = permList.includes('*') || roleCodes.includes('SUPER_ADMIN');
  const permissionSet = new Set(isSuperAdmin ? [...permList, '*'] : permList);

  return {
    userId: actor.userId,
    isSuperAdmin,
    permissionSet,
    canReadAnalytics: isSuperAdmin || permissionSet.has('reports.analytics.read'),
    canExportAnalytics: isSuperAdmin || permissionSet.has('reports.analytics.export'),
    canReadEmployees: hasAny(permissionSet, ['employees.profiles.read', 'admin.employees.view']),
    canReadCustomers: hasAny(permissionSet, ['crm.customers.read']),
    canReadEnquiries: hasAny(permissionSet, ['enquiries.records.read']),
    canReadRfqs: hasAny(permissionSet, ['rfqs.records.read']),
    canReadQuotations: hasAny(permissionSet, ['quotations.records.read']),
    canReadSalesOrders: hasAny(permissionSet, ['sales_orders.records.read', 'sales.orders.read']),
    canReadCosting: hasAny(permissionSet, ['costing.sheets.read']),
    canReadEngineering: hasAny(permissionSet, ['engineering.dfm.read']),
    canReadRouting: hasAny(permissionSet, ['routing.plans.read']),
    canReadBom: hasAny(permissionSet, ['bom.header.view']),
    canReadMachines: hasAny(permissionSet, ['machines.master.read']),
    canReadMaintenance: hasAny(permissionSet, ['machines.maintenance.read']),
    canReadVendors: hasAny(permissionSet, ['vendors.vendor.view', 'purchase.vendors.read']),
    canReadRawMaterials: hasAny(permissionSet, ['item_master.raw_materials.view']),
    canReadParts: hasAny(permissionSet, ['item_master.parts.view']),
    canReadShifts: hasAny(permissionSet, ['people.shifts.read']),
    canReadShiftCalendars: hasAny(permissionSet, ['people.shift_calendars.read']),
    canReadShiftAssignments: hasAny(permissionSet, ['people.shift_assignments.read']),
    canReadSkills: hasAny(permissionSet, ['people.skills.read', 'people.skills.verify']),
    canReadProduction: hasAny(permissionSet, ['production.orders.read']),
    canReadQuality: hasAny(permissionSet, [
      'quality.inspections.read',
      'quality.reports.read',
      'quality.ncr.read',
      'quality.dashboard.read',
    ]),
    canReadInventory: hasAny(permissionSet, [
      'inventory.stock.read',
      'inventory.items.read',
      'inventory.lots.read',
      'inventory.ledger.read',
    ]),
    canReadFinance: hasAny(permissionSet, ['finance.invoices.read', 'finance.gst.read']),
  };
}

export function canAccessCategory(
  perms: ResolvedReportActorPermissions,
  category: ReportCategoryCatalogItem,
): boolean {
  if (perms.isSuperAdmin) return true;
  if (!perms.canReadAnalytics && !perms.permissionSet.has(category.requiredCategoryPermission)) {
    return false;
  }
  if (!perms.permissionSet.has(category.requiredCategoryPermission)) {
    return false;
  }
  // Defense-in-depth: also require at least one underlying source domain read permission
  return hasAny(perms.permissionSet, category.requiredDomainPermissions);
}

export function canAccessSpecificReport(
  perms: ResolvedReportActorPermissions,
  report: ReportDefinitionMeta,
): boolean {
  if (perms.isSuperAdmin) return true;
  const cat = REPORT_CATEGORY_MAP.get(report.category);
  if (!cat || !canAccessCategory(perms, cat)) return false;

  switch (report.reportKey) {
    case 'sales_enquiry_register':
      return perms.canReadEnquiries;
    case 'sales_rfq_register':
      return perms.canReadRfqs;
    case 'sales_quotation_register':
      return perms.canReadQuotations;
    case 'sales_order_register':
    case 'sales_customer_summary':
    case 'sales_item_summary':
      return perms.canReadSalesOrders;
    case 'costing_sheet_register':
    case 'costing_invalidations':
      return perms.canReadCosting;
    case 'costing_breakdown_comparison':
      return perms.canReadCosting && perms.canReadQuotations;
    case 'engineering_dfm_register':
    case 'engineering_drawing_revisions':
    case 'engineering_to_costing_conversion':
      return perms.canReadEngineering;
    case 'engineering_routing_register':
      return perms.canReadRouting;
    case 'production_work_order_register':
    case 'production_shop_floor_entries':
      return perms.canReadProduction;
    case 'machine_master_register':
    case 'machine_availability':
      return perms.canReadMachines;
    case 'machine_utilization':
    case 'machine_production_output':
    case 'machine_expected_vs_actual':
      return perms.canReadMachines || perms.permissionSet.has('machines.outcomes.read');
    case 'machine_downtime_analysis':
      return perms.canReadMachines || perms.permissionSet.has('machines.downtime.read');
    case 'machine_maintenance_orders':
    case 'machine_pm_compliance':
    case 'machine_breakdown_history':
      return perms.canReadMaintenance || perms.canReadMachines;
    case 'quality_inspection_register':
      return (
        perms.permissionSet.has('quality.inspections.read') ||
        perms.permissionSet.has('quality.reports.read')
      );
    case 'quality_rejection_register':
    case 'quality_ncr_register':
      return (
        perms.permissionSet.has('quality.ncr.read') ||
        perms.permissionSet.has('quality.inspections.read') ||
        perms.permissionSet.has('quality.reports.read')
      );
    case 'quality_rework_register':
      return (
        perms.permissionSet.has('quality.rework.manage') ||
        perms.permissionSet.has('quality.inspections.read') ||
        perms.permissionSet.has('quality.reports.read')
      );
    case 'procurement_vendor_register':
      return perms.canReadVendors;
    case 'procurement_raw_material_suppliers':
      return perms.canReadRawMaterials;
    case 'procurement_parts_bom_coverage':
      return perms.canReadParts;
    case 'inventory_fifo_valuation':
      return (
        (perms.canReadInventory ||
          perms.permissionSet.has('inventory.items.read') ||
          perms.permissionSet.has('inventory.lots.read')) &&
        (perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read'))
      );
    case 'inventory_stock_on_hand':
    case 'inventory_stock_by_item':
    case 'inventory_stock_by_lot':
    case 'inventory_bucket_breakdown':
    case 'inventory_movement_register':
    case 'inventory_receipt_register':
    case 'inventory_issue_register':
    case 'inventory_reservation_register':
    case 'inventory_production_consumption':
    case 'inventory_production_returns':
    case 'inventory_supplier_returns':
    case 'inventory_adjustments_register':
    case 'inventory_expiry_near_expiry':
    case 'inventory_qc_quarantine_rejection':
    case 'inventory_reversal_history':
      return (
        perms.canReadInventory ||
        perms.permissionSet.has('inventory.items.read') ||
        perms.permissionSet.has('inventory.lots.read') ||
        perms.permissionSet.has('inventory.ledger.read')
      );
    case 'people_shift_coverage':
      return perms.canReadShiftAssignments || perms.canReadShifts;
    case 'people_skill_matrix':
      return perms.canReadSkills;
    case 'people_employee_directory':
      // Strict HR PII boundary: requires explicit employee profile read permission
      return perms.canReadEmployees;
    default:
      return false;
  }
}

export async function assertCanAccessCategory(
  actor: ReportActorContext | undefined,
  categoryKey: ReportCategoryKey,
  tx?: DbExecutor,
): Promise<{ perms: ResolvedReportActorPermissions; category: ReportCategoryCatalogItem }> {
  const category = REPORT_CATEGORY_MAP.get(categoryKey);
  if (!category) {
    throw ApiError.notFound(`Unknown report category "${categoryKey}"`);
  }
  const perms = await resolveReportActorPermissions(actor, tx);
  if (!canAccessCategory(perms, category)) {
    throw ApiError.forbidden(
      `Accessing ${category.title} requires ${category.requiredCategoryPermission} and underlying module read permissions`,
    );
  }
  return { perms, category };
}

export async function assertCanAccessReport(
  actor: ReportActorContext | undefined,
  reportKey: ActiveReportKey,
  tx?: DbExecutor,
): Promise<{ perms: ResolvedReportActorPermissions; report: ReportDefinitionMeta }> {
  const report = REPORT_DEFINITION_MAP.get(reportKey);
  if (!report) {
    throw ApiError.notFound(`Unknown report "${reportKey}"`);
  }
  const perms = await resolveReportActorPermissions(actor, tx);
  if (!canAccessSpecificReport(perms, report)) {
    throw ApiError.forbidden(
      `Accessing report "${report.title}" requires permissions: ${report.requiredPermissions.join(', ')}`,
    );
  }
  return { perms, report };
}

export async function assertCanExportReport(
  actor: ReportActorContext | undefined,
  reportKey: ActiveReportKey,
  tx?: DbExecutor,
): Promise<{ perms: ResolvedReportActorPermissions; report: ReportDefinitionMeta }> {
  const { perms, report } = await assertCanAccessReport(actor, reportKey, tx);
  if (!perms.canExportAnalytics) {
    throw ApiError.forbidden('Exporting reports requires reports.analytics.export permission');
  }
  return { perms, report };
}
