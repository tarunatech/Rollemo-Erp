import type { AuthenticatedUser } from '../../types/api.types.js';
import {
  resolveReportActorPermissions,
  type ResolvedReportActorPermissions,
} from '../reports/reports.authz.js';
import { REPORT_CATEGORY_MAP } from '../reports/reports.catalog.js';
import { computePreviousDateRange } from '../reports/reports.repository.js';
import type { ReportFilterInput } from '../reports/reports.types.js';
import { dashboardRepository, type DashboardRepositoryContract } from './dashboard.repository.js';
import type {
  DashboardCockpitResponse,
  DashboardKpiMetricItem,
  DashboardOperationalAlert,
  DashboardPipelineStage,
  DashboardQueryInput,
  DashboardUnavailableModuleBlock,
} from './dashboard.types.js';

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

function formatMetric(unit: DashboardKpiMetricItem['unit'], val: number): string {
  switch (unit) {
    case 'currency_inr':
      return `₹${round2(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'percent':
      return `${round1(val)}%`;
    case 'minutes':
      return `${Math.round(val).toLocaleString('en-IN')} min`;
    case 'count':
    default:
      return Math.round(val).toLocaleString('en-IN');
  }
}

function computeDeltaPct(current: number, previous: number | null): number | null {
  if (previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return round1(((current - previous) / Math.abs(previous)) * 100);
}

function metric(
  def: Omit<DashboardKpiMetricItem, 'value' | 'displayValue' | 'comparisonValue' | 'comparisonDeltaPct'>,
  value: number,
  previousValue?: number | null,
): DashboardKpiMetricItem {
  const normalizedVal =
    def.unit === 'currency_inr' ? round2(value) : def.unit === 'percent' ? round1(value) : value;
  const cmp =
    previousValue === undefined || previousValue === null
      ? null
      : def.unit === 'currency_inr'
        ? round2(previousValue)
        : def.unit === 'percent'
          ? round1(previousValue)
          : previousValue;
  return {
    ...def,
    value: normalizedVal,
    displayValue: formatMetric(def.unit, normalizedVal),
    comparisonValue: cmp,
    comparisonDeltaPct: computeDeltaPct(normalizedVal, cmp),
  };
}

function maskPermsByExistingTables(
  perms: ResolvedReportActorPermissions,
  tables: Set<string> | null,
): ResolvedReportActorPermissions {
  if (!tables) return perms;
  const hasAll = (...names: string[]) => names.every((n) => tables.has(n));
  return {
    ...perms,
    canReadCustomers: perms.canReadCustomers && hasAll('customers'),
    canReadEnquiries: perms.canReadEnquiries && hasAll('enquiries', 'rfqs'),
    canReadRfqs: perms.canReadRfqs && hasAll('rfqs'),
    canReadQuotations: perms.canReadQuotations && hasAll('quotation_headers', 'sales_order_headers'),
    canReadSalesOrders: perms.canReadSalesOrders && hasAll('sales_order_headers'),
    canReadCosting: perms.canReadCosting && hasAll('costing_sheets', 'costing_engineering_invalidations'),
    canReadEngineering:
      perms.canReadEngineering &&
      hasAll('dfm_reviews', 'dfm_observations', 'engineering_drawing_revisions'),
    canReadRouting:
      perms.canReadRouting &&
      hasAll('routing_headers', 'routing_revisions', 'routing_operations'),
    canReadMachines: perms.canReadMachines && hasAll('machines'),
    canReadMaintenance:
      perms.canReadMaintenance && hasAll('machine_maintenance_orders', 'machine_maintenance_plans'),
    canReadVendors: perms.canReadVendors && hasAll('vendors'),
    canReadRawMaterials:
      perms.canReadRawMaterials && hasAll('raw_materials', 'raw_material_suppliers'),
    canReadEmployees: perms.canReadEmployees && hasAll('employee_profiles'),
    canReadShiftAssignments: perms.canReadShiftAssignments && hasAll('employee_shift_assignments'),
    canReadSkills: perms.canReadSkills && hasAll('employee_skills'),
    canReadQuality:
      perms.canReadQuality &&
      hasAll(
        'quality_inspections',
        'qc_phase_handovers',
        'quality_rework_orders',
        'quality_ncrs',
        'quality_measuring_equipment',
      ),
    canReadInventory:
      perms.canReadInventory && hasAll('inventory_lots', 'inventory_item_configs'),
  };
}

export function createDashboardService(repo: DashboardRepositoryContract = dashboardRepository) {
  return {
    async getCockpit(
      actorUser: AuthenticatedUser,
      filters: DashboardQueryInput = {},
    ): Promise<DashboardCockpitResponse> {
      const startMs = Date.now();
      const rawPerms = await resolveReportActorPermissions({
        userId: actorUser.id,
        authenticatedUser: actorUser,
      });

      const existingTables = repo.getExistingPublicTables
        ? await repo.getExistingPublicTables()
        : null;
      const perms = maskPermsByExistingTables(rawPerms, existingTables);

      const reportFilter: ReportFilterInput = {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        comparePreviousPeriod: Boolean(filters.comparePreviousPeriod && filters.dateFrom && filters.dateTo),
        page: 1,
        limit: 25,
      };

      const prevRange = reportFilter.comparePreviousPeriod
        ? computePreviousDateRange(filters.dateFrom, filters.dateTo)
        : null;

      const currentAgg = await repo.getExecutiveAggregates(perms, reportFilter);
      const [suppAgg, prevAgg] = await Promise.all([
        repo.getSupplementaryAggregates(
          perms,
          currentAgg.org.organizationId,
          currentAgg.org.timezone,
          currentAgg.org.todayIso,
          filters,
          existingTables ?? undefined,
        ),
        prevRange
          ? repo.getExecutiveAggregates(perms, {
              ...reportFilter,
              dateFrom: prevRange.dateFrom,
              dateTo: prevRange.dateTo,
            })
          : Promise.resolve(null),
      ]);

      const alerts: DashboardOperationalAlert[] = [];

      // 1. Commercial block (strictly permission-scoped per sub-entity)
      const hasAnyCommercial =
        perms.canReadCustomers ||
        perms.canReadEnquiries ||
        perms.canReadRfqs ||
        perms.canReadQuotations ||
        perms.canReadSalesOrders;

      let commercial: DashboardCockpitResponse['commercial'] = null;
      if (hasAnyCommercial) {
        const kpis: DashboardKpiMetricItem[] = [];
        const pipelineStages: DashboardPipelineStage[] = [];

        if (perms.canReadCustomers && suppAgg.customers) {
          kpis.push(
            metric(
              {
                key: 'active_customers',
                label: 'Active Customers',
                unit: 'count',
                sourceTables: ['customers'],
                formula: 'COUNT(customers.id) WHERE is_active = true',
                drillDownRoute: '/customers',
              },
              toNum(suppAgg.customers.total_active),
            ),
          );
        }

        if (perms.canReadEnquiries && currentAgg.enquiry) {
          const totalEnq = toNum(currentAgg.enquiry.total);
          const prevEnq = prevAgg?.enquiry ? toNum(prevAgg.enquiry.total) : null;
          const newEnq = toNum(suppAgg.enquiriesExtra?.new_count ?? 0);
          kpis.push(
            metric(
              {
                key: 'new_enquiries',
                label: 'New Enquiries',
                unit: 'count',
                sourceTables: ['enquiries'],
                formula: "COUNT(enquiries.id) WHERE status = 'NEW' in selected period",
                drillDownRoute: '/enquiries?status=NEW',
              },
              newEnq,
            ),
            metric(
              {
                key: 'total_enquiries',
                label: 'Total Enquiries',
                unit: 'count',
                sourceTables: ['enquiries'],
                formula: 'COUNT(enquiries.id) in selected period',
                drillDownRoute: '/enquiries',
              },
              totalEnq,
              prevEnq,
            ),
          );
          pipelineStages.push({
            stageKey: 'ENQUIRY',
            label: 'Enquiries',
            count: totalEnq,
            drillDownRoute: '/enquiries',
          });
        }

        if (perms.canReadRfqs && currentAgg.rfq) {
          const openRfqs = toNum(currentAgg.rfq.active);
          const prevOpenRfqs = prevAgg?.rfq ? toNum(prevAgg.rfq.active) : null;
          kpis.push(
            metric(
              {
                key: 'open_rfqs',
                label: 'Open RFQs',
                unit: 'count',
                sourceTables: ['rfqs'],
                formula: "COUNT(rfqs.id) WHERE status NOT IN ('CLOSED', 'CANCELLED')",
                drillDownRoute: '/rfqs',
              },
              openRfqs,
              prevOpenRfqs,
            ),
          );
          pipelineStages.push({
            stageKey: 'RFQ',
            label: 'RFQs Logged',
            count: toNum(currentAgg.rfq.total),
            drillDownRoute: '/rfqs',
          });
        }

        if (perms.canReadQuotations && currentAgg.quote) {
          const openQuotes = toNum(currentAgg.quote.open_pipeline_count);
          const openPipeInr = toNum(currentAgg.quote.open_pipeline_inr);
          const prevPipeInr = prevAgg?.quote ? toNum(prevAgg.quote.open_pipeline_inr) : null;
          const totQ = toNum(currentAgg.quote.total);
          const convQ = toNum(currentAgg.quote.converted_to_so_count);
          const convRate = totQ > 0 ? (convQ / totQ) * 100 : 0;
          const prevTotQ = prevAgg?.quote ? toNum(prevAgg.quote.total) : null;
          const prevRate =
            prevAgg?.quote && prevTotQ !== null
              ? prevTotQ > 0
                ? (toNum(prevAgg.quote.converted_to_so_count) / prevTotQ) * 100
                : 0
              : null;

          kpis.push(
            metric(
              {
                key: 'open_quotations',
                label: 'Open Quotations',
                unit: 'count',
                sourceTables: ['quotation_headers'],
                formula: "COUNT(quotation_headers.id) WHERE status IN ('ISSUED', 'SENT')",
                drillDownRoute: '/quotations',
              },
              openQuotes,
            ),
            metric(
              {
                key: 'open_quote_pipeline_inr',
                label: 'Open Quote Pipeline (INR)',
                unit: 'currency_inr',
                sourceTables: ['quotation_headers'],
                formula: "SUM(grand_total * exchange_rate_to_inr) WHERE status IN ('ISSUED', 'SENT')",
                drillDownRoute: '/quotations',
              },
              openPipeInr,
              prevPipeInr,
            ),
            metric(
              {
                key: 'quote_to_so_conversion_pct',
                label: 'Quotation Conversion',
                unit: 'percent',
                sourceTables: ['quotation_headers', 'sales_order_headers'],
                formula: '(Quotations converted to active Sales Orders / Total Quotations) * 100',
                drillDownRoute: '/quotations',
              },
              convRate,
              prevRate,
            ),
          );
          pipelineStages.push({
            stageKey: 'QUOTATION',
            label: 'Quotations Created',
            count: totQ,
            drillDownRoute: '/quotations',
          });
        }

        if (perms.canReadSalesOrders && currentAgg.salesOrder) {
          const confirmedCnt = toNum(currentAgg.salesOrder.confirmed_count);
          const prevConfirmedCnt = prevAgg?.salesOrder
            ? toNum(prevAgg.salesOrder.confirmed_count)
            : null;
          const confirmedVal = toNum(currentAgg.salesOrder.confirmed_value_inr);
          const prevConfirmedVal = prevAgg?.salesOrder
            ? toNum(prevAgg.salesOrder.confirmed_value_inr)
            : null;

          kpis.push(
            metric(
              {
                key: 'confirmed_sales_orders',
                label: 'Confirmed Sales Orders',
                unit: 'count',
                sourceTables: ['sales_order_headers'],
                formula:
                  "COUNT(sales_order_headers.id) WHERE status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')",
                drillDownRoute: '/sales-orders?status=CONFIRMED',
              },
              confirmedCnt,
              prevConfirmedCnt,
            ),
            metric(
              {
                key: 'confirmed_sales_value_inr',
                label: 'Confirmed Sales Value (INR)',
                unit: 'currency_inr',
                sourceTables: ['sales_order_headers'],
                formula:
                  "SUM(grand_total * exchange_rate_to_inr) WHERE status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')",
                drillDownRoute: '/sales-orders',
              },
              confirmedVal,
              prevConfirmedVal,
            ),
          );
          pipelineStages.push({
            stageKey: 'SALES_ORDER',
            label: 'Confirmed Orders',
            count: confirmedCnt,
            drillDownRoute: '/sales-orders',
          });

          const draftPendingSo = toNum(currentAgg.salesOrder.draft_pending_count);
          if (draftPendingSo > 0) {
            alerts.push({
              id: 'so-pending',
              severity: 'info',
              moduleKey: 'sales_orders',
              title: `${draftPendingSo} Sales Order(s) in Draft / Approval`,
              detail: 'Review and confirm customer PO orders.',
              count: draftPendingSo,
              actionRoute: '/sales-orders',
            });
          }
        }

        commercial = {
          authorized: true,
          kpis,
          pipelineStages,
          monthlySalesTrend: perms.canReadSalesOrders ? currentAgg.commercialMonthlyTrend : [],
          customerDistribution: perms.canReadSalesOrders ? suppAgg.customerDistribution : [],
          drillDownRoute: perms.canReadSalesOrders ? '/sales-orders' : '/enquiries',
        };
      }

      // 2. Engineering & Costing block (+ Manufacturing Routing Plans)
      let engineering: DashboardCockpitResponse['engineering'] = null;
      if (perms.canReadEngineering || perms.canReadCosting || perms.canReadRouting) {
        const kpis: DashboardKpiMetricItem[] = [];
        if (perms.canReadEngineering && currentAgg.engineering) {
          const totalDfm = toNum(currentAgg.engineering.total_dfm);
          const approvedDfm = toNum(currentAgg.engineering.approved_dfm);
          const prevRate =
            prevAgg?.engineering && toNum(prevAgg.engineering.total_dfm) > 0
              ? (toNum(prevAgg.engineering.approved_dfm) / toNum(prevAgg.engineering.total_dfm)) * 100
              : prevAgg?.engineering
                ? 0
                : null;
          const pendingDfm = toNum(suppAgg.engineeringExtra?.pending_review ?? 0);
          kpis.push(
            metric(
              {
                key: 'dfm_pending_review',
                label: 'DFM Pending Review',
                unit: 'count',
                sourceTables: ['dfm_reviews'],
                formula:
                  "COUNT(dfm_reviews.id) WHERE status IN ('DRAFT', 'IN_REVIEW', 'CLARIFICATION_REQUIRED', 'SUBMITTED_FOR_APPROVAL')",
                drillDownRoute: '/engineering',
              },
              pendingDfm,
            ),
            metric(
              {
                key: 'dfm_approval_rate_pct',
                label: 'DFM Approval Rate',
                unit: 'percent',
                sourceTables: ['dfm_reviews'],
                formula: "(COUNT dfm_reviews WHERE status = 'APPROVED' / COUNT dfm_reviews) * 100",
                drillDownRoute: '/engineering',
              },
              totalDfm > 0 ? (approvedDfm / totalDfm) * 100 : 0,
              prevRate,
            ),
            metric(
              {
                key: 'active_drawing_revisions',
                label: 'Active Drawing Revisions',
                unit: 'count',
                sourceTables: ['engineering_drawing_revisions'],
                formula: "COUNT(engineering_drawing_revisions.id) WHERE status = 'ACTIVE'",
                drillDownRoute: '/engineering',
              },
              toNum(suppAgg.engineeringExtra?.active_drawings ?? 0),
            ),
          );

          if (pendingDfm > 0) {
            alerts.push({
              id: 'dfm-pending',
              severity: 'warning',
              moduleKey: 'engineering',
              title: `${pendingDfm} DFM Review(s) Pending Completion`,
              detail: 'Complete feasibility checks and DFM approval handoffs.',
              count: pendingDfm,
              actionRoute: '/engineering',
            });
          }
        }

        if (perms.canReadCosting && currentAgg.costing) {
          const pendingCosting = toNum(currentAgg.costing.pending_count);
          const approvedCosting = toNum(currentAgg.costing.approved_count);
          const invalidations = toNum(currentAgg.costing.invalidation_count);
          kpis.push(
            metric(
              {
                key: 'costing_pending_approval',
                label: 'Costing Pending Approval',
                unit: 'count',
                sourceTables: ['costing_sheets'],
                formula: "COUNT(costing_sheets.id) WHERE status = 'SUBMITTED_FOR_APPROVAL'",
                drillDownRoute: '/costing',
              },
              pendingCosting,
            ),
            metric(
              {
                key: 'costing_approved_count',
                label: 'Approved Costing Sheets',
                unit: 'count',
                sourceTables: ['costing_sheets'],
                formula: "COUNT(costing_sheets.id) WHERE status = 'APPROVED'",
                drillDownRoute: '/costing',
              },
              approvedCosting,
              prevAgg?.costing ? toNum(prevAgg.costing.approved_count) : null,
            ),
          );
          if (invalidations > 0) {
            alerts.push({
              id: 'costing-invalidations',
              severity: 'warning',
              moduleKey: 'costing',
              title: `${invalidations} Engineering Costing Invalidation(s)`,
              detail: 'Verify invalidated costing sheets triggered by DFM/drawing changes.',
              count: invalidations,
              actionRoute: '/costing',
            });
          }
        }

        if (perms.canReadRouting && suppAgg.routingSummary) {
          const activeRoutings = toNum(suppAgg.routingSummary.active_routing_plans);
          const pendingRoutingRevs = toNum(suppAgg.routingSummary.revisions_pending_approval);
          const partsMissingRouting = toNum(suppAgg.routingSummary.parts_without_routing);
          const routingQcOps = toNum(suppAgg.routingSummary.qc_required_operations);
          const routingBlockedQc = toNum(suppAgg.routingSummary.routing_ops_blocked_qc);

          kpis.push(
            metric(
              {
                key: 'active_routing_plans',
                label: 'Active Routing Plans',
                unit: 'count',
                sourceTables: ['routing_headers'],
                formula: 'COUNT(routing_headers.id) WHERE is_active = true AND active_revision_id IS NOT NULL',
                drillDownRoute: '/routing',
              },
              activeRoutings,
            ),
            metric(
              {
                key: 'routing_revisions_pending_approval',
                label: 'Routing Revisions Pending Approval',
                unit: 'count',
                sourceTables: ['routing_revisions'],
                formula: "COUNT(routing_revisions.id) WHERE status = 'PENDING_APPROVAL'",
                drillDownRoute: '/routing',
              },
              pendingRoutingRevs,
            ),
            metric(
              {
                key: 'parts_without_active_routing',
                label: 'Parts Without Active Routing',
                unit: 'count',
                sourceTables: ['parts', 'routing_headers'],
                formula: 'COUNT manufactured/assembly parts with no active routing plan',
                drillDownRoute: '/routing',
              },
              partsMissingRouting,
            ),
            metric(
              {
                key: 'routing_ops_requiring_qc',
                label: 'Active Routing QC Operations',
                unit: 'count',
                sourceTables: ['routing_operations'],
                formula: 'COUNT(routing_operations.id) on ACTIVE revisions WHERE is_qc_required = true',
                drillDownRoute: '/routing',
              },
              routingQcOps,
            ),
          );

          if (pendingRoutingRevs > 0) {
            alerts.push({
              id: 'routing-pending-approval',
              severity: 'warning',
              moduleKey: 'routing',
              title: `${pendingRoutingRevs} Routing Revision(s) Pending Approval`,
              detail: 'Review and approve submitted manufacturing routing sequences.',
              count: pendingRoutingRevs,
              actionRoute: '/routing',
            });
          }
          if (routingBlockedQc > 0) {
            alerts.push({
              id: 'routing-blocked-qc',
              severity: 'warning',
              moduleKey: 'routing',
              title: `${routingBlockedQc} Routed Operation(s) Held at QC Gate`,
              detail: 'Quality Control approval is required before next routing operation opens.',
              count: routingBlockedQc,
              actionRoute: '/quality/handovers',
            });
          }
        }

        engineering = {
          authorized: true,
          kpis,
          workload: perms.canReadEngineering ? suppAgg.engineerWorkload : [],
          drillDownRoute: perms.canReadEngineering
            ? '/engineering'
            : perms.canReadCosting
              ? '/costing'
              : '/routing',
        };
      }

      // 3. Machine Master & Maintenance block
      let machinesAndMaintenance: DashboardCockpitResponse['machinesAndMaintenance'] = null;
      if (perms.canReadMachines || perms.canReadMaintenance) {
        const kpis: DashboardKpiMetricItem[] = [];
        if (perms.canReadMachines && currentAgg.machine) {
          const active = toNum(currentAgg.machine.active_count);
          const available = toNum(currentAgg.machine.available_count);
          const running = toNum(currentAgg.machine.running_count);
          const maintenanceCnt = toNum(currentAgg.machine.maintenance_count);
          const breakdown = toNum(currentAgg.machine.breakdown_count);
          const availPct = active > 0 ? ((active - breakdown) / active) * 100 : 0;
          kpis.push(
            metric(
              {
                key: 'active_fleet_machines',
                label: 'Active Machines',
                unit: 'count',
                sourceTables: ['machines'],
                formula: "COUNT(machines.id) WHERE is_active = true AND status <> 'RETIRED'",
                drillDownRoute: '/machines',
              },
              active,
            ),
            metric(
              {
                key: 'available_machines',
                label: 'Available Machines',
                unit: 'count',
                sourceTables: ['machines'],
                formula: "COUNT(machines.id) WHERE is_active = true AND status = 'IDLE'",
                drillDownRoute: '/machines',
              },
              available,
            ),
            metric(
              {
                key: 'running_machines',
                label: 'Running Machines',
                unit: 'count',
                sourceTables: ['machines'],
                formula: "COUNT(machines.id) WHERE is_active = true AND status = 'RUNNING'",
                drillDownRoute: '/machines',
              },
              running,
            ),
            metric(
              {
                key: 'maintenance_machines',
                label: 'In Maintenance / Breakdown',
                unit: 'count',
                sourceTables: ['machines'],
                formula: "COUNT(machines.id) WHERE is_active = true AND status IN ('MAINTENANCE', 'BREAKDOWN')",
                drillDownRoute: '/machines',
              },
              maintenanceCnt + breakdown,
            ),
            metric(
              {
                key: 'machines_not_in_breakdown_pct',
                label: 'Fleet Non-Breakdown Availability',
                unit: 'percent',
                sourceTables: ['machines'],
                formula: '((Active Machines - Breakdown Machines) / Active Machines) * 100',
                drillDownRoute: '/machines',
              },
              availPct,
            ),
          );
        }
        if (perms.canReadMaintenance && currentAgg.maintenance) {
          const openOrders = toNum(suppAgg.maintenanceExtra?.open_orders ?? 0);
          const activeHolds = toNum(currentAgg.maintenance.active_holds);
          const overduePm = toNum(currentAgg.maintenance.overdue_pm);
          const downtimeMins = toNum(currentAgg.maintenance.downtime_mins);
          kpis.push(
            metric(
              {
                key: 'open_maintenance_orders',
                label: 'Open Maintenance Orders',
                unit: 'count',
                sourceTables: ['machine_maintenance_orders'],
                formula: "COUNT(machine_maintenance_orders.id) WHERE status NOT IN ('RELEASED', 'CLOSED', 'CANCELLED')",
                drillDownRoute: '/machines/maintenance',
              },
              openOrders,
            ),
            metric(
              {
                key: 'overdue_pm_plans',
                label: 'Overdue PM Plans',
                unit: 'count',
                sourceTables: ['machine_maintenance_plans'],
                formula: 'COUNT(machine_maintenance_plans.id) WHERE is_active = true AND next_due_date < org_today',
                drillDownRoute: '/machines/maintenance',
              },
              overduePm,
            ),
            metric(
              {
                key: 'maint_downtime_minutes',
                label: 'Maintenance Downtime',
                unit: 'minutes',
                sourceTables: ['machine_maintenance_orders'],
                formula: 'SUM(machine_maintenance_orders.downtime_minutes)',
                drillDownRoute: '/machines/maintenance',
              },
              downtimeMins,
              prevAgg?.maintenance ? toNum(prevAgg.maintenance.downtime_mins) : null,
            ),
          );
          if (activeHolds > 0) {
            alerts.push({
              id: 'machine-holds',
              severity: 'critical',
              moduleKey: 'machines',
              title: `${activeHolds} Blocking Machine Maintenance Hold(s)`,
              detail: 'Machines locked from production pending verification and authorized release.',
              count: activeHolds,
              actionRoute: '/machines/maintenance',
            });
          }
          if (overduePm > 0) {
            alerts.push({
              id: 'overdue-pm',
              severity: 'warning',
              moduleKey: 'machines',
              title: `${overduePm} Overdue Preventive Maintenance Plan(s)`,
              detail: 'Generate or execute scheduled preventive maintenance.',
              count: overduePm,
              actionRoute: '/machines/maintenance',
            });
          }
        }

        machinesAndMaintenance = {
          authorized: true,
          kpis,
          statusDistribution: perms.canReadMachines ? suppAgg.machinesStatusSlice : [],
          maintenanceMonthlyTrend: perms.canReadMaintenance
            ? currentAgg.maintenanceMonthlyTrend
            : [],
          drillDownRoute: perms.canReadMaintenance ? '/machines/maintenance' : '/machines',
        };
      }

      // 4. People, Shifts & Skills block (org-wide or self-service)
      const hasOrgPeople =
        perms.canReadEmployees || perms.canReadShiftAssignments || perms.canReadSkills;
      const hasSelfPeople =
        (perms.permissionSet.has('people.shift_assignments.read_self') &&
          (!existingTables || existingTables.has('employee_shift_assignments'))) ||
        (perms.permissionSet.has('people.skills.read_self') &&
          (!existingTables || existingTables.has('employee_skills')));

      let people: DashboardCockpitResponse['people'] = null;
      if (hasOrgPeople && currentAgg.people) {
        const kpis: DashboardKpiMetricItem[] = [];
        if (perms.canReadEmployees) {
          kpis.push(
            metric(
              {
                key: 'active_employees',
                label: 'Active Employees',
                unit: 'count',
                sourceTables: ['employee_profiles'],
                formula: "COUNT(employee_profiles.id) WHERE is_active = true AND employment_status = 'ACTIVE'",
                drillDownRoute: '/people',
              },
              toNum(currentAgg.people.active_employees),
            ),
          );
        }
        if (perms.canReadShiftAssignments) {
          kpis.push(
            metric(
              {
                key: 'active_shift_assignments',
                label: 'Active Shift Assignments',
                unit: 'count',
                sourceTables: ['employee_shift_assignments'],
                formula: "COUNT(employee_shift_assignments.id) WHERE status = 'ACTIVE'",
                drillDownRoute: '/people/assignments',
              },
              toNum(currentAgg.people.active_assignments),
            ),
          );
        }
        if (perms.canReadSkills) {
          const pendingOrExpired = toNum(currentAgg.people.expired_or_pending);
          kpis.push(
            metric(
              {
                key: 'verified_active_skills',
                label: 'Verified Active Skills',
                unit: 'count',
                sourceTables: ['employee_skills'],
                formula: "COUNT(employee_skills.id) WHERE status = 'VERIFIED' AND not expired",
                drillDownRoute: '/people/skills',
              },
              toNum(currentAgg.people.verified_skills),
            ),
          );
          if (pendingOrExpired > 0) {
            alerts.push({
              id: 'skills-attention',
              severity: 'info',
              moduleKey: 'people',
              title: `${pendingOrExpired} Skill Record(s) Pending or Expired`,
              detail: 'Verify submitted operator competencies or renew expiring skills.',
              count: pendingOrExpired,
              actionRoute: '/people/skills',
            });
          }
        }
        people = {
          authorized: true,
          scope: 'ORGANIZATION',
          kpis,
          drillDownRoute: '/people',
        };
      } else if (hasSelfPeople && suppAgg.selfPeople) {
        const kpis: DashboardKpiMetricItem[] = [];
        if (perms.permissionSet.has('people.shift_assignments.read_self')) {
          kpis.push(
            metric(
              {
                key: 'my_active_shift_assignments',
                label: 'My Active Shift Assignments',
                unit: 'count',
                sourceTables: ['employee_shift_assignments'],
                formula: "COUNT(my employee_shift_assignments) WHERE status = 'ACTIVE'",
                drillDownRoute: '/people/assignments',
              },
              toNum(suppAgg.selfPeople.my_active_assignments),
            ),
          );
        }
        if (perms.permissionSet.has('people.skills.read_self')) {
          kpis.push(
            metric(
              {
                key: 'my_verified_skills',
                label: 'My Verified Skills',
                unit: 'count',
                sourceTables: ['employee_skills'],
                formula: "COUNT(my employee_skills) WHERE status = 'VERIFIED' AND not expired",
                drillDownRoute: '/people/skills',
              },
              toNum(suppAgg.selfPeople.my_verified_skills),
            ),
          );
        }
        people = {
          authorized: true,
          scope: 'SELF_SERVICE',
          kpis,
          drillDownRoute: '/people/assignments',
        };
      }

      // 5. Procurement & Supply Chain (verified Vendor + Item Master metrics + honest unavailable indicators)
      const hasProcurementAccess =
        perms.canReadVendors ||
        perms.canReadRawMaterials ||
        perms.canReadInventory ||
        perms.permissionSet.has('purchase.orders.read') ||
        perms.permissionSet.has('material_requests.records.read');

      let procurement: DashboardCockpitResponse['procurement'] = null;
      if (hasProcurementAccess && suppAgg.procurement) {
        const kpis: DashboardKpiMetricItem[] = [];
        if (perms.canReadVendors) {
          kpis.push(
            metric(
              {
                key: 'active_vendors',
                label: 'Active Vendors',
                unit: 'count',
                sourceTables: ['vendors'],
                formula: "COUNT(vendors.id) WHERE status = 'ACTIVE'",
                drillDownRoute: '/vendors',
              },
              toNum(suppAgg.procurement.active_vendors),
            ),
          );
        }
        if (perms.canReadRawMaterials) {
          const needsReview = toNum(suppAgg.procurement.needs_review_suppliers);
          kpis.push(
            metric(
              {
                key: 'active_raw_materials',
                label: 'Active Raw Materials',
                unit: 'count',
                sourceTables: ['raw_materials'],
                formula: 'COUNT(raw_materials.id) WHERE is_active = true',
                drillDownRoute: '/item-master/raw-materials',
              },
              toNum(suppAgg.procurement.active_raw_materials),
            ),
            metric(
              {
                key: 'supplier_links_needs_review',
                label: 'Supplier Links Needing Review',
                unit: 'count',
                sourceTables: ['raw_material_suppliers'],
                formula: "COUNT(raw_material_suppliers.id) WHERE is_active = true AND match_status = 'NEEDS_REVIEW'",
                drillDownRoute: '/item-master/raw-materials',
              },
              needsReview,
            ),
          );
          if (needsReview > 0) {
            alerts.push({
              id: 'supplier-review',
              severity: 'warning',
              moduleKey: 'procurement',
              title: `${needsReview} Imported Supplier Link(s) Await Canonical Mapping`,
              detail: 'Link raw material supplier imports to canonical Vendor Master records.',
              count: needsReview,
              actionRoute: '/item-master/raw-materials',
            });
          }
        }

        const unavailableIndicators: Array<{ key: string; label: string; reason: string }> = [];
        if (perms.isSuperAdmin || perms.permissionSet.has('purchase.orders.read')) {
          unavailableIndicators.push({
            key: 'open_purchase_orders',
            label: 'Open Purchase Orders',
            reason: 'Purchase Order & GRN transactional tables are not yet implemented in this ERP build.',
          });
        }
        if (perms.isSuperAdmin || perms.permissionSet.has('material_requests.records.read')) {
          unavailableIndicators.push({
            key: 'pending_material_requests',
            label: 'Pending Material Requests',
            reason: 'Material Request workflow tables are not yet implemented in this ERP build.',
          });
        }

        procurement = {
          authorized: true,
          kpis,
          unavailableIndicators,
          drillDownRoute: perms.canReadVendors ? '/vendors' : '/item-master/raw-materials',
        };
      }

      // 6. Live Module 18 Quality Management block (falls back cleanly if tables absent in older snapshot)
      let quality: DashboardCockpitResponse['quality'] = null;
      if (perms.canReadQuality && suppAgg.qualitySummary) {
        const qs = suppAgg.qualitySummary;
        const pendingInsp = toNum(qs.pending_inspections);
        const pendingHandovers = toNum(qs.pending_handovers);
        const openRework = toNum(qs.open_rework_orders);
        const openNcrs = toNum(qs.open_ncrs);
        const calAlerts = toNum(qs.calibration_alerts);
        const totalInspectedQty = toNum(qs.total_inspected_qty);
        const totalReworkQty = toNum(qs.total_rework_qty);
        const totalRejectedQty = toNum(qs.total_rejected_qty);
        const scrapRatePct = totalInspectedQty > 0 ? (totalRejectedQty / totalInspectedQty) * 100 : 0;

        const qKpis: DashboardKpiMetricItem[] = [
          metric(
            {
              key: 'quality_pending_inspections',
              label: 'Pending QC Inspections',
              unit: 'count',
              sourceTables: ['quality_inspections'],
              formula: "COUNT(quality_inspections.id) WHERE status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED')",
              drillDownRoute: '/quality/inspections',
            },
            pendingInsp,
          ),
          metric(
            {
              key: 'quality_pending_handovers',
              label: 'Pending Phase Handovers',
              unit: 'count',
              sourceTables: ['qc_phase_handovers'],
              formula: "COUNT(qc_phase_handovers.id) WHERE status IN ('PENDING_QC', 'IN_INSPECTION')",
              drillDownRoute: '/quality/handovers',
            },
            pendingHandovers,
          ),
          metric(
            {
              key: 'quality_open_rework_orders',
              label: 'Open Rework Orders',
              unit: 'count',
              sourceTables: ['quality_rework_orders'],
              formula: "COUNT(quality_rework_orders.id) WHERE status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION')",
              drillDownRoute: '/quality/rework',
            },
            openRework,
          ),
          metric(
            {
              key: 'quality_rejected_qty',
              label: 'Rejected / Scrap Qty',
              unit: 'count',
              sourceTables: ['quality_inspections'],
              formula: 'SUM(quality_inspections.rejected_qty)',
              drillDownRoute: '/quality/reports',
            },
            totalRejectedQty,
          ),
          metric(
            {
              key: 'quality_rework_qty',
              label: 'Rework Isolated Qty',
              unit: 'count',
              sourceTables: ['quality_inspections'],
              formula: 'SUM(quality_inspections.rework_qty)',
              drillDownRoute: '/quality/rework',
            },
            totalReworkQty,
          ),
          metric(
            {
              key: 'quality_scrap_rate_pct',
              label: 'Inspection Scrap Rate',
              unit: 'percent',
              sourceTables: ['quality_inspections'],
              formula: '(SUM(rejected_qty) / SUM(inspected_qty)) * 100',
              drillDownRoute: '/quality/reports',
            },
            scrapRatePct,
          ),
        ];

        if (pendingHandovers > 0) {
          alerts.push({
            id: 'quality-pending-handovers',
            severity: 'warning',
            moduleKey: 'quality',
            title: `${pendingHandovers} Production Phase Handover(s) Awaiting QC`,
            detail: 'Next production phases remain locked until Quality Control disposition release.',
            count: pendingHandovers,
            actionRoute: '/quality/handovers',
          });
        }
        if (calAlerts > 0) {
          alerts.push({
            id: 'quality-calibration-alerts',
            severity: 'critical',
            moduleKey: 'quality',
            title: `${calAlerts} Measuring Equipment Calibration Alert(s)`,
            detail: 'Due, overdue, or out-of-tolerance gauges blocked from active inspections.',
            count: calAlerts,
            actionRoute: '/quality/calibration',
          });
        }
        if (openNcrs > 0) {
          alerts.push({
            id: 'quality-open-ncrs',
            severity: 'warning',
            moduleKey: 'quality',
            title: `${openNcrs} Open Non-Conformance Report(s)`,
            detail: 'Containment, 5-Why root cause, and CAPA verification required before closure.',
            count: openNcrs,
            actionRoute: '/quality/ncrs',
          });
        }

        quality = {
          authorized: true,
          kpis: qKpis,
          statusDistribution: suppAgg.qualityStatusSlice,
          drillDownRoute: '/quality',
        };
      }

      // 6b. Production & Work Orders (Module 11)
      let production: DashboardCockpitResponse['production'] = null;
      if (perms.canReadProduction && suppAgg.productionSummary) {
        const activeWos = toNum(suppAgg.productionSummary.active_work_orders);
        const awaitingQcOps = toNum(suppAgg.productionSummary.awaiting_qc_operations);
        const completedGood = toNum(suppAgg.productionSummary.completed_good_qty);
        const prodScrap = toNum(suppAgg.productionSummary.scrap_qty);

        if (awaitingQcOps > 0) {
          alerts.push({
            id: 'production-ops-awaiting-qc',
            severity: 'warning',
            moduleKey: 'production',
            title: `${awaitingQcOps} Work Order Operation(s) Awaiting QC Gate`,
            detail: 'Downstream operations remain locked until Quality Control completes inspection disposition.',
            count: awaitingQcOps,
            actionRoute: '/production',
          });
        }

        production = {
          authorized: true,
          kpis: [
            metric(
              {
                key: 'active_work_orders',
                label: 'Active Work Orders',
                unit: 'count',
                sourceTables: ['production_work_orders'],
                formula: "COUNT(production_work_orders.id) WHERE status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD')",
                drillDownRoute: '/production',
              },
              activeWos,
            ),
            metric(
              {
                key: 'completed_good_qty',
                label: 'QC-Accepted Output Qty',
                unit: 'count',
                sourceTables: ['production_work_orders'],
                formula: 'SUM(production_work_orders.completed_good_qty)',
                drillDownRoute: '/production',
              },
              completedGood,
            ),
            metric(
              {
                key: 'awaiting_qc_operations',
                label: 'Ops Awaiting QC Gate',
                unit: 'count',
                sourceTables: ['work_order_operations'],
                formula: "COUNT(work_order_operations.id) WHERE status = 'AWAITING_QC'",
                drillDownRoute: '/production',
              },
              awaitingQcOps,
            ),
            metric(
              {
                key: 'production_scrap_qty',
                label: 'Production Scrap Qty',
                unit: 'count',
                sourceTables: ['production_work_orders'],
                formula: 'SUM(production_work_orders.scrap_qty)',
                drillDownRoute: '/reports/category/production',
              },
              prodScrap,
            ),
          ],
          statusDistribution: suppAgg.productionStatusSlice,
          drillDownRoute: '/production',
        };
      }

      // 6c. Inventory & FIFO (Module 13)
      let inventory: DashboardCockpitResponse['inventory'] = null;
      if (perms.canReadInventory && suppAgg.inventorySummary) {
        const inv = suppAgg.inventorySummary;
        const lowStockCount = toNum(inv.low_stock_items);
        const expiredQty = toNum(inv.expired_on_hand_qty);

        if (lowStockCount > 0) {
          alerts.push({
            id: 'inventory-low-stock',
            severity: 'warning',
            moduleKey: 'inventory',
            title: `${lowStockCount} Inventory Item(s) At or Below Reorder Point`,
            detail: 'Review stock on hand and trigger replenishment receipts.',
            count: lowStockCount,
            actionRoute: '/inventory/items',
          });
        }
        if (expiredQty > 0) {
          alerts.push({
            id: 'inventory-expired-stock',
            severity: 'critical',
            moduleKey: 'inventory',
            title: `${expiredQty} Units of Expired On-Hand Stock Quarantined`,
            detail: 'Expired stock is blocked from FIFO allocation until reviewed/disposed.',
            count: expiredQty,
            actionRoute: '/inventory/lots',
          });
        }

        const invKpis: DashboardKpiMetricItem[] = [
          metric(
            {
              key: 'inventory_configured_items',
              label: 'Configured Items',
              unit: 'count',
              sourceTables: ['inventory_item_configs'],
              formula: 'COUNT(inventory_item_configs.id) WHERE is_active = true',
              drillDownRoute: '/inventory/items',
            },
            toNum(inv.configured_items),
          ),
          metric(
            {
              key: 'inventory_available_qty',
              label: 'Available Stock Qty',
              unit: 'count',
              sourceTables: ['inventory_lots'],
              formula: 'SUM(inventory_lots.available_qty)',
              drillDownRoute: '/inventory/lots',
            },
            toNum(inv.available_qty),
          ),
          metric(
            {
              key: 'inventory_quarantined_qty',
              label: 'Quarantined Stock Qty',
              unit: 'count',
              sourceTables: ['inventory_lots'],
              formula: 'SUM(inventory_lots.quarantined_qty)',
              drillDownRoute: '/inventory/lots',
            },
            toNum(inv.quarantined_qty),
          ),
        ];

        if (perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read')) {
          invKpis.push(
            metric(
              {
                key: 'inventory_valuation_inr',
                label: 'On-Hand FIFO Valuation',
                unit: 'currency_inr',
                sourceTables: ['inventory_lots'],
                formula: 'SUM((available_qty + reserved_qty + quarantined_qty) * unit_cost_inr)',
                drillDownRoute: '/inventory',
              },
              toNum(inv.total_valuation_inr),
            ),
          );
        }

        inventory = {
          authorized: true,
          kpis: invKpis,
          drillDownRoute: '/inventory',
        };
      }

      // 7. Unimplemented Modules (only exposed to roles authorized for that domain, zero fake numbers)
      const unavailableModules: DashboardUnavailableModuleBlock[] = [];
      if (perms.canReadProduction && !production) {
        const catMeta = REPORT_CATEGORY_MAP.get('production');
        unavailableModules.push({
          moduleKey: 'production',
          title: 'Production & Work Orders',
          availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
          missingReason:
            catMeta?.missingSourceReason ??
            'Work Orders & Shop Floor Production Execution (Module 11) is not yet implemented.',
          expectedMetrics: [
            'Active Work Orders',
            'Production Output Quantity',
            'Good Qty vs Scrap Qty',
          ],
        });
      }
      if (rawPerms.canReadQuality && !perms.canReadQuality) {
        const catMeta = REPORT_CATEGORY_MAP.get('quality');
        unavailableModules.push({
          moduleKey: 'quality',
          title: 'Quality Control & Inspections',
          availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
          missingReason:
            catMeta?.missingSourceReason ??
            'Quality Inspection, Rejection & Rework module (Module 18) tables are not present in this snapshot.',
          expectedMetrics: [
            'Pending Inspections',
            'Rejections & Scrap Rate',
            'Rework Orders & Quality Gates',
          ],
        });
      }
      if (rawPerms.canReadInventory && !inventory) {
        const catMeta = REPORT_CATEGORY_MAP.get('inventory');
        unavailableModules.push({
          moduleKey: 'inventory',
          title: 'Inventory & Stock Control',
          availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
          missingReason:
            catMeta?.missingSourceReason ??
            'Inventory stock balances, GRN & Warehouse ledger module tables are not present in this snapshot.',
          expectedMetrics: [
            'Stock Valuation & On-Hand Lots',
            'Low-Stock Alerts',
            'Pending Material Issues',
          ],
        });
      }
      if (perms.canReadFinance) {
        const catMeta = REPORT_CATEGORY_MAP.get('finance');
        unavailableModules.push({
          moduleKey: 'finance',
          title: 'Finance, Invoicing & Receivables',
          availabilityStatus: 'SOURCE_MODULE_NOT_IMPLEMENTED',
          missingReason:
            catMeta?.missingSourceReason ??
            'Invoicing, Receivables & Collections tables are not yet implemented; Confirmed Sales Order value is shown separately under Commercial.',
          expectedMetrics: [
            'Invoiced Value (INR)',
            'Receivables & Aging',
            'Outstanding & Collections',
          ],
        });
      }

      const diagnosticsAuthorized =
        perms.isSuperAdmin ||
        perms.permissionSet.has('admin.settings.view') ||
        perms.permissionSet.has('settings.system.read') ||
        perms.permissionSet.has('admin.audit_logs.view') ||
        perms.permissionSet.has('settings.audit.read');

      return {
        generatedAt: new Date().toISOString(),
        organizationName: currentAgg.org.organizationName,
        currency: 'INR',
        timezone: currentAgg.org.timezone,
        isSuperAdmin: perms.isSuperAdmin,
        diagnosticsAuthorized,
        appliedFilters: {
          dateFrom: filters.dateFrom ?? null,
          dateTo: filters.dateTo ?? null,
          comparePreviousPeriod: Boolean(filters.comparePreviousPeriod && prevRange),
        },
        commercial,
        engineering,
        machinesAndMaintenance,
        people,
        procurement,
        quality,
        production,
        inventory,
        unavailableModules,
        alerts,
        queryDurationMs: Date.now() - startMs,
      };
    },
  };
}

export const dashboardService = createDashboardService();
