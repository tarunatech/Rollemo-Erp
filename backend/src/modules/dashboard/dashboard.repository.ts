import { sql, type SQL } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import type { ResolvedReportActorPermissions } from '../reports/reports.authz.js';
import { reportsRepository, type ReportsRepositoryContract } from '../reports/reports.repository.js';
import type { ReportDistributionSlice } from '../reports/reports.types.js';
import type { DashboardEngineerWorkloadItem, DashboardQueryInput } from './dashboard.types.js';

function tsDateFilter(colSql: SQL, orgTz: string, dateFrom?: string, dateTo?: string): SQL {
  const parts: SQL[] = [sql`1 = 1`];
  if (dateFrom) {
    parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date >= ${dateFrom}::date`);
  }
  if (dateTo) {
    parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date <= ${dateTo}::date`);
  }
  return sql.join(parts, sql` AND `);
}

function dateColFilter(colSql: SQL, dateFrom?: string, dateTo?: string): SQL {
  const parts: SQL[] = [sql`1 = 1`];
  if (dateFrom) parts.push(sql`${colSql} >= ${dateFrom}::date`);
  if (dateTo) parts.push(sql`${colSql} <= ${dateTo}::date`);
  return sql.join(parts, sql` AND `);
}

function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export interface DashboardSupplementaryAggregates {
  customers: { total_active: string; new_in_period: string } | null;
  enquiriesExtra: { new_count: string } | null;
  engineeringExtra: {
    pending_review: string;
    active_drawings: string;
    converted_to_costing: string;
  } | null;
  engineerWorkload: DashboardEngineerWorkloadItem[];
  customerDistribution: ReportDistributionSlice[];
  machinesStatusSlice: ReportDistributionSlice[];
  maintenanceExtra: { open_orders: string } | null;
  procurement: {
    active_vendors: string;
    needs_review_suppliers: string;
    active_raw_materials: string;
  } | null;
  selfPeople: {
    my_active_assignments: string;
    my_verified_skills: string;
  } | null;
  qualitySummary: {
    pending_inspections: string;
    pending_handovers: string;
    open_rework_orders: string;
    open_ncrs: string;
    calibration_alerts: string;
    total_inspected_qty: string;
    total_accepted_qty: string;
    total_rework_qty: string;
    total_rejected_qty: string;
  } | null;
  qualityStatusSlice: ReportDistributionSlice[];
  routingSummary: {
    active_routing_plans: string;
    revisions_pending_approval: string;
    parts_without_routing: string;
    qc_required_operations: string;
    routing_ops_blocked_qc: string;
  } | null;
  productionSummary: {
    total_work_orders: string;
    active_work_orders: string;
    awaiting_qc_operations: string;
    completed_good_qty: string;
    scrap_qty: string;
  } | null;
  productionStatusSlice: ReportDistributionSlice[];
  inventorySummary: {
    configured_items: string;
    available_qty: string;
    reserved_qty: string;
    quarantined_qty: string;
    expired_on_hand_qty: string;
    low_stock_items: string;
    total_valuation_inr: string;
  } | null;
}

export interface DashboardRepositoryContract {
  getExistingPublicTables?(): Promise<Set<string>>;
  getExecutiveAggregates: ReportsRepositoryContract['getExecutiveAggregates'];
  getSupplementaryAggregates(
    perms: ResolvedReportActorPermissions,
    organizationId: string | null,
    timezone: string,
    todayIso: string,
    filters: DashboardQueryInput,
    existingTables?: Set<string>,
  ): Promise<DashboardSupplementaryAggregates>;
}

