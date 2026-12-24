import { sql, type SQL } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import type { ResolvedReportActorPermissions } from './reports.authz.js';
import {
  getInventoryCategorySummaryData,
  INVENTORY_REPORT_KEYS,
  queryInventoryReportRows,
} from './inventoryReports.repository.js';
import type {
  ActiveReportKey,
  ReportDistributionSlice,
  ReportFilterInput,
  ReportFilterOptionsResponse,
  ReportTableRow,
  ReportTrendPoint,
} from './reports.types.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function addDaysIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

export function computePreviousDateRange(
  dateFrom?: string,
  dateTo?: string,
): { dateFrom: string; dateTo: string } | null {
  if (!dateFrom || !dateTo) return null;
  const [y1, m1, d1] = dateFrom.split('-').map(Number);
  const [y2, m2, d2] = dateTo.split('-').map(Number);
  const spanDays =
    Math.floor((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000) + 1;
  const prevTo = addDaysIsoDate(dateFrom, -1);
  const prevFrom = addDaysIsoDate(prevTo, -(spanDays - 1));
  return { dateFrom: prevFrom, dateTo: prevTo };
}

function tsDateFilter(
  colSql: SQL,
  orgTz: string,
  dateFrom?: string,
  dateTo?: string,
): SQL {
  const parts: SQL[] = [sql`1 = 1`];
  if (dateFrom) {
    parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date >= ${dateFrom}::date`);
  }
  if (dateTo) {
    parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date <= ${dateTo}::date`);
  }
  return sql.join(parts, sql` AND `);
}

function dateColFilter(
  colSql: SQL,
  dateFrom?: string,
  dateTo?: string,
): SQL {
  const parts: SQL[] = [sql`1 = 1`];
  if (dateFrom) {
    parts.push(sql`${colSql} >= ${dateFrom}::date`);
  }
  if (dateTo) {
    parts.push(sql`${colSql} <= ${dateTo}::date`);
  }
  return sql.join(parts, sql` AND `);
}

function toMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

function toNumber(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toDistribution(
  rawRows: Array<{ key: string | null; label: string | null; count: number; amount_inr?: number }>,
): ReportDistributionSlice[] {
  const total = rawRows.reduce((s, r) => s + toNumber(r.count), 0);
  return rawRows.map((r) => {
    const cnt = toNumber(r.count);
    return {
      key: String(r.key ?? 'UNKNOWN'),
      label: String(r.label ?? r.key ?? 'Unknown'),
      count: cnt,
      ...(r.amount_inr !== undefined ? { amountInr: toNumber(r.amount_inr) } : {}),
      percentage: total > 0 ? Math.round((cnt / total) * 1000) / 10 : 0,
    };
  });
}

export function createReportsRepository(
  getExecutor: () => DbExecutor = () => getDb(),
) {
  const db = () => getExecutor();

  async function resolveOrganizationContext(): Promise<{
    organizationId: string | null;
    organizationName: string;
    timezone: string;
    todayIso: string;
  }> {
    const res = await db().execute<{
      id: string;
      name: string;
      timezone: string;
      today_iso: string;
    }>(sql`
      SELECT
        id,
        name,
        COALESCE(NULLIF(btrim(timezone), ''), 'Asia/Kolkata') AS timezone,
        (now() AT TIME ZONE COALESCE(NULLIF(btrim(timezone), ''), 'Asia/Kolkata'))::date::text AS today_iso
      FROM organizations
      WHERE is_active = true
      ORDER BY created_at ASC
      LIMIT 1
    `);
    const row = res.rows[0];
    return {
      organizationId: row?.id ?? null,
      organizationName: row?.name ?? 'Rollamo Engineering ERP',
      timezone: row?.timezone ?? 'Asia/Kolkata',
      todayIso: row?.today_iso ?? new Date().toISOString().slice(0, 10),
    };
  }

  async function getExecutiveAggregates(
    perms: ResolvedReportActorPermissions,
    filters: ReportFilterInput,
  ) {
    const org = await resolveOrganizationContext();
    const orgFilterQh = org.organizationId
      ? sql`qh.organization_id = ${org.organizationId}`
      : sql`1 = 1`;
    const orgFilterSo = org.organizationId
      ? sql`so.organization_id = ${org.organizationId}`
      : sql`1 = 1`;

    const [
      enquiryRow,
      rfqRow,
      quoteRow,
      soRow,
      costingRow,
      engRow,
      machineRow,
      maintRow,
      peopleRow,
      salesTrendRes,
      maintTrendRes,
      qualityRow,
      productionRow,
      inventoryRow,
    ] = await Promise.all([
      perms.canReadEnquiries
        ? db().execute<{ total: string; won: string; converted: string }>(sql`
            SELECT
              COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE e.status = 'WON')::text AS won,
              COUNT(*) FILTER (
                WHERE EXISTS (
                  SELECT 1 FROM rfqs r WHERE r.enquiry_id = e.id AND r.status <> 'CANCELLED'
                )
              )::text AS converted
            FROM enquiries e
            WHERE ${tsDateFilter(sql`e.received_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadRfqs
        ? db().execute<{ total: string; active: string; quoted: string }>(sql`
            SELECT
              COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE r.status NOT IN ('CLOSED', 'CANCELLED'))::text AS active,
              COUNT(*) FILTER (WHERE r.status = 'QUOTED')::text AS quoted
            FROM rfqs r
            WHERE ${tsDateFilter(sql`r.rfq_date`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadQuotations
        ? db().execute<{
            total: string;
            open_pipeline_count: string;
            open_pipeline_inr: string;
            accepted_count: string;
            converted_to_so_count: string;
          }>(sql`
            SELECT
              COUNT(*)::text AS total,
              COUNT(*) FILTER (WHERE qh.status IN ('ISSUED', 'SENT'))::text AS open_pipeline_count,
              COALESCE(SUM(
                CASE WHEN qh.status IN ('ISSUED', 'SENT')
                THEN qh.grand_total * qh.exchange_rate_to_inr ELSE 0 END
              ), 0)::text AS open_pipeline_inr,
              COUNT(*) FILTER (WHERE qh.status = 'ACCEPTED')::text AS accepted_count,
              COUNT(*) FILTER (
                WHERE EXISTS (
                  SELECT 1 FROM sales_order_headers so
                  WHERE so.quotation_id = qh.id AND so.status <> 'CANCELLED'
                )
              )::text AS converted_to_so_count
            FROM quotation_headers qh
            WHERE ${orgFilterQh}
              AND ${tsDateFilter(sql`qh.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadSalesOrders
        ? db().execute<{
            confirmed_count: string;
            confirmed_value_inr: string;
            draft_pending_count: string;
            completed_count: string;
          }>(sql`
            SELECT
              COUNT(*) FILTER (
                WHERE so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')
              )::text AS confirmed_count,
              COALESCE(SUM(
                CASE WHEN so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')
                THEN so.grand_total * so.exchange_rate_to_inr ELSE 0 END
              ), 0)::text AS confirmed_value_inr,
              COUNT(*) FILTER (WHERE so.status IN ('DRAFT', 'PENDING_APPROVAL'))::text AS draft_pending_count,
              COUNT(*) FILTER (WHERE so.status = 'COMPLETED')::text AS completed_count
            FROM sales_order_headers so
            WHERE ${orgFilterSo}
              AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadCosting
        ? db().execute<{
            approved_count: string;
            pending_count: string;
            invalidation_count: string;
          }>(sql`
            SELECT
              COUNT(*) FILTER (WHERE cs.status = 'APPROVED')::text AS approved_count,
              COUNT(*) FILTER (WHERE cs.status = 'SUBMITTED_FOR_APPROVAL')::text AS pending_count,
              (
                SELECT COUNT(*)::text
                FROM costing_engineering_invalidations cei
                WHERE ${tsDateFilter(sql`cei.invalidated_at`, org.timezone, filters.dateFrom, filters.dateTo)}
              ) AS invalidation_count
            FROM costing_sheets cs
            WHERE ${tsDateFilter(sql`cs.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadEngineering
        ? db().execute<{
            total_dfm: string;
            approved_dfm: string;
            open_obs: string;
          }>(sql`
            SELECT
              COUNT(*)::text AS total_dfm,
              COUNT(*) FILTER (WHERE d.status = 'APPROVED')::text AS approved_dfm,
              (
                SELECT COUNT(*)::text FROM dfm_observations o WHERE o.resolution_status = 'OPEN'
              ) AS open_obs
            FROM dfm_reviews d
            WHERE ${tsDateFilter(sql`d.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadMachines
        ? db().execute<{
            active_count: string;
            available_count: string;
            running_count: string;
            maintenance_count: string;
            breakdown_count: string;
          }>(sql`
            SELECT
              COUNT(*) FILTER (WHERE m.is_active = true AND m.status <> 'RETIRED')::text AS active_count,
              COUNT(*) FILTER (WHERE m.is_active = true AND m.status = 'IDLE')::text AS available_count,
              COUNT(*) FILTER (WHERE m.is_active = true AND m.status = 'RUNNING')::text AS running_count,
              COUNT(*) FILTER (WHERE m.is_active = true AND m.status = 'MAINTENANCE')::text AS maintenance_count,
              COUNT(*) FILTER (WHERE m.is_active = true AND m.status = 'BREAKDOWN')::text AS breakdown_count
            FROM machines m
            WHERE (${org.organizationId ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})` : sql`1 = 1`})
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadMaintenance
        ? db().execute<{
            open_orders: string;
            active_holds: string;
            overdue_pm: string;
            downtime_mins: string;
          }>(sql`
            SELECT
              COUNT(*) FILTER (WHERE mmo.status NOT IN ('RELEASED', 'CLOSED', 'CANCELLED'))::text AS open_orders,
              COUNT(*) FILTER (WHERE mmo.blocking_hold_active = true)::text AS active_holds,
              (
                SELECT COUNT(*)::text
                FROM machine_maintenance_plans mmp
                WHERE mmp.is_active = true AND mmp.next_due_date < ${org.todayIso}::date
              ) AS overdue_pm,
              COALESCE(SUM(mmo.downtime_minutes), 0)::text AS downtime_mins
            FROM machine_maintenance_orders mmo
            WHERE ${tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadShiftAssignments || perms.canReadSkills || perms.canReadEmployees
        ? db().execute<{
            active_employees: string;
            active_assignments: string;
            verified_skills: string;
            expired_or_pending: string;
          }>(sql`
            SELECT
              ${
                perms.canReadEmployees
                  ? sql`(SELECT COUNT(*)::text FROM employee_profiles ep WHERE ep.is_active = true AND ep.employment_status = 'ACTIVE')`
                  : sql`'0'`
              } AS active_employees,
              ${
                perms.canReadShiftAssignments
                  ? sql`(SELECT COUNT(*)::text FROM employee_shift_assignments esa WHERE esa.status = 'ACTIVE')`
                  : sql`'0'`
              } AS active_assignments,
              ${
                perms.canReadSkills
                  ? sql`(SELECT COUNT(*)::text FROM employee_skills es WHERE es.status = 'VERIFIED' AND (es.expiry_date IS NULL OR es.expiry_date >= ${org.todayIso}::date))`
                  : sql`'0'`
              } AS verified_skills,
              ${
                perms.canReadSkills
                  ? sql`(SELECT COUNT(*)::text FROM employee_skills es WHERE es.status IN ('PENDING_VERIFICATION', 'EXPIRED') OR (es.status = 'VERIFIED' AND es.expiry_date IS NOT NULL AND es.expiry_date < ${org.todayIso}::date))`
                  : sql`'0'`
              } AS expired_or_pending
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadSalesOrders
        ? db().execute<{ period: string; cnt: string; amount_inr: string }>(sql`
            SELECT
              to_char(date_trunc('month', so.order_date), 'YYYY-MM') AS period,
              COUNT(*)::text AS cnt,
              COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0)::text AS amount_inr
            FROM sales_order_headers so
            WHERE ${orgFilterSo}
              AND so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')
              AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)}
            GROUP BY 1
            ORDER BY 1 ASC
            LIMIT 24
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadMaintenance
        ? db().execute<{ period: string; cnt: string; downtime_mins: string }>(sql`
            SELECT
              to_char(date_trunc('month', mmo.reported_at AT TIME ZONE ${org.timezone}), 'YYYY-MM') AS period,
              COUNT(*)::text AS cnt,
              COALESCE(SUM(mmo.downtime_minutes), 0)::text AS downtime_mins
            FROM machine_maintenance_orders mmo
            WHERE ${tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo)}
            GROUP BY 1
            ORDER BY 1 ASC
            LIMIT 24
          `)
        : Promise.resolve({ rows: [] }),

      perms.canReadQuality
        ? (async () => {
            const regRes = await db().execute<{ ok: boolean }>(
              sql`SELECT to_regclass('public.quality_inspections') IS NOT NULL AS ok`,
            );
            if (!regRes.rows[0]?.ok) return { rows: [] };
            const orgFilterQi = org.organizationId
              ? sql`qi.organization_id = ${org.organizationId}`
              : sql`1 = 1`;
            return db().execute<{
              pending_inspections: string;
              pending_handovers: string;
              open_rework_orders: string;
              open_ncrs: string;
              total_inspected_qty: string;
              total_accepted_qty: string;
              total_rework_qty: string;
              total_rejected_qty: string;
            }>(sql`
              SELECT
                COUNT(*) FILTER (WHERE qi.status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED'))::text AS pending_inspections,
                (
                  SELECT COUNT(*)::text FROM qc_phase_handovers ho
                  WHERE (${org.organizationId ? sql`ho.organization_id = ${org.organizationId}` : sql`1 = 1`})
                    AND ho.status IN ('PENDING_QC', 'IN_INSPECTION')
                ) AS pending_handovers,
                (
                  SELECT COUNT(*)::text FROM quality_rework_orders rw
                  WHERE (${org.organizationId ? sql`rw.organization_id = ${org.organizationId}` : sql`1 = 1`})
                    AND rw.status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION')
                ) AS open_rework_orders,
                (
                  SELECT COUNT(*)::text FROM quality_ncrs ncr
                  WHERE (${org.organizationId ? sql`ncr.organization_id = ${org.organizationId}` : sql`1 = 1`})
                    AND ncr.status <> 'CLOSED'
                ) AS open_ncrs,
                COALESCE(SUM(qi.inspected_qty) FILTER (WHERE qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')), 0)::text AS total_inspected_qty,
                COALESCE(SUM(qi.accepted_qty) FILTER (WHERE qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')), 0)::text AS total_accepted_qty,
                COALESCE(SUM(qi.rework_qty) FILTER (WHERE qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')), 0)::text AS total_rework_qty,
                COALESCE(SUM(qi.rejected_qty) FILTER (WHERE qi.status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')), 0)::text AS total_rejected_qty
              FROM quality_inspections qi
              WHERE ${orgFilterQi}
                AND ${tsDateFilter(sql`qi.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
            `);
          })()
        : Promise.resolve({ rows: [] }),

      perms.canReadProduction
        ? (async () => {
            const regRes = await db().execute<{ ok: boolean }>(
              sql`SELECT to_regclass('public.production_work_orders') IS NOT NULL AS ok`,
            );
            if (!regRes.rows[0]?.ok) return { rows: [] };
            const orgFilterWo = org.organizationId
              ? sql`pwo.organization_id = ${org.organizationId}`
              : sql`1 = 1`;
            return db().execute<{
              active_work_orders: string;
              completed_good_qty: string;
              awaiting_qc_operations: string;
              production_scrap_qty: string;
            }>(sql`
              SELECT
                COUNT(*) FILTER (WHERE pwo.status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD'))::text AS active_work_orders,
                COALESCE(SUM(pwo.completed_good_qty), 0)::text AS completed_good_qty,
                (
                  SELECT COUNT(*)::text
                  FROM work_order_operations wop
                  WHERE (${org.organizationId ? sql`wop.organization_id = ${org.organizationId}` : sql`1 = 1`})
                    AND wop.status = 'AWAITING_QC'
                ) AS awaiting_qc_operations,
                COALESCE(SUM(pwo.scrap_qty), 0)::text AS production_scrap_qty
              FROM production_work_orders pwo
              WHERE ${orgFilterWo}
                AND ${tsDateFilter(sql`pwo.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
            `);
          })()
        : Promise.resolve({ rows: [] }),

      perms.canReadInventory
        ? (async () => {
            const regRes = await db().execute<{ ok: boolean }>(
              sql`SELECT to_regclass('public.inventory_lots') IS NOT NULL AS ok`,
            );
            if (!regRes.rows[0]?.ok) return { rows: [] };
            const orgFilterLot = org.organizationId
              ? sql`l.organization_id = ${org.organizationId}`
              : sql`1 = 1`;
            const canVal = perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read');
            return db().execute<{
              available_qty: string;
              quarantined_qty: string;
              total_valuation_inr: string;
            }>(sql`
              SELECT
                COALESCE(SUM(l.available_qty), 0)::text AS available_qty,
                COALESCE(SUM(l.quarantined_qty), 0)::text AS quarantined_qty,
                ${canVal ? sql`COALESCE(SUM((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr), 0)::text` : sql`'0'`} AS total_valuation_inr
              FROM inventory_lots l
              WHERE ${orgFilterLot}
            `);
          })()
        : Promise.resolve({ rows: [] }),
    ]);

    const commercialMonthlyTrend: ReportTrendPoint[] = salesTrendRes.rows.map((r) => ({
      period: r.period,
      label: r.period,
      count: toNumber(r.cnt),
      amountInr: toNumber(r.amount_inr),
    }));

    const maintenanceMonthlyTrend: ReportTrendPoint[] = maintTrendRes.rows.map((r) => ({
      period: r.period,
      label: r.period,
      count: toNumber(r.cnt),
      secondaryCount: toNumber(r.downtime_mins),
    }));

    return {
      org,
      enquiry: enquiryRow.rows[0] ?? null,
      rfq: rfqRow.rows[0] ?? null,
      quote: quoteRow.rows[0] ?? null,
      salesOrder: soRow.rows[0] ?? null,
      costing: costingRow.rows[0] ?? null,
      engineering: engRow.rows[0] ?? null,
      machine: machineRow.rows[0] ?? null,
      maintenance: maintRow.rows[0] ?? null,
      people: peopleRow.rows[0] ?? null,
      quality: qualityRow.rows[0] ?? null,
      production: productionRow.rows[0] ?? null,
      inventory: inventoryRow.rows[0] ?? null,
      commercialMonthlyTrend,
      maintenanceMonthlyTrend,
    };
  }

  async function getCategorySummaryData(
    categoryKey: string,
    perms: ResolvedReportActorPermissions,
    filters: ReportFilterInput,
  ) {
    const org = await resolveOrganizationContext();
    const orgFilterQh = org.organizationId
      ? sql`qh.organization_id = ${org.organizationId}`
      : sql`1 = 1`;
    const orgFilterSo = org.organizationId
      ? sql`so.organization_id = ${org.organizationId}`
      : sql`1 = 1`;

    if (categoryKey === 'sales') {
      const [enqDist, quoteDist, soDist, soTrend, totals] = await Promise.all([
        perms.canReadEnquiries
          ? db().execute<{ key: string; label: string; count: string }>(sql`
              SELECT e.status::text AS key, e.status::text AS label, COUNT(*)::text AS count
              FROM enquiries e
              WHERE ${tsDateFilter(sql`e.received_at`, org.timezone, filters.dateFrom, filters.dateTo)}
              GROUP BY 1, 2
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),
        perms.canReadQuotations
          ? db().execute<{ key: string; label: string; count: string; amount_inr: string }>(sql`
              SELECT
                qh.status::text AS key,
                qh.status::text AS label,
                COUNT(*)::text AS count,
                COALESCE(SUM(qh.grand_total * qh.exchange_rate_to_inr), 0)::text AS amount_inr
              FROM quotation_headers qh
              WHERE ${orgFilterQh}
                AND ${tsDateFilter(sql`qh.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
              GROUP BY 1, 2
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),
        perms.canReadSalesOrders
          ? db().execute<{ key: string; label: string; count: string; amount_inr: string }>(sql`
              SELECT
                so.status::text AS key,
                so.status::text AS label,
                COUNT(*)::text AS count,
                COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0)::text AS amount_inr
              FROM sales_order_headers so
              WHERE ${orgFilterSo}
                AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)}
              GROUP BY 1, 2
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),
        perms.canReadSalesOrders
          ? db().execute<{ period: string; cnt: string; amount_inr: string }>(sql`
              SELECT
                to_char(date_trunc('month', so.order_date), 'YYYY-MM') AS period,
                COUNT(*)::text AS cnt,
                COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0)::text AS amount_inr
              FROM sales_order_headers so
              WHERE ${orgFilterSo}
                AND so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')
                AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)}
              GROUP BY 1
              ORDER BY 1 ASC
              LIMIT 24
            `)
          : Promise.resolve({ rows: [] }),
        db().execute<{
          enquiries_total: string;
          enquiries_converted: string;
          rfqs_total: string;
          open_quotes_inr: string;
          confirmed_so_count: string;
          confirmed_sales_inr: string;
        }>(sql`
          SELECT
            ${
              perms.canReadEnquiries
                ? sql`(SELECT COUNT(*)::text FROM enquiries e WHERE ${tsDateFilter(sql`e.received_at`, org.timezone, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS enquiries_total,
            ${
              perms.canReadEnquiries
                ? sql`(SELECT COUNT(*)::text FROM enquiries e WHERE ${tsDateFilter(sql`e.received_at`, org.timezone, filters.dateFrom, filters.dateTo)} AND EXISTS (SELECT 1 FROM rfqs r WHERE r.enquiry_id = e.id AND r.status <> 'CANCELLED'))`
                : sql`'0'`
            } AS enquiries_converted,
            ${
              perms.canReadRfqs
                ? sql`(SELECT COUNT(*)::text FROM rfqs r WHERE ${tsDateFilter(sql`r.rfq_date`, org.timezone, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS rfqs_total,
            ${
              perms.canReadQuotations
                ? sql`(SELECT COALESCE(SUM(qh.grand_total * qh.exchange_rate_to_inr), 0)::text FROM quotation_headers qh WHERE ${orgFilterQh} AND qh.status IN ('ISSUED', 'SENT') AND ${tsDateFilter(sql`qh.created_at`, org.timezone, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS open_quotes_inr,
            ${
              perms.canReadSalesOrders
                ? sql`(SELECT COUNT(*)::text FROM sales_order_headers so WHERE ${orgFilterSo} AND so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED') AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS confirmed_so_count,
            ${
              perms.canReadSalesOrders
                ? sql`(SELECT COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0)::text FROM sales_order_headers so WHERE ${orgFilterSo} AND so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED') AND ${dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS confirmed_sales_inr
        `),
      ]);

      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'confirmed_sales_trend',
            title: 'Confirmed Sales Order Monthly Trend (INR)',
            subtitle: 'CONFIRMED / ON_HOLD / PARTIALLY_COMPLETED / COMPLETED orders (quotations excluded)',
            chartType: 'trend' as const,
            series: soTrend.rows.map((r) => ({
              period: r.period,
              label: r.period,
              count: toNumber(r.cnt),
              amountInr: toNumber(r.amount_inr),
            })),
          },
          {
            chartKey: 'quotation_status_dist',
            title: 'Quotation Status Distribution',
            subtitle: 'Commercial pipeline value across quotation lifecycle states',
            chartType: 'distribution' as const,
            series: toDistribution(
              quoteDist.rows.map((r) => ({
                key: r.key,
                label: r.label,
                count: toNumber(r.count),
                amount_inr: toNumber(r.amount_inr),
              })),
            ),
          },
          {
            chartKey: 'sales_order_status_dist',
            title: 'Sales Order Status Breakdown',
            subtitle: 'Confirmed vs draft/pending/cancelled orders',
            chartType: 'distribution' as const,
            series: toDistribution(
              soDist.rows.map((r) => ({
                key: r.key,
                label: r.label,
                count: toNumber(r.count),
                amount_inr: toNumber(r.amount_inr),
              })),
            ),
          },
          {
            chartKey: 'enquiry_status_dist',
            title: 'Enquiry Funnel Distribution',
            subtitle: 'Enquiry conversion progression',
            chartType: 'distribution' as const,
            series: toDistribution(
              enqDist.rows.map((r) => ({
                key: r.key,
                label: r.label,
                count: toNumber(r.count),
              })),
            ),
          },
        ],
      };
    }

    if (categoryKey === 'costing') {
      const [statusDist, totals] = await Promise.all([
        db().execute<{ key: string; label: string; count: string; amount_inr: string }>(sql`
          SELECT
            cs.status::text AS key,
            cs.status::text AS label,
            COUNT(*)::text AS count,
            COALESCE(SUM(cs.total_batch_selling_value * cs.exchange_rate_to_inr), 0)::text AS amount_inr
          FROM costing_sheets cs
          WHERE ${tsDateFilter(sql`cs.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{
          total_sheets: string;
          approved_count: string;
          invalidations: string;
          avg_margin_pct: string;
        }>(sql`
          SELECT
            COUNT(*)::text AS total_sheets,
            COUNT(*) FILTER (WHERE cs.status = 'APPROVED')::text AS approved_count,
            (
              SELECT COUNT(*)::text FROM costing_engineering_invalidations cei
              WHERE ${tsDateFilter(sql`cei.invalidated_at`, org.timezone, filters.dateFrom, filters.dateTo)}
            ) AS invalidations,
            COALESCE(AVG(cs.effective_margin_pct) FILTER (WHERE cs.status = 'APPROVED'), 0)::text AS avg_margin_pct
          FROM costing_sheets cs
          WHERE ${tsDateFilter(sql`cs.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
        `),
      ]);
      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'costing_status_dist',
            title: 'Costing Sheet Snapshot Distribution',
            subtitle: 'Stored batch selling values grouped by costing lifecycle status',
            chartType: 'distribution' as const,
            series: toDistribution(
              statusDist.rows.map((r) => ({
                key: r.key,
                label: r.label,
                count: toNumber(r.count),
                amount_inr: toNumber(r.amount_inr),
              })),
            ),
          },
        ],
      };
    }

    if (categoryKey === 'engineering') {
      const [statusDist, outcomeDist, totals] = await Promise.all([
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT d.status::text AS key, d.status::text AS label, COUNT(*)::text AS count
          FROM dfm_reviews d
          WHERE ${tsDateFilter(sql`d.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT
            COALESCE(d.feasibility_outcome::text, 'UNASSESSED') AS key,
            COALESCE(d.feasibility_outcome::text, 'UNASSESSED') AS label,
            COUNT(*)::text AS count
          FROM dfm_reviews d
          WHERE ${tsDateFilter(sql`d.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{
          total_dfm: string;
          approved_dfm: string;
          converted_to_costing: string;
          active_drawings: string;
        }>(sql`
          SELECT
            COUNT(*)::text AS total_dfm,
            COUNT(*) FILTER (WHERE d.status = 'APPROVED')::text AS approved_dfm,
            COUNT(*) FILTER (
              WHERE d.status = 'APPROVED' AND EXISTS (
                SELECT 1 FROM costing_sheets cs WHERE cs.dfm_review_id = d.id
              )
            )::text AS converted_to_costing,
            (SELECT COUNT(*)::text FROM engineering_drawing_revisions edr WHERE edr.status = 'ACTIVE') AS active_drawings
          FROM dfm_reviews d
          WHERE ${tsDateFilter(sql`d.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
        `),
      ]);
      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'dfm_status_dist',
            title: 'DFM Review Lifecycle Distribution',
            subtitle: 'DFM review cycles by current workflow status',
            chartType: 'distribution' as const,
            series: toDistribution(
              statusDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          {
            chartKey: 'dfm_outcome_dist',
            title: 'Feasibility Outcome Breakdown',
            subtitle: 'Feasible vs Feasible-with-Conditions vs Not Feasible',
            chartType: 'distribution' as const,
            series: toDistribution(
              outcomeDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
        ],
      };
    }

    if (categoryKey === 'machines') {
      const [statusDist, catDist, maintTrend, totals] = await Promise.all([
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT m.status::text AS key, m.status::text AS label, COUNT(*)::text AS count
          FROM machines m
          WHERE m.is_active = true
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT mc.code AS key, mc.name AS label, COUNT(m.id)::text AS count
          FROM machine_categories mc
          LEFT JOIN machines m ON m.category_id = mc.id AND m.is_active = true AND m.status <> 'RETIRED'
          GROUP BY mc.id, mc.code, mc.name, mc.sort_order
          ORDER BY mc.sort_order ASC
        `),
        perms.canReadMaintenance
          ? db().execute<{ period: string; cnt: string; downtime_mins: string }>(sql`
              SELECT
                to_char(date_trunc('month', mmo.reported_at AT TIME ZONE ${org.timezone}), 'YYYY-MM') AS period,
                COUNT(*)::text AS cnt,
                COALESCE(SUM(mmo.downtime_minutes), 0)::text AS downtime_mins
              FROM machine_maintenance_orders mmo
              WHERE ${tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo)}
              GROUP BY 1
              ORDER BY 1 ASC
              LIMIT 24
            `)
          : Promise.resolve({ rows: [] }),
        db().execute<{
          active_machines: string;
          available_count: string;
          running_count: string;
          breakdown_count: string;
          downtime_mins: string;
          overdue_pm: string;
        }>(sql`
          SELECT
            (SELECT COUNT(*)::text FROM machines m WHERE m.is_active = true AND m.status <> 'RETIRED' AND (${org.organizationId ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})` : sql`1 = 1`})) AS active_machines,
            (SELECT COUNT(*)::text FROM machines m WHERE m.is_active = true AND m.status = 'IDLE' AND (${org.organizationId ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})` : sql`1 = 1`})) AS available_count,
            (SELECT COUNT(*)::text FROM machines m WHERE m.is_active = true AND m.status = 'RUNNING' AND (${org.organizationId ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})` : sql`1 = 1`})) AS running_count,
            (SELECT COUNT(*)::text FROM machines m WHERE m.is_active = true AND m.status = 'BREAKDOWN' AND (${org.organizationId ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})` : sql`1 = 1`})) AS breakdown_count,
            ${
              perms.canReadMaintenance
                ? sql`(SELECT COALESCE(SUM(mmo.downtime_minutes), 0)::text FROM machine_maintenance_orders mmo WHERE ${tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo)})`
                : sql`'0'`
            } AS downtime_mins,
            ${
              perms.canReadMaintenance
                ? sql`(SELECT COUNT(*)::text FROM machine_maintenance_plans p WHERE p.is_active = true AND p.next_due_date < ${org.todayIso}::date)`
                : sql`'0'`
            } AS overdue_pm
        `),
      ]);
      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'machine_status_dist',
            title: 'Machine Operational Status Distribution',
            subtitle: 'Live machine status counts across active register',
            chartType: 'distribution' as const,
            series: toDistribution(
              statusDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          {
            chartKey: 'machine_category_dist',
            title: '8-Category Machine Inventory Breakdown',
            subtitle: 'Registered non-retired machines across Rollamo machine categories',
            chartType: 'distribution' as const,
            series: toDistribution(
              catDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          ...(perms.canReadMaintenance
            ? [
                {
                  chartKey: 'maintenance_downtime_trend',
                  title: 'Maintenance Orders & Recorded Downtime (Minutes)',
                  subtitle: 'Explicitly recorded maintenance downtime per month',
                  chartType: 'trend' as const,
                  series: maintTrend.rows.map((r) => ({
                    period: r.period,
                    label: r.period,
                    count: toNumber(r.cnt),
                    secondaryCount: toNumber(r.downtime_mins),
                  })),
                },
              ]
            : []),
        ],
      };
    }

    if (categoryKey === 'production') {
      const orgFilterWo = org.organizationId
        ? sql`pwo.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const [statusDist, priorityDist, totals] = await Promise.all([
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT pwo.status::text AS key, pwo.status::text AS label, COUNT(*)::text AS count
          FROM production_work_orders pwo
          WHERE ${orgFilterWo}
            AND ${tsDateFilter(sql`pwo.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT pwo.priority::text AS key, pwo.priority::text AS label, COUNT(*)::text AS count
          FROM production_work_orders pwo
          WHERE ${orgFilterWo}
            AND ${tsDateFilter(sql`pwo.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{
          active_work_orders: string;
          completed_good_qty: string;
          awaiting_qc_operations: string;
          production_scrap_qty: string;
        }>(sql`
          SELECT
            COUNT(*) FILTER (WHERE pwo.status IN ('RELEASED', 'IN_PROGRESS', 'ON_HOLD'))::text AS active_work_orders,
            COALESCE(SUM(pwo.completed_good_qty), 0)::text AS completed_good_qty,
            (
              SELECT COUNT(*)::text FROM work_order_operations wop
              WHERE (${org.organizationId ? sql`wop.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND wop.status = 'AWAITING_QC'
            ) AS awaiting_qc_operations,
            COALESCE(SUM(pwo.scrap_qty), 0)::text AS production_scrap_qty
          FROM production_work_orders pwo
          WHERE ${orgFilterWo}
            AND ${tsDateFilter(sql`pwo.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
        `),
      ]);

      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'production_wo_status_dist',
            title: 'Work Order Lifecycle Status',
            subtitle: 'Authoritative Module 11 Work Orders across shop floor execution',
            chartType: 'distribution' as const,
            series: toDistribution(
              statusDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          {
            chartKey: 'production_wo_priority_dist',
            title: 'Work Order Priority Distribution',
            subtitle: 'Work orders grouped by scheduling priority',
            chartType: 'distribution' as const,
            series: toDistribution(
              priorityDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
        ],
      };
    }

    if (categoryKey === 'inventory') {
      return getInventoryCategorySummaryData(db(), org, perms, filters);
    }

    if (categoryKey === 'quality') {
      const orgFilterQi = org.organizationId
        ? sql`qi.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const [statusDist, checkpointDist, totals] = await Promise.all([
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT qi.status::text AS key, qi.status::text AS label, COUNT(*)::text AS count
          FROM quality_inspections qi
          WHERE ${orgFilterQi}
            AND ${tsDateFilter(sql`qi.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{ key: string; label: string; count: string }>(sql`
          SELECT qi.checkpoint_type::text AS key, qi.checkpoint_type::text AS label, COUNT(*)::text AS count
          FROM quality_inspections qi
          WHERE ${orgFilterQi}
            AND ${tsDateFilter(sql`qi.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
          GROUP BY 1, 2
          ORDER BY COUNT(*) DESC
        `),
        db().execute<{
          pending_inspections_count: string;
          pending_handovers_count: string;
          open_rework_orders_count: string;
          total_accepted_qty: string;
          total_rework_qty: string;
          total_rejected_qty: string;
          operator_scrap_qty: string;
          open_ncrs_count: string;
          overdue_capas_count: string;
        }>(sql`
          SELECT
            COUNT(*) FILTER (WHERE qi.status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED'))::text AS pending_inspections_count,
            (
              SELECT COUNT(*)::text FROM qc_phase_handovers ho
              WHERE (${org.organizationId ? sql`ho.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND ho.status IN ('PENDING_QC', 'IN_INSPECTION')
            ) AS pending_handovers_count,
            (
              SELECT COUNT(*)::text FROM quality_rework_orders rw
              WHERE (${org.organizationId ? sql`rw.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND rw.status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION')
            ) AS open_rework_orders_count,
            COALESCE(SUM(qi.accepted_qty), 0)::text AS total_accepted_qty,
            COALESCE(SUM(qi.rework_qty), 0)::text AS total_rework_qty,
            COALESCE(SUM(qi.rejected_qty), 0)::text AS total_rejected_qty,
            (
              SELECT COALESCE(SUM(qp.operator_rejected_qty), 0)::text
              FROM qc_production_phases qp
              WHERE (${org.organizationId ? sql`qp.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND ${tsDateFilter(sql`qp.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
            ) AS operator_scrap_qty,
            (
              SELECT COUNT(*)::text FROM quality_ncrs ncr
              WHERE (${org.organizationId ? sql`ncr.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND ncr.status <> 'CLOSED'
            ) AS open_ncrs_count,
            (
              SELECT COUNT(*)::text FROM quality_capas qc
              WHERE (${org.organizationId ? sql`qc.organization_id = ${org.organizationId}` : sql`1 = 1`})
                AND qc.status IN ('OPEN', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'INEFFECTIVE')
                AND qc.target_date < (NOW() AT TIME ZONE ${org.timezone})::date
            ) AS overdue_capas_count
          FROM quality_inspections qi
          WHERE ${orgFilterQi}
            AND ${tsDateFilter(sql`qi.created_at`, org.timezone, filters.dateFrom, filters.dateTo)}
        `),
      ]);

      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'quality_inspection_status_dist',
            title: 'Quality Inspection Lifecycle Status',
            subtitle: 'Live inspection lots grouped by disposition and approval status',
            chartType: 'distribution' as const,
            series: toDistribution(
              statusDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          {
            chartKey: 'quality_checkpoint_dist',
            title: 'Inspections by Manufacturing Checkpoint',
            subtitle: 'Incoming material, casting, plating, in-process gates, subcontract, and final CMM',
            chartType: 'distribution' as const,
            series: toDistribution(
              checkpointDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
        ],
      };
    }

    if (categoryKey === 'procurement') {
      const [vendorDist, matchDist, totals] = await Promise.all([
        perms.canReadVendors
          ? db().execute<{ key: string; label: string; count: string }>(sql`
              SELECT v.vendor_type::text AS key, v.vendor_type::text AS label, COUNT(*)::text AS count
              FROM vendors v
              GROUP BY 1, 2
              ORDER BY COUNT(*) DESC
            `)
          : Promise.resolve({ rows: [] }),
        perms.canReadRawMaterials
          ? db().execute<{ key: string; label: string; count: string }>(sql`
              SELECT rms.match_status::text AS key, rms.match_status::text AS label, COUNT(*)::text AS count
              FROM raw_material_suppliers rms
              WHERE rms.is_active = true
              GROUP BY 1, 2
            `)
          : Promise.resolve({ rows: [] }),
        db().execute<{
          active_vendors: string;
          needs_review_links: string;
          active_materials: string;
          active_parts: string;
        }>(sql`
          SELECT
            ${perms.canReadVendors ? sql`(SELECT COUNT(*)::text FROM vendors v WHERE v.status = 'ACTIVE')` : sql`'0'`} AS active_vendors,
            ${perms.canReadRawMaterials ? sql`(SELECT COUNT(*)::text FROM raw_material_suppliers rms WHERE rms.is_active = true AND rms.match_status = 'NEEDS_REVIEW')` : sql`'0'`} AS needs_review_links,
            ${perms.canReadRawMaterials ? sql`(SELECT COUNT(*)::text FROM raw_materials rm WHERE rm.is_active = true)` : sql`'0'`} AS active_materials,
            ${perms.canReadParts ? sql`(SELECT COUNT(*)::text FROM parts p WHERE p.is_active = true)` : sql`'0'`} AS active_parts
        `),
      ]);
      return {
        org,
        totals: totals.rows[0]!,
        charts: [
          {
            chartKey: 'vendor_type_dist',
            title: 'Vendor Classification Breakdown',
            subtitle: 'Registered suppliers by vendor type',
            chartType: 'distribution' as const,
            series: toDistribution(
              vendorDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
          {
            chartKey: 'supplier_match_dist',
            title: 'Raw Material Supplier Match State',
            subtitle: 'VERIFIED Vendor Master links vs NEEDS_REVIEW Excel import names',
            chartType: 'distribution' as const,
            series: toDistribution(
              matchDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
            ),
          },
        ],
      };
    }

    // people
    const [shiftDist, skillDist, totals] = await Promise.all([
      perms.canReadShiftAssignments || perms.canReadShifts
        ? db().execute<{ key: string; label: string; count: string }>(sql`
            SELECT sd.shift_code AS key, sd.shift_name AS label, COUNT(esa.id)::text AS count
            FROM shift_definitions sd
            LEFT JOIN employee_shift_assignments esa
              ON esa.shift_definition_id = sd.id AND esa.status = 'ACTIVE'
            WHERE sd.is_active = true
            GROUP BY sd.id, sd.shift_code, sd.shift_name
            ORDER BY sd.shift_code ASC
          `)
        : Promise.resolve({ rows: [] }),
      perms.canReadSkills
        ? db().execute<{ key: string; label: string; count: string }>(sql`
            SELECT
              CASE
                WHEN es.status = 'VERIFIED' AND es.expiry_date IS NOT NULL AND es.expiry_date < ${org.todayIso}::date
                THEN 'EXPIRED'
                ELSE es.status::text
              END AS key,
              CASE
                WHEN es.status = 'VERIFIED' AND es.expiry_date IS NOT NULL AND es.expiry_date < ${org.todayIso}::date
                THEN 'EXPIRED'
                ELSE es.status::text
              END AS label,
              COUNT(*)::text AS count
            FROM employee_skills es
            WHERE es.status <> 'SUPERSEDED'
            GROUP BY 1, 2
            ORDER BY COUNT(*) DESC
          `)
        : Promise.resolve({ rows: [] }),
      db().execute<{
        active_assignments: string;
        verified_skills: string;
        pending_verify_skills: string;
        active_employees: string;
      }>(sql`
        SELECT
          ${perms.canReadShiftAssignments ? sql`(SELECT COUNT(*)::text FROM employee_shift_assignments esa WHERE esa.status = 'ACTIVE')` : sql`'0'`} AS active_assignments,
          ${perms.canReadSkills ? sql`(SELECT COUNT(*)::text FROM employee_skills es WHERE es.status = 'VERIFIED' AND (es.expiry_date IS NULL OR es.expiry_date >= ${org.todayIso}::date))` : sql`'0'`} AS verified_skills,
          ${perms.canReadSkills ? sql`(SELECT COUNT(*)::text FROM employee_skills es WHERE es.status = 'PENDING_VERIFICATION')` : sql`'0'`} AS pending_verify_skills,
          ${perms.canReadEmployees ? sql`(SELECT COUNT(*)::text FROM employee_profiles ep WHERE ep.is_active = true AND ep.employment_status = 'ACTIVE')` : sql`'0'`} AS active_employees
      `),
    ]);

    return {
      org,
      totals: totals.rows[0]!,
      charts: [
        {
          chartKey: 'shift_assignment_dist',
          title: 'Active Shift Roster Coverage',
          subtitle: 'Current active assignments per shift definition',
          chartType: 'distribution' as const,
          series: toDistribution(
            shiftDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
          ),
        },
        {
          chartKey: 'skill_status_dist',
          title: 'Skill Matrix Competency Status',
          subtitle: 'Active skill records excluding historical superseded versions',
          chartType: 'distribution' as const,
          series: toDistribution(
            skillDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
          ),
        },
      ],
    };
  }

  async function queryReportRows(
    reportKey: ActiveReportKey,
    filters: ReportFilterInput,
    overrideLimit?: number,
    perms?: ResolvedReportActorPermissions,
  ): Promise<{
    organizationName: string;
    rows: ReportTableRow[];
    meta: PaginationMeta;
  }> {
    const org = await resolveOrganizationContext();
    if (INVENTORY_REPORT_KEYS.has(reportKey)) {
      const effectivePerms: ResolvedReportActorPermissions = perms ?? {
        userId: 'system',
        isSuperAdmin: true,
        permissionSet: new Set(['*']),
        canReadAnalytics: true,
        canExportAnalytics: true,
        canReadEmployees: true,
        canReadCustomers: true,
        canReadEnquiries: true,
        canReadRfqs: true,
        canReadQuotations: true,
        canReadSalesOrders: true,
        canReadCosting: true,
        canReadEngineering: true,
        canReadRouting: true,
        canReadBom: true,
        canReadMachines: true,
        canReadMaintenance: true,
        canReadVendors: true,
        canReadRawMaterials: true,
        canReadParts: true,
        canReadShifts: true,
        canReadShiftCalendars: true,
        canReadShiftAssignments: true,
        canReadSkills: true,
        canReadProduction: true,
        canReadQuality: true,
        canReadInventory: true,
        canReadFinance: true,
      };
      return queryInventoryReportRows(db(), org, effectivePerms, reportKey, filters, overrideLimit);
    }
    const limit = overrideLimit ?? filters.limit;
    const offset = overrideLimit ? 0 : (filters.page - 1) * limit;
    const searchPat = filters.search ? `%${escapeLikePattern(filters.search)}%` : null;
    const dirSql = filters.sortDir === 'asc' ? sql`ASC` : sql`DESC`;

    const orgFilterQh = org.organizationId
      ? sql`qh.organization_id = ${org.organizationId}`
      : sql`1 = 1`;
    const orgFilterSo = org.organizationId
      ? sql`so.organization_id = ${org.organizationId}`
      : sql`1 = 1`;

    if (reportKey === 'sales_enquiry_register') {
      const sortExpr =
        filters.sortBy === 'enquiryNumber'
          ? sql`e.enquiry_number ${dirSql}`
          : filters.sortBy === 'status'
            ? sql`e.status ${dirSql}`
            : sql`e.received_at ${dirSql}`;
      const conds: SQL[] = [
        tsDateFilter(sql`e.received_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`e.customer_id = ${filters.customerId}::uuid`);
      if (filters.assignedToUserId) conds.push(sql`e.assigned_to_user_id = ${filters.assignedToUserId}::uuid`);
      if (filters.status) conds.push(sql`e.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(e.enquiry_number ILIKE ${searchPat} OR e.subject ILIKE ${searchPat} OR c.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM enquiries e
          JOIN customers c ON c.id = e.customer_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            e.id::text AS id,
            e.enquiry_number AS "enquiryNumber",
            c.name AS "customerName",
            e.subject,
            e.source::text AS source,
            e.priority::text AS priority,
            e.status::text AS status,
            (
              SELECT r.rfq_number FROM rfqs r
              WHERE r.enquiry_id = e.id AND r.status <> 'CANCELLED'
              LIMIT 1
            ) AS "rfqNumber",
            to_char((e.received_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "receivedAt"
          FROM enquiries e
          JOIN customers c ON c.id = e.customer_id
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, e.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'engineering_routing_register') {
      const tableCheck = await db().execute<{ ok: boolean }>(
        sql`SELECT to_regclass('public.routing_headers') IS NOT NULL AS ok`,
      );
      if (!tableCheck.rows[0]?.ok) {
        return {
          organizationName: org.organizationName,
          rows: [],
          meta: toMeta(filters.page, limit, 0),
        };
      }
      const conds: SQL[] = [
        org.organizationId ? sql`rh.organization_id = ${org.organizationId}` : sql`1 = 1`,
      ];
      if (filters.status) conds.push(sql`COALESCE(rr.status::text, 'DRAFT') = ${filters.status}`);
      if (searchPat) {
        conds.push(
          sql`(rh.routing_code ILIKE ${searchPat} OR rh.routing_name ILIKE ${searchPat} OR p.part_number ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM routing_headers rh
          JOIN parts p ON p.id = rh.part_id
          LEFT JOIN routing_revisions rr ON rr.id = COALESCE(
            rh.active_revision_id,
            (SELECT rr2.id FROM routing_revisions rr2 WHERE rr2.routing_id = rh.id ORDER BY rr2.revision_number DESC LIMIT 1)
          )
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            rh.id::text AS id,
            rh.routing_code AS "routingCode",
            rh.routing_name AS "routingName",
            p.part_number AS "partNumber",
            COALESCE(rr.revision_number, 1) AS "activeRevisionNumber",
            (
              SELECT COUNT(*)::int FROM routing_operations ro
              WHERE ro.routing_revision_id = rr.id AND ro.is_active = true
            ) AS "operationCount",
            (
              SELECT COUNT(*)::int FROM routing_operations ro
              WHERE ro.routing_revision_id = rr.id AND ro.is_active = true AND ro.is_qc_required = true
            ) AS "qcOperationCount",
            COALESCE(rr.status::text, 'DRAFT') AS "revisionStatus"
          FROM routing_headers rh
          JOIN parts p ON p.id = rh.part_id
          LEFT JOIN routing_revisions rr ON rr.id = COALESCE(
            rh.active_revision_id,
            (SELECT rr2.id FROM routing_revisions rr2 WHERE rr2.routing_id = rh.id ORDER BY rr2.revision_number DESC LIMIT 1)
          )
          WHERE ${whereSql}
          ORDER BY rh.routing_code ${dirSql}, rh.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'sales_rfq_register') {
      const sortExpr =
        filters.sortBy === 'rfqNumber'
          ? sql`r.rfq_number ${dirSql}`
          : filters.sortBy === 'status'
            ? sql`r.status ${dirSql}`
            : sql`r.rfq_date ${dirSql}`;
      const conds: SQL[] = [
        tsDateFilter(sql`r.rfq_date`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`r.customer_id = ${filters.customerId}::uuid`);
      if (filters.assignedToUserId) conds.push(sql`r.assigned_to_user_id = ${filters.assignedToUserId}::uuid`);
      if (filters.status) conds.push(sql`r.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(r.rfq_number ILIKE ${searchPat} OR c.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM rfqs r JOIN customers c ON c.id = r.customer_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            r.id::text AS id,
            r.rfq_number AS "rfqNumber",
            c.name AS "customerName",
            r.status::text AS status,
            (SELECT COUNT(*)::int FROM rfq_items ri WHERE ri.rfq_id = r.id) AS "itemCount",
            (SELECT COUNT(*)::int FROM quotation_headers qh WHERE qh.primary_rfq_id = r.id AND qh.status <> 'CANCELLED') AS "quotationCount",
            r.currency,
            to_char((r.rfq_date AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "rfqDate",
            to_char((r.submission_deadline AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "submissionDeadline"
          FROM rfqs r
          JOIN customers c ON c.id = r.customer_id
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, r.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'sales_quotation_register') {
      const sortExpr =
        filters.sortBy === 'grandTotalInr'
          ? sql`(qh.grand_total * qh.exchange_rate_to_inr) ${dirSql}`
          : filters.sortBy === 'displayNumber'
            ? sql`qh.display_number ${dirSql}`
            : sql`qh.created_at ${dirSql}`;
      const conds: SQL[] = [
        orgFilterQh,
        tsDateFilter(sql`qh.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`qh.customer_id = ${filters.customerId}::uuid`);
      if (filters.status) conds.push(sql`qh.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(qh.display_number ILIKE ${searchPat} OR qh.customer_name_snapshot ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM quotation_headers qh WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            qh.id::text AS id,
            qh.display_number AS "displayNumber",
            qh.customer_name_snapshot AS "customerName",
            qh.status::text AS status,
            qh.currency_code AS "currencyCode",
            ROUND(qh.grand_total * qh.exchange_rate_to_inr, 2)::float8 AS "grandTotalInr",
            (
              SELECT so.display_number FROM sales_order_headers so
              WHERE so.quotation_id = qh.id AND so.status <> 'CANCELLED'
              LIMIT 1
            ) AS "salesOrderNumber",
            qh.issue_date::text AS "issueDate",
            qh.valid_until::text AS "validUntil"
          FROM quotation_headers qh
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, qh.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'sales_order_register') {
      const sortExpr =
        filters.sortBy === 'grandTotalInr'
          ? sql`(so.grand_total * so.exchange_rate_to_inr) ${dirSql}`
          : filters.sortBy === 'displayNumber'
            ? sql`so.display_number ${dirSql}`
            : sql`so.order_date ${dirSql}`;
      const conds: SQL[] = [
        orgFilterSo,
        dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`so.customer_id = ${filters.customerId}::uuid`);
      if (filters.status) conds.push(sql`so.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(so.display_number ILIKE ${searchPat} OR so.customer_name_snapshot ILIKE ${searchPat} OR COALESCE(so.customer_po_number, '') ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM sales_order_headers so WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            so.id::text AS id,
            so.display_number AS "displayNumber",
            so.customer_name_snapshot AS "customerName",
            so.customer_po_number AS "customerPoNumber",
            so.status::text AS status,
            so.currency_code AS "currencyCode",
            ROUND(so.grand_total * so.exchange_rate_to_inr, 2)::float8 AS "grandTotalInr",
            so.order_date::text AS "orderDate",
            so.committed_delivery_date::text AS "committedDeliveryDate"
          FROM sales_order_headers so
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, so.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'sales_customer_summary') {
      const sortExpr =
        filters.sortBy === 'customerCode'
          ? sql`c.customer_code ${dirSql}`
          : filters.sortBy === 'confirmedOrders'
            ? sql`COUNT(so.id) ${dirSql}`
            : sql`COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0) ${dirSql}`;
      const conds: SQL[] = [
        orgFilterSo,
        sql`so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')`,
        dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`so.customer_id = ${filters.customerId}::uuid`);
      if (searchPat) {
        conds.push(sql`(c.customer_code ILIKE ${searchPat} OR c.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM (
            SELECT c.id FROM sales_order_headers so JOIN customers c ON c.id = so.customer_id WHERE ${whereSql} GROUP BY c.id
          ) sub
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            c.id::text AS id,
            c.customer_code AS "customerCode",
            c.name AS "customerName",
            COUNT(so.id)::int AS "confirmedOrders",
            ROUND(COALESCE(SUM(so.grand_total * so.exchange_rate_to_inr), 0), 2)::float8 AS "confirmedValueInr",
            ROUND(COALESCE(AVG(so.grand_total * so.exchange_rate_to_inr), 0), 2)::float8 AS "avgOrderValueInr",
            MAX(so.order_date)::text AS "latestOrderDate"
          FROM sales_order_headers so
          JOIN customers c ON c.id = so.customer_id
          WHERE ${whereSql}
          GROUP BY c.id, c.customer_code, c.name
          ORDER BY ${sortExpr}, c.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'sales_item_summary') {
      const sortExpr =
        filters.sortBy === 'totalOrderedQty'
          ? sql`SUM(soi.ordered_quantity) ${dirSql}`
          : sql`SUM(soi.line_total * so.exchange_rate_to_inr) ${dirSql}`;
      const conds: SQL[] = [
        orgFilterSo,
        sql`so.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED')`,
        dateColFilter(sql`so.order_date`, filters.dateFrom, filters.dateTo),
      ];
      if (filters.customerId) conds.push(sql`so.customer_id = ${filters.customerId}::uuid`);
      if (searchPat) {
        conds.push(sql`(soi.customer_part_number ILIKE ${searchPat} OR soi.part_name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM (
            SELECT soi.customer_part_number, soi.part_name, soi.uom
            FROM sales_order_items soi
            JOIN sales_order_headers so ON so.id = soi.sales_order_id
            WHERE ${whereSql}
            GROUP BY soi.customer_part_number, soi.part_name, soi.uom
          ) sub
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            soi.customer_part_number AS "customerPartNumber",
            soi.part_name AS "partName",
            soi.uom,
            COUNT(soi.id)::int AS "orderCount",
            ROUND(COALESCE(SUM(soi.ordered_quantity), 0), 3)::float8 AS "totalOrderedQty",
            ROUND(COALESCE(SUM(soi.line_total * so.exchange_rate_to_inr), 0), 2)::float8 AS "lineTotalInr"
          FROM sales_order_items soi
          JOIN sales_order_headers so ON so.id = soi.sales_order_id
          WHERE ${whereSql}
          GROUP BY soi.customer_part_number, soi.part_name, soi.uom
          ORDER BY ${sortExpr}, soi.customer_part_number ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'costing_sheet_register') {
      const sortExpr =
        filters.sortBy === 'costingNumber'
          ? sql`cs.costing_number ${dirSql}`
          : sql`cs.created_at ${dirSql}`;
      const conds: SQL[] = [
        tsDateFilter(sql`cs.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.assignedToUserId) conds.push(sql`cs.assigned_to_user_id = ${filters.assignedToUserId}::uuid`);
      if (filters.status) conds.push(sql`cs.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(cs.costing_number ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat} OR r.rfq_number ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM costing_sheets cs
          JOIN rfqs r ON r.id = cs.rfq_id
          JOIN rfq_items ri ON ri.id = cs.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            cs.id::text AS id,
            cs.costing_number AS "costingNumber",
            cs.version_number AS "versionNumber",
            r.rfq_number AS "rfqNumber",
            ri.customer_part_number AS "customerPartNumber",
            cs.status::text AS status,
            ROUND(COALESCE(cs.total_mfg_cost_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "totalMfgCostPerUnitInr",
            ROUND(COALESCE(cs.recommended_selling_price_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "recommendedSellingPricePerUnitInr",
            COALESCE(cs.effective_margin_pct, 0)::float8 AS "effectiveMarginPct",
            (SELECT COUNT(*)::int FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = cs.id) AS "invalidationCount",
            to_char((cs.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM costing_sheets cs
          JOIN rfqs r ON r.id = cs.rfq_id
          JOIN rfq_items ri ON ri.id = cs.rfq_item_id
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, cs.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'costing_breakdown_comparison') {
      const conds: SQL[] = [
        tsDateFilter(sql`cs.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`cs.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(cs.costing_number ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM costing_sheets cs
          JOIN rfq_items ri ON ri.id = cs.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            cs.id::text AS id,
            cs.costing_number AS "costingNumber",
            ri.customer_part_number AS "customerPartNumber",
            ROUND(COALESCE(cs.net_material_cost_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "netMaterialCostPerUnit",
            ROUND(COALESCE(cs.conversion_cost_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "conversionCostPerUnit",
            ROUND(COALESCE(cs.overhead_cost_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "overheadCostPerUnit",
            ROUND(COALESCE(cs.recommended_selling_price_per_unit, 0) * cs.exchange_rate_to_inr, 2)::float8 AS "recommendedSellingPricePerUnit",
            (
              SELECT ROUND(qi.unit_selling_price * qh.exchange_rate_to_inr, 2)::float8
              FROM quotation_items qi
              JOIN quotation_headers qh ON qh.id = qi.quotation_id
              WHERE qi.costing_sheet_id = cs.id AND qh.status NOT IN ('CANCELLED', 'SUPERSEDED', 'REJECTED')
              ORDER BY qh.created_at DESC
              LIMIT 1
            ) AS "quotedUnitSellingPrice",
            (
              SELECT ROUND((qi.unit_selling_price * qh.exchange_rate_to_inr) - (COALESCE(cs.recommended_selling_price_per_unit, 0) * cs.exchange_rate_to_inr), 2)::float8
              FROM quotation_items qi
              JOIN quotation_headers qh ON qh.id = qi.quotation_id
              WHERE qi.costing_sheet_id = cs.id AND qh.status NOT IN ('CANCELLED', 'SUPERSEDED', 'REJECTED')
              ORDER BY qh.created_at DESC
              LIMIT 1
            ) AS "priceVariance"
          FROM costing_sheets cs
          JOIN rfq_items ri ON ri.id = cs.rfq_item_id
          WHERE ${whereSql}
          ORDER BY cs.created_at ${dirSql}, cs.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'costing_invalidations') {
      const conds: SQL[] = [
        tsDateFilter(sql`cei.invalidated_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (searchPat) {
        conds.push(sql`(cs.costing_number ILIKE ${searchPat} OR cei.reason ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM costing_engineering_invalidations cei
          JOIN costing_sheets cs ON cs.id = cei.costing_sheet_id
          JOIN rfq_items ri ON ri.id = cei.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            cei.id::text AS id,
            cei.costing_sheet_id::text AS "costingSheetId",
            cs.costing_number AS "costingNumber",
            ri.customer_part_number AS "customerPartNumber",
            cei.costing_status_at_invalidation::text AS "costingStatusAtInvalidation",
            cei.reason,
            CASE WHEN cei.acknowledged_at IS NOT NULL THEN 'ACKNOWLEDGED' ELSE 'PENDING_ACK' END AS acknowledged,
            to_char((cei.invalidated_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "invalidatedAt"
          FROM costing_engineering_invalidations cei
          JOIN costing_sheets cs ON cs.id = cei.costing_sheet_id
          JOIN rfq_items ri ON ri.id = cei.rfq_item_id
          WHERE ${whereSql}
          ORDER BY cei.invalidated_at ${dirSql}, cei.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'engineering_dfm_register') {
      const conds: SQL[] = [
        tsDateFilter(sql`d.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.assignedToUserId) conds.push(sql`d.assigned_engineer_id = ${filters.assignedToUserId}::uuid`);
      if (filters.status) conds.push(sql`d.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(d.dfm_number ILIKE ${searchPat} OR r.rfq_number ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM dfm_reviews d
          JOIN rfqs r ON r.id = d.rfq_id
          JOIN rfq_items ri ON ri.id = d.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            d.id::text AS id,
            d.rfq_item_id::text AS "rfqItemId",
            d.dfm_number AS "dfmNumber",
            r.rfq_number AS "rfqNumber",
            ri.customer_part_number AS "customerPartNumber",
            d.status::text AS status,
            d.feasibility_outcome::text AS "feasibilityOutcome",
            d.risk_level::text AS "riskLevel",
            COALESCE(u.email, 'Unassigned') AS "assignedEngineerEmail",
            (SELECT COUNT(*)::int FROM dfm_observations o WHERE o.dfm_review_id = d.id AND o.resolution_status = 'OPEN') AS "openObservations",
            to_char((d.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM dfm_reviews d
          JOIN rfqs r ON r.id = d.rfq_id
          JOIN rfq_items ri ON ri.id = d.rfq_item_id
          LEFT JOIN users u ON u.id = d.assigned_engineer_id
          WHERE ${whereSql}
          ORDER BY d.created_at ${dirSql}, d.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'engineering_drawing_revisions') {
      const conds: SQL[] = [
        tsDateFilter(sql`edr.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`edr.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(edr.series_key ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat} OR edr.revision_code ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM engineering_drawing_revisions edr
          JOIN rfq_items ri ON ri.id = edr.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            edr.id::text AS id,
            edr.rfq_item_id::text AS "rfqItemId",
            edr.series_key AS "seriesKey",
            ri.customer_part_number AS "customerPartNumber",
            edr.drawing_type::text AS "drawingType",
            edr.revision_code AS "revisionCode",
            edr.revision_number AS "revisionNumber",
            edr.status::text AS status,
            to_char((edr.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM engineering_drawing_revisions edr
          JOIN rfq_items ri ON ri.id = edr.rfq_item_id
          WHERE ${whereSql}
          ORDER BY edr.created_at ${dirSql}, edr.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'engineering_to_costing_conversion') {
      const conds: SQL[] = [
        sql`d.status = 'APPROVED'`,
        tsDateFilter(sql`d.approved_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (searchPat) {
        conds.push(sql`(d.dfm_number ILIKE ${searchPat} OR r.rfq_number ILIKE ${searchPat} OR ri.customer_part_number ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM dfm_reviews d
          JOIN rfqs r ON r.id = d.rfq_id
          JOIN rfq_items ri ON ri.id = d.rfq_item_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            d.id::text AS id,
            d.rfq_item_id::text AS "rfqItemId",
            d.dfm_number AS "dfmNumber",
            r.rfq_number AS "rfqNumber",
            ri.customer_part_number AS "customerPartNumber",
            COALESCE(d.recommended_process, '—') AS "recommendedProcess",
            (SELECT COUNT(*)::int FROM costing_sheets cs WHERE cs.dfm_review_id = d.id) AS "costingCount",
            COALESCE(
              (SELECT cs.status::text FROM costing_sheets cs WHERE cs.dfm_review_id = d.id ORDER BY cs.created_at DESC LIMIT 1),
              'NOT_STARTED'
            ) AS "latestCostingStatus",
            to_char((d.approved_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "approvedAt"
          FROM dfm_reviews d
          JOIN rfqs r ON r.id = d.rfq_id
          JOIN rfq_items ri ON ri.id = d.rfq_item_id
          WHERE ${whereSql}
          ORDER BY d.approved_at ${dirSql}, d.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_master_register') {
      const sortExpr =
        filters.sortBy === 'status'
          ? sql`m.status ${dirSql}`
          : sql`m.machine_code ${dirSql}`;
      const conds: SQL[] = [
        sql`m.is_active = true`,
        org.organizationId
          ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`m.id = ${filters.machineId}::uuid`);
      if (filters.status) conds.push(sql`m.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(m.machine_code ILIKE ${searchPat} OR m.machine_name ILIKE ${searchPat} OR mc.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machines m JOIN machine_categories mc ON mc.id = m.category_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            m.id::text AS id,
            m.machine_code AS "machineCode",
            m.machine_name AS "machineName",
            mc.name AS "categoryName",
            m.status::text AS status,
            COALESCE(m.location_description, '—') AS "locationDescription",
            (SELECT COUNT(*)::int FROM machine_maintenance_orders mmo WHERE mmo.machine_id = m.id AND mmo.blocking_hold_active = true) AS "activeHolds",
            m.commissioning_date::text AS "commissioningDate"
          FROM machines m
          JOIN machine_categories mc ON mc.id = m.category_id
          WHERE ${whereSql}
          ORDER BY ${sortExpr}, m.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_availability') {
      const conds: SQL[] = [
        org.organizationId
          ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`m.id = ${filters.machineId}::uuid`);
      if (filters.status) conds.push(sql`m.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(m.machine_code ILIKE ${searchPat} OR m.machine_name ILIKE ${searchPat} OR mc.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machines m JOIN machine_categories mc ON mc.id = m.category_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            m.id::text AS id,
            m.machine_code AS "machineCode",
            m.machine_name AS "machineName",
            mc.name AS "categoryName",
            CASE
              WHEN m.status = 'RETIRED' THEN 'RETIRED'
              WHEN m.is_active = false THEN 'INACTIVE'
              WHEN m.status = 'BREAKDOWN' THEN 'BREAKDOWN'
              WHEN m.status = 'MAINTENANCE' THEN 'MAINTENANCE'
              WHEN EXISTS (SELECT 1 FROM machine_maintenance_orders mmo WHERE mmo.machine_id = m.id AND mmo.blocking_hold_active = true) THEN 'MAINTENANCE'
              WHEN m.status = 'RUNNING' THEN 'RUNNING'
              ELSE 'AVAILABLE'
            END AS "availabilityStatus",
            COALESCE((
              SELECT pwo.work_order_number || ' Op #' || op.operation_sequence
              FROM work_order_operations op
              JOIN production_work_orders pwo ON pwo.id = op.work_order_id
              WHERE op.assigned_machine_id = m.id
                AND op.status = 'IN_PROGRESS'
                AND pwo.status IN ('RELEASED', 'IN_PROGRESS')
              LIMIT 1
            ), '—') AS "activeWorkOrder",
            (SELECT COUNT(*)::int FROM machine_maintenance_orders mmo WHERE mmo.machine_id = m.id AND mmo.blocking_hold_active = true) AS "activeHolds",
            (SELECT COUNT(*)::int FROM machine_downtime_logs mdl WHERE mdl.machine_id = m.id AND mdl.status = 'OPEN') AS "openDowntimeCount"
          FROM machines m
          JOIN machine_categories mc ON mc.id = m.category_id
          WHERE ${whereSql}
          ORDER BY m.machine_code ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_utilization') {
      const conds: SQL[] = [
        sql`m.is_active = true`,
        org.organizationId
          ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`m.id = ${filters.machineId}::uuid`);
      if (searchPat) conds.push(sql`(m.machine_code ILIKE ${searchPat} OR m.machine_name ILIKE ${searchPat})`);
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machines m WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          WITH entry_agg AS (
            SELECT
              wpe.machine_id,
              COALESCE(SUM(wpe.run_minutes), 0)::int AS run_minutes,
              COALESCE(SUM(wpe.setup_minutes), 0)::int AS setup_minutes,
              COALESCE(SUM(wpe.downtime_minutes), 0)::int AS entry_downtime_minutes
            FROM work_order_production_entries wpe
            WHERE ${dateColFilter(sql`wpe.production_date`, filters.dateFrom, filters.dateTo)}
              AND (${org.organizationId ? sql`wpe.organization_id = ${org.organizationId}` : sql`1 = 1`})
            GROUP BY wpe.machine_id
          ),
          dt_agg AS (
            SELECT
              mdl.machine_id,
              COALESCE(SUM(mdl.duration_minutes), 0)::int AS controlled_downtime_minutes
            FROM machine_downtime_logs mdl
            WHERE ${dateColFilter(sql`mdl.shift_production_date`, filters.dateFrom, filters.dateTo)}
              AND (${org.organizationId ? sql`(mdl.organization_id IS NULL OR mdl.organization_id = ${org.organizationId})` : sql`1 = 1`})
            GROUP BY mdl.machine_id
          )
          SELECT
            m.id::text AS id,
            m.machine_code AS "machineCode",
            m.machine_name AS "machineName",
            COALESCE(e.run_minutes, 0) AS "runMinutes",
            COALESCE(e.setup_minutes, 0) AS "setupMinutes",
            GREATEST(COALESCE(d.controlled_downtime_minutes, 0), COALESCE(e.entry_downtime_minutes, 0)) AS "downtimeMinutes",
            CASE
              WHEN (COALESCE(e.run_minutes, 0) + COALESCE(e.setup_minutes, 0) + GREATEST(COALESCE(d.controlled_downtime_minutes, 0), COALESCE(e.entry_downtime_minutes, 0))) > 0
                THEN to_char(ROUND((COALESCE(e.run_minutes, 0)::numeric / (COALESCE(e.run_minutes, 0) + COALESCE(e.setup_minutes, 0) + GREATEST(COALESCE(d.controlled_downtime_minutes, 0), COALESCE(e.entry_downtime_minutes, 0)))) * 100, 1), 'FM990.0') || '%'
              ELSE 'UNAVAILABLE'
            END AS "utilizationPct"
          FROM machines m
          LEFT JOIN entry_agg e ON e.machine_id = m.id
          LEFT JOIN dt_agg d ON d.machine_id = m.id
          WHERE ${whereSql}
          ORDER BY "runMinutes" DESC, m.machine_code ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_downtime_analysis') {
      const conds: SQL[] = [
        dateColFilter(sql`mdl.shift_production_date`, filters.dateFrom, filters.dateTo),
        org.organizationId
          ? sql`(mdl.organization_id IS NULL OR mdl.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`mdl.machine_id = ${filters.machineId}::uuid`);
      if (filters.status) conds.push(sql`mdl.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(mdl.downtime_number ILIKE ${searchPat} OR m.machine_code ILIKE ${searchPat} OR mdl.reason_detail ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM machine_downtime_logs mdl
          JOIN machines m ON m.id = mdl.machine_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            mdl.id::text AS id,
            mdl.machine_id::text AS "machineId",
            mdl.downtime_number AS "downtimeNumber",
            m.machine_code AS "machineCode",
            mdl.category::text AS category,
            mdl.status::text AS status,
            COALESCE(mdl.shift_code_snapshot, '—') AS "shiftCodeSnapshot",
            mdl.shift_production_date::text AS "shiftProductionDate",
            mdl.duration_minutes AS "durationMinutes",
            COALESCE(pwo.work_order_number, '—') AS "workOrderNumber"
          FROM machine_downtime_logs mdl
          JOIN machines m ON m.id = mdl.machine_id
          LEFT JOIN production_work_orders pwo ON pwo.id = mdl.work_order_id
          WHERE ${whereSql}
          ORDER BY mdl.started_at DESC, mdl.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_production_output' || reportKey === 'machine_expected_vs_actual') {
      const conds: SQL[] = [
        sql`m.is_active = true`,
        org.organizationId
          ? sql`(m.organization_id IS NULL OR m.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`m.id = ${filters.machineId}::uuid`);
      if (searchPat) conds.push(sql`(m.machine_code ILIKE ${searchPat} OR m.machine_name ILIKE ${searchPat})`);
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machines m WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          WITH entry_stats AS (
            SELECT
              wpe.machine_id,
              COALESCE(SUM(wpe.good_qty), 0) AS produced_good_qty,
              COALESCE(SUM(wpe.scrap_qty), 0) AS operator_scrap_qty,
              COALESCE(SUM(wpe.run_minutes), 0)::int AS run_minutes,
              SUM(
                CASE
                  WHEN op.cycle_time_snapshot IS NOT NULL AND op.cycle_time_snapshot > 0 AND wpe.run_minutes > 0 THEN
                    wpe.run_minutes::numeric / (
                      CASE
                        WHEN op.time_unit_snapshot = 'SECONDS' THEN op.cycle_time_snapshot / 60.0
                        WHEN op.time_unit_snapshot = 'HOURS' THEN op.cycle_time_snapshot * 60.0
                        ELSE op.cycle_time_snapshot
                      END
                    )
                  ELSE NULL
                END
              ) AS expected_output_qty
            FROM work_order_production_entries wpe
            JOIN work_order_operations op ON op.id = wpe.operation_id
            WHERE ${dateColFilter(sql`wpe.production_date`, filters.dateFrom, filters.dateTo)}
              AND (${org.organizationId ? sql`wpe.organization_id = ${org.organizationId}` : sql`1 = 1`})
            GROUP BY wpe.machine_id
          ),
          op_qc_stats AS (
            SELECT
              op.assigned_machine_id AS machine_id,
              COALESCE(SUM(op.qc_accepted_qty), 0) AS qc_accepted_qty,
              COALESCE(SUM(op.qc_rework_qty), 0) AS qc_rework_qty,
              COALESCE(SUM(op.qc_rejected_qty), 0) AS qc_rejected_qty,
              COALESCE(SUM(op.qc_held_qty), 0) AS qc_held_qty
            FROM work_order_operations op
            WHERE op.assigned_machine_id IS NOT NULL
              AND (${org.organizationId ? sql`op.organization_id = ${org.organizationId}` : sql`1 = 1`})
            GROUP BY op.assigned_machine_id
          )
          SELECT
            m.id::text AS id,
            m.machine_code AS "machineCode",
            m.machine_name AS "machineName",
            COALESCE(es.run_minutes, 0) AS "runMinutes",
            COALESCE(es.produced_good_qty, 0)::numeric(14,3)::text AS "producedGoodQty",
            COALESCE(es.operator_scrap_qty, 0)::numeric(14,3)::text AS "operatorScrapQty",
            COALESCE(oqs.qc_accepted_qty, 0)::numeric(14,3)::text AS "qcAcceptedQty",
            COALESCE(oqs.qc_rework_qty, 0)::numeric(14,3)::text AS "qcReworkQty",
            COALESCE(oqs.qc_rejected_qty, 0)::numeric(14,3)::text AS "qcRejectedQty",
            COALESCE(oqs.qc_held_qty, 0)::numeric(14,3)::text AS "qcHeldQty",
            CASE
              WHEN es.expected_output_qty IS NOT NULL THEN ROUND(es.expected_output_qty, 3)::text
              ELSE 'UNAVAILABLE'
            END AS "expectedOutputQty",
            CASE
              WHEN es.expected_output_qty IS NOT NULL THEN ROUND(COALESCE(es.produced_good_qty, 0) - es.expected_output_qty, 3)::text
              ELSE 'UNAVAILABLE'
            END AS "varianceQty"
          FROM machines m
          LEFT JOIN entry_stats es ON es.machine_id = m.id
          LEFT JOIN op_qc_stats oqs ON oqs.machine_id = m.id
          WHERE ${whereSql}
          ORDER BY m.machine_code ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'machine_breakdown_history') {
      const conds: SQL[] = [
        sql`mmo.maintenance_type = 'CORRECTIVE'`,
        tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo),
        org.organizationId
          ? sql`(mmo.organization_id IS NULL OR mmo.organization_id = ${org.organizationId})`
          : sql`1 = 1`,
      ];
      if (filters.machineId) conds.push(sql`mmo.machine_id = ${filters.machineId}::uuid`);
      if (filters.status) conds.push(sql`mmo.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(mmo.ticket_number ILIKE ${searchPat} OR m.machine_code ILIKE ${searchPat} OR mmo.title ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM machine_maintenance_orders mmo
          JOIN machines m ON m.id = mmo.machine_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            mmo.id::text AS id,
            mmo.ticket_number AS "ticketNumber",
            m.machine_code AS "machineCode",
            mmo.severity::text AS severity,
            mmo.status::text AS status,
            mmo.title AS title,
            mmo.downtime_minutes AS "downtimeMinutes",
            to_char((mmo.reported_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "reportedAt"
          FROM machine_maintenance_orders mmo
          JOIN machines m ON m.id = mmo.machine_id
          WHERE ${whereSql}
          ORDER BY mmo.reported_at DESC, mmo.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'machine_maintenance_orders') {
      const conds: SQL[] = [
        tsDateFilter(sql`mmo.reported_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.machineId) conds.push(sql`mmo.machine_id = ${filters.machineId}::uuid`);
      if (filters.status) conds.push(sql`mmo.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(mmo.ticket_number ILIKE ${searchPat} OR m.machine_code ILIKE ${searchPat} OR mmo.title ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machine_maintenance_orders mmo JOIN machines m ON m.id = mmo.machine_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            mmo.id::text AS id,
            mmo.ticket_number AS "ticketNumber",
            m.machine_code AS "machineCode",
            mmo.maintenance_type::text AS "maintenanceType",
            mmo.severity::text AS severity,
            mmo.status::text AS status,
            mmo.downtime_minutes AS "downtimeMinutes",
            mmo.due_date::text AS "dueDate",
            to_char((mmo.reported_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "reportedAt"
          FROM machine_maintenance_orders mmo
          JOIN machines m ON m.id = mmo.machine_id
          WHERE ${whereSql}
          ORDER BY mmo.reported_at ${dirSql}, mmo.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'machine_pm_compliance') {
      const conds: SQL[] = [sql`p.is_active = true`];
      if (filters.machineId) conds.push(sql`p.machine_id = ${filters.machineId}::uuid`);
      if (searchPat) {
        conds.push(sql`(p.plan_code ILIKE ${searchPat} OR p.plan_name ILIKE ${searchPat} OR m.machine_code ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM machine_maintenance_plans p JOIN machines m ON m.id = p.machine_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            p.id::text AS id,
            p.plan_code AS "planCode",
            m.machine_code AS "machineCode",
            p.plan_name AS "planName",
            p.recurrence_unit::text AS "recurrenceUnit",
            p.next_due_date::text AS "nextDueDate",
            (SELECT COUNT(*)::int FROM machine_pm_postponements pp WHERE pp.plan_id = p.id) AS "postponementCount",
            CASE
              WHEN p.next_due_date < ${org.todayIso}::date THEN 'OVERDUE'
              WHEN p.next_due_date <= (${org.todayIso}::date + (p.lead_time_days || ' days')::interval)::date THEN 'DUE_SOON'
              ELSE 'ON_SCHEDULE'
            END AS "dueState"
          FROM machine_maintenance_plans p
          JOIN machines m ON m.id = p.machine_id
          WHERE ${whereSql}
          ORDER BY p.next_due_date ${dirSql}, p.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'procurement_vendor_register') {
      const conds: SQL[] = [sql`1 = 1`];
      if (filters.vendorId) conds.push(sql`v.id = ${filters.vendorId}::uuid`);
      if (filters.status) conds.push(sql`v.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(v.vendor_code ILIKE ${searchPat} OR v.display_name ILIKE ${searchPat} OR vc.name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM vendors v JOIN vendor_categories vc ON vc.id = v.category_id WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            v.id::text AS id,
            v.vendor_code AS "vendorCode",
            v.display_name AS "displayName",
            vc.name AS "categoryName",
            v.vendor_type::text AS "vendorType",
            v.status::text AS status,
            COALESCE(v.msme_category::text, 'NONE') AS "msmeCategory",
            v.credit_period_days AS "creditPeriodDays",
            (SELECT COUNT(*)::int FROM raw_material_suppliers rms WHERE rms.vendor_id = v.id AND rms.is_active = true) AS "linkedMaterials"
          FROM vendors v
          JOIN vendor_categories vc ON vc.id = v.category_id
          WHERE ${whereSql}
          ORDER BY v.vendor_code ${dirSql}, v.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'procurement_raw_material_suppliers') {
      const conds: SQL[] = [sql`1 = 1`];
      if (filters.vendorId) conds.push(sql`rms.vendor_id = ${filters.vendorId}::uuid`);
      if (filters.status) conds.push(sql`rms.match_status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(rm.material_grade ILIKE ${searchPat} OR COALESCE(v.display_name, rms.raw_supplier_text, '') ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM raw_material_suppliers rms
          JOIN raw_materials rm ON rm.id = rms.raw_material_id
          LEFT JOIN vendors v ON v.id = rms.vendor_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            rms.id::text AS id,
            rms.raw_material_id::text AS "rawMaterialId",
            rm.material_grade AS "materialGrade",
            COALESCE(sz.size_label, 'All Sizes') AS "sizeLabel",
            COALESCE(v.display_name, rms.raw_supplier_text, '—') AS "supplierDisplay",
            rms.match_status::text AS "matchStatus",
            rms.is_active AS "isActive"
          FROM raw_material_suppliers rms
          JOIN raw_materials rm ON rm.id = rms.raw_material_id
          LEFT JOIN raw_material_sizes sz ON sz.id = rms.raw_material_size_id
          LEFT JOIN vendors v ON v.id = rms.vendor_id
          WHERE ${whereSql}
          ORDER BY rm.material_grade ${dirSql}, rms.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'procurement_parts_bom_coverage') {
      const conds: SQL[] = [sql`p.is_active = true`];
      if (searchPat) {
        conds.push(sql`(p.part_number ILIKE ${searchPat} OR p.part_description ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`SELECT COUNT(*)::text AS total FROM parts p WHERE ${whereSql}`),
        db().execute<ReportTableRow>(sql`
          SELECT
            p.id::text AS id,
            p.part_number AS "partNumber",
            p.part_description AS "partDescription",
            p.item_type::text AS "itemType",
            COALESCE(rm.material_grade, '—') AS "materialGrade",
            COALESCE(bh.bom_number, '—') AS "bomNumber",
            CASE WHEN bh.active_revision_id IS NOT NULL THEN 'ACTIVE_BOM' ELSE 'NO_ACTIVE_BOM' END AS "hasActiveBom"
          FROM parts p
          LEFT JOIN raw_materials rm ON rm.id = p.raw_material_id
          LEFT JOIN bom_headers bh ON bh.parent_part_id = p.id AND bh.is_active = true
          WHERE ${whereSql}
          ORDER BY p.part_number ${dirSql}, p.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'people_shift_coverage') {
      const conds: SQL[] = [sql`1 = 1`];
      if (filters.shiftDefinitionId) conds.push(sql`esa.shift_definition_id = ${filters.shiftDefinitionId}::uuid`);
      if (filters.status) conds.push(sql`esa.status::text = ${filters.status}`);
      if (filters.dateFrom) {
        conds.push(sql`(esa.effective_to IS NULL OR esa.effective_to >= ${filters.dateFrom}::date)`);
      }
      if (filters.dateTo) {
        conds.push(sql`esa.effective_from <= ${filters.dateTo}::date`);
      }
      if (searchPat) {
        conds.push(sql`(ep.employee_code ILIKE ${searchPat} OR ep.first_name ILIKE ${searchPat} OR ep.last_name ILIKE ${searchPat} OR sd.shift_code ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM employee_shift_assignments esa
          JOIN employee_profiles ep ON ep.id = esa.employee_id
          JOIN shift_definitions sd ON sd.id = esa.shift_definition_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            esa.id::text AS id,
            ep.employee_code AS "employeeCode",
            (ep.first_name || ' ' || ep.last_name) AS "employeeName",
            COALESCE(ep.department, '—') AS department,
            sd.shift_code AS "shiftCode",
            sd.shift_name AS "shiftName",
            sc.calendar_code AS "calendarCode",
            esa.status::text AS status,
            esa.effective_from::text AS "effectiveFrom"
          FROM employee_shift_assignments esa
          JOIN employee_profiles ep ON ep.id = esa.employee_id
          JOIN shift_definitions sd ON sd.id = esa.shift_definition_id
          JOIN shift_calendars sc ON sc.id = esa.calendar_id
          WHERE ${whereSql}
          ORDER BY ep.employee_code ${dirSql}, esa.effective_from DESC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'people_skill_matrix') {
      const conds: SQL[] = [sql`es.status <> 'SUPERSEDED'`];
      if (filters.status) conds.push(sql`es.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(sql`(ep.employee_code ILIKE ${searchPat} OR ep.first_name ILIKE ${searchPat} OR sk.skill_code ILIKE ${searchPat} OR sk.skill_name ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM employee_skills es
          JOIN employee_profiles ep ON ep.id = es.employee_id
          JOIN skill_definitions sk ON sk.id = es.skill_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            es.id::text AS id,
            ep.employee_code AS "employeeCode",
            (ep.first_name || ' ' || ep.last_name) AS "employeeName",
            COALESCE(ep.department, '—') AS department,
            sk.skill_code AS "skillCode",
            sk.skill_name AS "skillName",
            (lvl.level_code || ' — ' || lvl.level_name) AS "proficiencyLevel",
            CASE
              WHEN es.status = 'VERIFIED' AND es.expiry_date IS NOT NULL AND es.expiry_date < ${org.todayIso}::date
              THEN 'EXPIRED'
              ELSE es.status::text
            END AS "effectiveStatus",
            es.expiry_date::text AS "expiryDate"
          FROM employee_skills es
          JOIN employee_profiles ep ON ep.id = es.employee_id
          JOIN skill_definitions sk ON sk.id = es.skill_id
          JOIN skill_proficiency_levels lvl ON lvl.id = es.proficiency_level_id
          WHERE ${whereSql}
          ORDER BY ep.employee_code ${dirSql}, sk.skill_code ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'production_work_order_register') {
      const orgFilterWo = org.organizationId
        ? sql`pwo.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterWo,
        tsDateFilter(sql`pwo.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`pwo.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(
          sql`(pwo.work_order_number ILIKE ${searchPat} OR pwo.part_number_snapshot ILIKE ${searchPat} OR COALESCE(pwo.sales_order_number_snapshot, '') ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total FROM production_work_orders pwo WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            pwo.id::text AS id,
            pwo.work_order_number AS "workOrderNumber",
            pwo.part_number_snapshot AS "partNumber",
            COALESCE(pwo.sales_order_number_snapshot, 'Stock / Internal') AS "salesOrderNumber",
            (pwo.routing_code_snapshot || ' v' || pwo.routing_revision_number_snapshot) AS "routingCode",
            pwo.planned_qty::float AS "plannedQty",
            pwo.completed_good_qty::float AS "completedGoodQty",
            pwo.rework_qty::float AS "reworkQty",
            pwo.scrap_qty::float AS "scrapQty",
            pwo.status::text AS status,
            to_char((pwo.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM production_work_orders pwo
          WHERE ${whereSql}
          ORDER BY pwo.created_at ${dirSql}, pwo.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'production_shop_floor_entries') {
      const orgFilterEnt = org.organizationId
        ? sql`pe.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterEnt,
        dateColFilter(sql`pe.production_date`, filters.dateFrom, filters.dateTo),
      ];
      if (filters.machineId) conds.push(sql`pe.machine_id = ${filters.machineId}::uuid`);
      if (searchPat) {
        conds.push(
          sql`(pe.entry_number ILIKE ${searchPat} OR pwo.work_order_number ILIKE ${searchPat} OR wop.operation_code ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM work_order_production_entries pe
          INNER JOIN production_work_orders pwo ON pwo.id = pe.work_order_id
          INNER JOIN work_order_operations wop ON wop.id = pe.operation_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            pe.id::text AS id,
            pe.work_order_id::text AS "workOrderId",
            pe.entry_number AS "entryNumber",
            pwo.work_order_number AS "workOrderNumber",
            wop.operation_code AS "operationCode",
            COALESCE(m.machine_code, 'Unassigned') AS "machineCode",
            COALESCE(pe.shift_code_snapshot, '—') AS "shiftCode",
            pe.good_qty::float AS "goodQty",
            pe.scrap_qty::float AS "scrapQty",
            pe.run_minutes AS "runMinutes",
            pe.downtime_minutes AS "downtimeMinutes",
            to_char(pe.production_date, 'YYYY-MM-DD') AS "productionDate"
          FROM work_order_production_entries pe
          INNER JOIN production_work_orders pwo ON pwo.id = pe.work_order_id
          INNER JOIN work_order_operations wop ON wop.id = pe.operation_id
          LEFT JOIN machines m ON m.id = pe.machine_id
          WHERE ${whereSql}
          ORDER BY pe.recorded_at ${dirSql}, pe.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }

    if (reportKey === 'quality_inspection_register') {
      const orgFilterQi = org.organizationId
        ? sql`qi.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterQi,
        tsDateFilter(sql`qi.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`qi.status::text = ${filters.status}`);
      if (filters.vendorId) conds.push(sql`qi.vendor_id = ${filters.vendorId}::uuid`);
      if (searchPat) {
        conds.push(
          sql`(qi.inspection_number ILIKE ${searchPat} OR COALESCE(wo.work_order_number, '') ILIKE ${searchPat} OR COALESCE(qi.lot_number, '') ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM quality_inspections qi
          LEFT JOIN qc_production_work_orders wo ON wo.id = qi.work_order_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            qi.id::text AS id,
            qi.inspection_number AS "inspectionNumber",
            qi.checkpoint_type::text AS "checkpointType",
            COALESCE(wo.work_order_number, 'Standalone') AS "workOrderNumber",
            COALESCE(v.display_name, 'In-House') AS "vendorName",
            qi.inspected_qty::float AS "inspectedQty",
            qi.accepted_qty::float AS "acceptedQty",
            qi.rework_qty::float AS "reworkQty",
            qi.rejected_qty::float AS "rejectedQty",
            qi.status::text AS status,
            to_char((qi.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM quality_inspections qi
          LEFT JOIN qc_production_work_orders wo ON wo.id = qi.work_order_id
          LEFT JOIN vendors v ON v.id = qi.vendor_id
          WHERE ${whereSql}
          ORDER BY qi.created_at ${dirSql}, qi.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'quality_rejection_register') {
      const orgFilterRej = org.organizationId
        ? sql`qr.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterRej,
        tsDateFilter(sql`qr.recorded_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`qr.source_type::text = ${filters.status}`);
      if (filters.vendorId) conds.push(sql`qr.vendor_id = ${filters.vendorId}::uuid`);
      if (searchPat) {
        conds.push(
          sql`(qr.reason_code ILIKE ${searchPat} OR qr.reason_description ILIKE ${searchPat} OR COALESCE(wo.work_order_number, '') ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM quality_rejections qr
          LEFT JOIN qc_production_work_orders wo ON wo.id = qr.work_order_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            qr.id::text AS id,
            qr.source_type::text AS "sourceType",
            COALESCE(v.display_name, 'In-House') AS "vendorName",
            COALESCE(wo.work_order_number, '—') AS "workOrderNumber",
            qr.reason_code AS "reasonCode",
            qr.disposition::text AS disposition,
            qr.rejected_qty::float AS "rejectedQty",
            to_char((qr.recorded_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "recordedAt"
          FROM quality_rejections qr
          LEFT JOIN qc_production_work_orders wo ON wo.id = qr.work_order_id
          LEFT JOIN vendors v ON v.id = qr.vendor_id
          WHERE ${whereSql}
          ORDER BY qr.recorded_at ${dirSql}, qr.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'quality_rework_register') {
      const orgFilterRw = org.organizationId
        ? sql`rw.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterRw,
        tsDateFilter(sql`rw.created_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`rw.status::text = ${filters.status}`);
      if (searchPat) {
        conds.push(
          sql`(rw.rework_number ILIKE ${searchPat} OR COALESCE(wo.work_order_number, '') ILIKE ${searchPat})`,
        );
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`
          SELECT COUNT(*)::text AS total
          FROM quality_rework_orders rw
          LEFT JOIN qc_production_work_orders wo ON wo.id = rw.work_order_id
          WHERE ${whereSql}
        `),
        db().execute<ReportTableRow>(sql`
          SELECT
            rw.id::text AS id,
            rw.rework_number AS "reworkNumber",
            wo.work_order_number AS "workOrderNumber",
            rw.rework_qty::float AS "reworkQty",
            rw.completed_rework_qty::float AS "completedReworkQty",
            rw.scrap_during_rework_qty::float AS "scrapDuringReworkQty",
            rw.status::text AS status,
            to_char((rw.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
          FROM quality_rework_orders rw
          JOIN qc_production_work_orders wo ON wo.id = rw.work_order_id
          WHERE ${whereSql}
          ORDER BY rw.created_at ${dirSql}, rw.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    if (reportKey === 'quality_ncr_register') {
      const orgFilterNcr = org.organizationId
        ? sql`ncr.organization_id = ${org.organizationId}`
        : sql`1 = 1`;
      const conds: SQL[] = [
        orgFilterNcr,
        tsDateFilter(sql`ncr.raised_at`, org.timezone, filters.dateFrom, filters.dateTo),
      ];
      if (filters.status) conds.push(sql`ncr.status::text = ${filters.status}`);
      if (filters.vendorId) conds.push(sql`ncr.vendor_id = ${filters.vendorId}::uuid`);
      if (searchPat) {
        conds.push(sql`(ncr.ncr_number ILIKE ${searchPat} OR ncr.title ILIKE ${searchPat})`);
      }
      const whereSql = sql.join(conds, sql` AND `);

      const [cntRes, rowsRes] = await Promise.all([
        db().execute<{ total: string }>(sql`SELECT COUNT(*)::text AS total FROM quality_ncrs ncr WHERE ${whereSql}`),
        db().execute<ReportTableRow>(sql`
          SELECT
            ncr.id::text AS id,
            ncr.ncr_number AS "ncrNumber",
            ncr.title,
            ncr.severity::text AS severity,
            COALESCE(ncr.fishbone_category::text, 'Pending') AS "fishboneCategory",
            ncr.affected_qty::float AS "affectedQty",
            ncr.status::text AS status,
            to_char((ncr.raised_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "raisedAt"
          FROM quality_ncrs ncr
          WHERE ${whereSql}
          ORDER BY ncr.raised_at ${dirSql}, ncr.id ASC
          LIMIT ${limit} OFFSET ${offset}
        `),
      ]);
      return {
        organizationName: org.organizationName,
        rows: rowsRes.rows,
        meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
      };
    }


    // people_employee_directory (requires employees.profiles.read / admin.employees.view)
    const conds: SQL[] = [sql`1 = 1`];
    if (filters.status) conds.push(sql`ep.employment_status::text = ${filters.status}`);
    if (searchPat) {
      conds.push(sql`(ep.employee_code ILIKE ${searchPat} OR ep.first_name ILIKE ${searchPat} OR ep.last_name ILIKE ${searchPat} OR COALESCE(ep.department, '') ILIKE ${searchPat})`);
    }
    const whereSql = sql.join(conds, sql` AND `);

    const [cntRes, rowsRes] = await Promise.all([
      db().execute<{ total: string }>(sql`SELECT COUNT(*)::text AS total FROM employee_profiles ep WHERE ${whereSql}`),
      db().execute<ReportTableRow>(sql`
        SELECT
          ep.id::text AS id,
          ep.employee_code AS "employeeCode",
          (ep.first_name || ' ' || ep.last_name) AS "fullName",
          COALESCE(ep.department, '—') AS department,
          COALESCE(ep.designation, '—') AS designation,
          ep.employment_status::text AS "employmentStatus",
          to_char((ep.joined_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "joinedAt"
        FROM employee_profiles ep
        WHERE ${whereSql}
        ORDER BY ep.employee_code ${dirSql}, ep.id ASC
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return {
      organizationName: org.organizationName,
      rows: rowsRes.rows,
      meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
    };
  }

  async function loadFilterOptions(
    perms: ResolvedReportActorPermissions,
  ): Promise<ReportFilterOptionsResponse> {
    const [customersRes, vendorsRes, machinesRes, shiftsRes, usersRes] = await Promise.all([
      perms.canReadCustomers || perms.canReadSalesOrders || perms.canReadQuotations
        ? db().execute<{ id: string; label: string }>(sql`
            SELECT id::text AS id, (customer_code || ' — ' || name) AS label
            FROM customers
            WHERE is_active = true
            ORDER BY name ASC
            LIMIT 200
          `)
        : Promise.resolve({ rows: [] }),
      perms.canReadVendors
        ? db().execute<{ id: string; label: string }>(sql`
            SELECT id::text AS id, (vendor_code || ' — ' || display_name) AS label
            FROM vendors
            WHERE status = 'ACTIVE'
            ORDER BY display_name ASC
            LIMIT 200
          `)
        : Promise.resolve({ rows: [] }),
      perms.canReadMachines || perms.canReadMaintenance
        ? db().execute<{ id: string; label: string }>(sql`
            SELECT id::text AS id, (machine_code || ' — ' || machine_name) AS label
            FROM machines
            WHERE is_active = true
            ORDER BY machine_code ASC
            LIMIT 200
          `)
        : Promise.resolve({ rows: [] }),
      perms.canReadShifts || perms.canReadShiftAssignments
        ? db().execute<{ id: string; label: string }>(sql`
            SELECT id::text AS id, (shift_code || ' — ' || shift_name) AS label
            FROM shift_definitions
            WHERE is_active = true
            ORDER BY shift_code ASC
            LIMIT 100
          `)
        : Promise.resolve({ rows: [] }),
      perms.canReadEnquiries || perms.canReadRfqs || perms.canReadCosting || perms.canReadEngineering
        ? db().execute<{ id: string; label: string }>(sql`
            SELECT id::text AS id, COALESCE(email, id::text) AS label
            FROM users
            WHERE status = 'ACTIVE'
            ORDER BY email ASC
            LIMIT 200
          `)
        : Promise.resolve({ rows: [] }),
    ]);

    return {
      customers: customersRes.rows,
      vendors: vendorsRes.rows,
      machines: machinesRes.rows,
      shifts: shiftsRes.rows,
      users: usersRes.rows,
    };
  }

  return {
    resolveOrganizationContext,
    getExecutiveAggregates,
    getCategorySummaryData,
    queryReportRows,
    loadFilterOptions,
  };
}

export const reportsRepository = createReportsRepository();
export type ReportsRepositoryContract = ReturnType<typeof createReportsRepository>;