export function createDashboardRepository(
  getExecutor: () => DbExecutor = () => getDb(),
  reportsRepo: Pick<ReportsRepositoryContract, 'getExecutiveAggregates'> = reportsRepository,
): DashboardRepositoryContract {
  const db = () => getExecutor();

  return {
    async getExistingPublicTables(): Promise<Set<string>> {
      const res = await db().execute<{ tablename: string }>(sql`
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
      `);
      return new Set(res.rows.map((r) => r.tablename));
    },

    getExecutiveAggregates: reportsRepo.getExecutiveAggregates,

    async getSupplementaryAggregates(
      perms: ResolvedReportActorPermissions,
      organizationId: string | null,
      timezone: string,
      todayIso: string,
      filters: DashboardQueryInput,
      existingTables?: Set<string>,
    ): Promise<DashboardSupplementaryAggregates> {
      const orgFilterSo = organizationId ? sql`so.organization_id = ${organizationId}` : sql`1 = 1`;
      const hasTbl = (t: string) => !existingTables || existingTables.has(t);
      const canReadSelfAssignments =
        perms.permissionSet.has('people.shift_assignments.read_self') &&
        hasTbl('employee_shift_assignments') &&
        hasTbl('employee_profiles');
      const canReadSelfSkills =
        perms.permissionSet.has('people.skills.read_self') &&
        hasTbl('employee_skills') &&
        hasTbl('employee_profiles');
      const canReadPurchaseScope =
        perms.canReadVendors ||
        perms.canReadRawMaterials ||
        perms.canReadInventory ||
        perms.permissionSet.has('purchase.orders.read') ||
        perms.permissionSet.has('material_requests.records.read');

      const [
        custRes,
        enqExtraRes,
        engExtraRes,
        workloadRes,
        custDistRes,
        machDistRes,
        maintRes,
        procRes,
        selfPeopleRes,
        qualitySummaryRes,
        qualityDistRes,
        routingSummaryRes,
        prodSummaryRes,
        prodDistRes,
        invSummaryRes,
      ] = await Promise.all([
        perms.canReadCustomers
          ? db().execute<{ total_active: string; new_in_period: string }>(sql`
              SELECT
                COUNT(*) FILTER (WHERE c.is_active = true)::text AS total_active,
                COUNT(*) FILTER (
                  WHERE c.is_active = true
                    AND ${tsDateFilter(sql`c.created_at`, timezone, filters.dateFrom, filters.dateTo)}
                )::text AS new_in_period
              FROM public.customers c
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadEnquiries
          ? db().execute<{ new_count: string }>(sql`
              SELECT
                COUNT(*) FILTER (WHERE e.status = 'NEW')::text AS new_count
              FROM public.enquiries e
              WHERE ${tsDateFilter(sql`e.received_at`, timezone, filters.dateFrom, filters.dateTo)}
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadEngineering
          ? db().execute<{
              pending_review: string;
              active_drawings: string;
              converted_to_costing: string;
            }>(sql`
              SELECT
                COUNT(*) FILTER (
                  WHERE d.status IN ('DRAFT', 'IN_REVIEW', 'CLARIFICATION_REQUIRED', 'SUBMITTED_FOR_APPROVAL')
                )::text AS pending_review,
                (
                  SELECT COUNT(*)::text
                  FROM public.engineering_drawing_revisions edr
                  WHERE edr.status = 'ACTIVE'
                ) AS active_drawings,
                COUNT(*) FILTER (
                  WHERE d.status = 'APPROVED'
                    AND EXISTS (
                      SELECT 1 FROM public.costing_sheets cs WHERE cs.dfm_review_id = d.id
                    )
                )::text AS converted_to_costing
              FROM public.dfm_reviews d
              WHERE ${tsDateFilter(sql`d.created_at`, timezone, filters.dateFrom, filters.dateTo)}
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadEngineering
          ? db().execute<{
              engineer_user_id: string | null;
              engineer_email: string | null;
              active_queue_count: string;
              approved_count: string;
            }>(sql`
              SELECT
                d.assigned_engineer_id::text AS engineer_user_id,
                COALESCE(u.email, 'Unassigned') AS engineer_email,
                COUNT(*) FILTER (
                  WHERE d.status IN ('DRAFT', 'IN_REVIEW', 'CLARIFICATION_REQUIRED', 'SUBMITTED_FOR_APPROVAL')
                )::text AS active_queue_count,
                COUNT(*) FILTER (WHERE d.status = 'APPROVED')::text AS approved_count
              FROM public.dfm_reviews d
              LEFT JOIN public.users u ON u.id = d.assigned_engineer_id
              WHERE ${tsDateFilter(sql`d.created_at`, timezone, filters.dateFrom, filters.dateTo)}
              GROUP BY d.assigned_engineer_id, u.email
              ORDER BY COUNT(*) DESC
              LIMIT 8
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadSalesOrders
          ? db().execute<{
              customer_id: string;
              customer_name: string;
              order_count: string;
              amount_inr: string;
            }>(sql`
              SELECT
                so.customer_id::text AS customer_id,
                MAX(so.customer_name_snapshot) AS customer_name,
                COUNT(*)::text AS order_count,
                COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0)::text AS amount_inr
              FROM public.sales_order_headers so
              WHERE ${orgFilterSo}
                AND so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')
                AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)}
              GROUP BY so.customer_id
              ORDER BY SUM(so.grand_total * so.exchange_rate_to_inr) DESC
              LIMIT 8
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadMachines
          ? db().execute<{ status: string; cnt: string }>(sql`
              SELECT m.status::text AS status, COUNT(*)::text AS cnt
              FROM public.machines m
              WHERE m.is_active = true AND m.status <> 'RETIRED'
              GROUP BY m.status
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadMaintenance
          ? db().execute<{ open_orders: string }>(sql`
              SELECT
                COUNT(*) FILTER (WHERE mmo.status NOT IN ('RELEASED', 'CLOSED', 'CANCELLED'))::text AS open_orders
              FROM public.machine_maintenance_orders mmo
            `)
          : Promise.resolve({ rows: [] }),

        canReadPurchaseScope
          ? db().execute<{
              active_vendors: string;
              needs_review_suppliers: string;
              active_raw_materials: string;
            }>(sql`
              SELECT
                ${
                  perms.canReadVendors
                    ? sql`(SELECT COUNT(*)::text FROM public.vendors v WHERE v.status = 'ACTIVE')`
                    : sql`'0'`
                } AS active_vendors,
                ${
                  perms.canReadRawMaterials
                    ? sql`(SELECT COUNT(*)::text FROM public.raw_material_suppliers rms WHERE rms.is_active = true AND rms.match_status = 'NEEDS_REVIEW')`
                    : sql`'0'`
                } AS needs_review_suppliers,
                ${
                  perms.canReadRawMaterials
                    ? sql`(SELECT COUNT(*)::text FROM public.raw_materials rm WHERE rm.is_active = true)`
                    : sql`'0'`
                } AS active_raw_materials
            `)
          : Promise.resolve({ rows: [] }),

        canReadSelfAssignments || canReadSelfSkills
          ? db().execute<{
              my_active_assignments: string;
              my_verified_skills: string;
            }>(sql`
              SELECT
                ${
                  canReadSelfAssignments
                    ? sql`(
                        SELECT COUNT(*)::text
                        FROM public.employee_shift_assignments esa
                        INNER JOIN public.employee_profiles ep ON ep.id = esa.employee_id
                        WHERE ep.user_id = ${perms.userId} AND esa.status = 'ACTIVE'
                      )`
                    : sql`'0'`
                } AS my_active_assignments,
                ${
                  canReadSelfSkills
                    ? sql`(
                        SELECT COUNT(*)::text
                        FROM public.employee_skills es
                        INNER JOIN public.employee_profiles ep ON ep.id = es.employee_id
                        WHERE ep.user_id = ${perms.userId}
                          AND es.status = 'VERIFIED'
                          AND (es.expiry_date IS NULL OR es.expiry_date >= ${todayIso}::date)
                      )`
                    : sql`'0'`
                } AS my_verified_skills
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadQuality &&
        hasTbl('quality_inspections') &&
        hasTbl('qc_phase_handovers') &&
        hasTbl('quality_rework_orders') &&
        hasTbl('quality_ncrs') &&
        hasTbl('quality_measuring_equipment')
          ? db().execute<{
              pending_inspections: string;
              pending_handovers: string;
              open_rework_orders: string;
              open_ncrs: string;
              calibration_alerts: string;
              total_inspected_qty: string;
              total_accepted_qty: string;
              total_rework_qty: string;
              total_rejected_qty: string;
            }>(sql`
              SELECT
                (
                  SELECT COUNT(*)::text FROM public.quality_inspections qi
                  WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND qi.status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED')
                ) AS pending_inspections,
                (
                  SELECT COUNT(*)::text FROM public.qc_phase_handovers ho
                  WHERE (${organizationId ? sql`ho.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND ho.status IN ('PENDING_QC', 'IN_INSPECTION')
                ) AS pending_handovers,
                (
                  SELECT COUNT(*)::text FROM public.quality_rework_orders rw
                  WHERE (${organizationId ? sql`rw.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND rw.status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION')
                ) AS open_rework_orders,
                (
                  SELECT COUNT(*)::text FROM public.quality_ncrs ncr
                  WHERE (${organizationId ? sql`ncr.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND ncr.status <> 'CLOSED'
                ) AS open_ncrs,
                (
                  SELECT COUNT(*)::text FROM public.quality_measuring_equipment eq
                  WHERE (${organizationId ? sql`eq.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND eq.is_active = true
                    AND (eq.status IN ('CALIBRATION_DUE', 'OVERDUE', 'OUT_OF_TOLERANCE') OR (eq.next_due_date IS NOT NULL AND eq.next_due_date <= ${todayIso}::date))
                ) AS calibration_alerts,
                (
                  SELECT COALESCE(SUM(qi.inspected_qty), 0)::text FROM public.quality_inspections qi
                  WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')
                    AND ${tsDateFilter(sql`qi.created_at`, timezone, filters.dateFrom, filters.dateTo)}
                ) AS total_inspected_qty,
                (
                  SELECT COALESCE(SUM(qi.accepted_qty), 0)::text FROM public.quality_inspections qi
                  WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')
                    AND ${tsDateFilter(sql`qi.created_at`, timezone, filters.dateFrom, filters.dateTo)}
                ) AS total_accepted_qty,
                (
                  SELECT COALESCE(SUM(qi.rework_qty), 0)::text FROM public.quality_inspections qi
                  WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')
                    AND ${tsDateFilter(sql`qi.created_at`, timezone, filters.dateFrom, filters.dateTo)}
                ) AS total_rework_qty,
                (
                  SELECT COALESCE(SUM(qi.rejected_qty), 0)::text FROM public.quality_inspections qi
                  WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')
                    AND ${tsDateFilter(sql`qi.created_at`, timezone, filters.dateFrom, filters.dateTo)}
                ) AS total_rejected_qty
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadQuality && hasTbl('quality_inspections')
          ? db().execute<{ status: string; cnt: string }>(sql`
              SELECT qi.status::text AS status, COUNT(*)::text AS cnt
              FROM public.quality_inspections qi
              WHERE (${organizationId ? sql`qi.organization_id = ${organizationId}` : sql`1 = 1`})
              GROUP BY qi.status
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadRouting &&
        hasTbl('routing_headers') &&
        hasTbl('routing_revisions') &&
        hasTbl('routing_operations')
          ? db().execute<{
              active_routing_plans: string;
              revisions_pending_approval: string;
              parts_without_routing: string;
              qc_required_operations: string;
              routing_ops_blocked_qc: string;
            }>(sql`
              SELECT
                (
                  SELECT COUNT(*)::text FROM public.routing_headers rh
                  WHERE (${organizationId ? sql`rh.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND rh.is_active = true
                    AND rh.active_revision_id IS NOT NULL
                ) AS active_routing_plans,
                (
                  SELECT COUNT(*)::text FROM public.routing_revisions rr
                  WHERE (${organizationId ? sql`rr.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND rr.status = 'PENDING_APPROVAL'
                ) AS revisions_pending_approval,
                (
                  SELECT COUNT(*)::text FROM public.parts p
                  WHERE p.is_active = true
                    AND p.item_type IN ('MANUFACTURED', 'ASSEMBLY', 'SUBASSEMBLY', 'FINISHED_GOOD')
                    AND NOT EXISTS (
                      SELECT 1 FROM public.routing_headers rh
                      WHERE rh.part_id = p.id
                        AND (${organizationId ? sql`rh.organization_id = ${organizationId}` : sql`1 = 1`})
                        AND rh.is_active = true
                        AND rh.active_revision_id IS NOT NULL
                    )
                ) AS parts_without_routing,
                (
                  SELECT COUNT(*)::text
                  FROM public.routing_operations ro
                  INNER JOIN public.routing_revisions rr ON rr.id = ro.routing_revision_id
                  WHERE (${organizationId ? sql`rr.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND rr.status = 'ACTIVE'
                    AND ro.is_active = true
                    AND ro.is_qc_required = true
                ) AS qc_required_operations,
                ${
                  hasTbl('qc_production_phases')
                    ? sql`(
                        SELECT COUNT(*)::text
                        FROM public.qc_production_phases qph
                        WHERE (${organizationId ? sql`qph.organization_id = ${organizationId}` : sql`1 = 1`})
                          AND qph.authoritative_routing_operation_id IS NOT NULL
                          AND qph.status IN ('AWAITING_QC', 'QC_FAILED')
                      )`
                    : sql`'0'`
                } AS routing_ops_blocked_qc
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadProduction &&
        hasTbl('production_work_orders') &&
        hasTbl('work_order_operations')
          ? db().execute<{
              total_work_orders: string;
              active_work_orders: string;
              awaiting_qc_operations: string;
              completed_good_qty: string;
              scrap_qty: string;
            }>(sql`
              SELECT
                COUNT(*)::text AS total_work_orders,
                COUNT(*) FILTER (WHERE pwo.status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD'))::text AS active_work_orders,
                (
                  SELECT COUNT(*)::text
                  FROM public.work_order_operations wop
                  WHERE (${organizationId ? sql`wop.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND wop.status = 'AWAITING_QC'
                ) AS awaiting_qc_operations,
                COALESCE(SUM(pwo.completed_good_qty), 0)::text AS completed_good_qty,
                COALESCE(SUM(pwo.scrap_qty), 0)::text AS scrap_qty
              FROM public.production_work_orders pwo
              WHERE (${organizationId ? sql`pwo.organization_id = ${organizationId}` : sql`1 = 1`})
                AND ${tsDateFilter(sql`pwo.created_at`, timezone, filters.dateFrom, filters.dateTo)}
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadProduction && hasTbl('production_work_orders')
          ? db().execute<{ status: string; cnt: string }>(sql`
              SELECT pwo.status::text AS status, COUNT(*)::text AS cnt
              FROM public.production_work_orders pwo
              WHERE (${organizationId ? sql`pwo.organization_id = ${organizationId}` : sql`1 = 1`})
              GROUP BY pwo.status
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),

        perms.canReadInventory && hasTbl('inventory_lots') && hasTbl('inventory_item_configs')
          ? db().execute<{
              configured_items: string;
              available_qty: string;
              reserved_qty: string;
              quarantined_qty: string;
              expired_on_hand_qty: string;
              low_stock_items: string;
              total_valuation_inr: string;
            }>(sql`
              SELECT
                (SELECT COUNT(*)::text FROM public.inventory_item_configs c WHERE (${organizationId ? sql`c.organization_id = ${organizationId}` : sql`1 = 1`}) AND c.is_active = true) AS configured_items,
                COALESCE(SUM(l.available_qty), 0)::text AS available_qty,
                COALESCE(SUM(l.reserved_qty), 0)::text AS reserved_qty,
                COALESCE(SUM(l.quarantined_qty), 0)::text AS quarantined_qty,
                COALESCE(SUM(CASE WHEN (l.has_expiry_hold = true OR (l.expiry_date IS NOT NULL AND l.expiry_date < ${todayIso}::date))
                  THEN (l.available_qty + l.reserved_qty + l.quarantined_qty) ELSE 0 END), 0)::text AS expired_on_hand_qty,
                (
                  SELECT COUNT(*)::text FROM public.inventory_item_configs cfg
                  WHERE (${organizationId ? sql`cfg.organization_id = ${organizationId}` : sql`1 = 1`})
                    AND cfg.is_active = true
                    AND cfg.is_inventory_managed = true
                    AND cfg.reorder_point_qty IS NOT NULL
                    AND COALESCE((
                      SELECT SUM(il.available_qty) FROM public.inventory_lots il
                      WHERE il.organization_id = cfg.organization_id AND il.item_config_id = cfg.id
                    ), 0) <= cfg.reorder_point_qty
                ) AS low_stock_items,
                ${
                  perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read')
                    ? sql`COALESCE(SUM((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr), 0)::text`
                    : sql`'0'`
                } AS total_valuation_inr
              FROM public.inventory_lots l
              WHERE (${organizationId ? sql`l.organization_id = ${organizationId}` : sql`1 = 1`})
            `)
          : Promise.resolve({ rows: [] }),
      ]);

      const totalCustOrders = custDistRes.rows.reduce((s, r) => s + toNum(r.order_count), 0);
      const customerDistribution: ReportDistributionSlice[] = custDistRes.rows.map((r) => {
        const cnt = toNum(r.order_count);
        return {
          key: r.customer_id,
          label: r.customer_name,
          count: cnt,
          amountInr: toNum(r.amount_inr),
          percentage: totalCustOrders > 0 ? Math.round((cnt / totalCustOrders) * 1000) / 10 : 0,
        };
      });

      const totalMach = machDistRes.rows.reduce((s, r) => s + toNum(r.cnt), 0);
      const machinesStatusSlice: ReportDistributionSlice[] = machDistRes.rows.map((r) => {
        const cnt = toNum(r.cnt);
        return {
          key: r.status,
          label: r.status.replace(/_/g, ' '),
          count: cnt,
          percentage: totalMach > 0 ? Math.round((cnt / totalMach) * 1000) / 10 : 0,
        };
      });

      const totalQual = qualityDistRes.rows.reduce((s, r) => s + toNum(r.cnt), 0);
      const qualityStatusSlice: ReportDistributionSlice[] = qualityDistRes.rows.map((r) => {
        const cnt = toNum(r.cnt);
        return {
          key: r.status,
          label: r.status.replace(/_/g, ' '),
          count: cnt,
          percentage: totalQual > 0 ? Math.round((cnt / totalQual) * 1000) / 10 : 0,
        };
      });

      const totalProd = prodDistRes.rows.reduce((s, r) => s + toNum(r.cnt), 0);
      const productionStatusSlice: ReportDistributionSlice[] = prodDistRes.rows.map((r) => {
        const cnt = toNum(r.cnt);
        return {
          key: r.status,
          label: r.status.replace(/_/g, ' '),
          count: cnt,
          percentage: totalProd > 0 ? Math.round((cnt / totalProd) * 1000) / 10 : 0,
        };
      });

      return {
        customers: custRes.rows[0] ?? null,
        enquiriesExtra: enqExtraRes.rows[0] ?? null,
        engineeringExtra: engExtraRes.rows[0] ?? null,
        engineerWorkload: workloadRes.rows.map((r) => ({
          engineerUserId: r.engineer_user_id,
          engineerEmail: r.engineer_email ?? 'Unassigned',
          activeQueueCount: toNum(r.active_queue_count),
          approvedCount: toNum(r.approved_count),
        })),
        customerDistribution,
        machinesStatusSlice,
        maintenanceExtra: maintRes.rows[0] ?? null,
        procurement: procRes.rows[0] ?? null,
        selfPeople: selfPeopleRes.rows[0] ?? null,
        qualitySummary: qualitySummaryRes.rows[0] ?? null,
        qualityStatusSlice,
        routingSummary: routingSummaryRes.rows[0] ?? null,
        productionSummary: prodSummaryRes.rows[0] ?? null,
        productionStatusSlice,
        inventorySummary: invSummaryRes.rows[0] ?? null,
      };
    },
  };
}

export const dashboardRepository = createDashboardRepository();
