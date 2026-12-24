import { sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import type { ResolvedReportActorPermissions } from './reports.authz.js';
import type {
  ActiveReportKey,
  ReportDistributionSlice,
  ReportFilterInput,
  ReportTableRow,
  ReportTrendPoint,
} from './reports.types.js';

export interface InventoryReportOrgContext {
  organizationId: string | null;
  organizationName: string;
  timezone: string;
  todayIso: string;
}

function toNumber(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toMeta(page: number, limit: number, total: number): PaginationMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

function tsDateFilter(colSql: SQL, orgTz: string, dateFrom?: string, dateTo?: string): SQL {
  const parts: SQL[] = [sql`1 = 1`];
  if (dateFrom) parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date >= ${dateFrom}::date`);
  if (dateTo) parts.push(sql`(${colSql} AT TIME ZONE ${orgTz})::date <= ${dateTo}::date`);
  return sql.join(parts, sql` AND `);
}

function toDistribution(
  rows: Array<{ key: string; label: string; count: number; amountInr?: number }>,
): ReportDistributionSlice[] {
  const total = rows.reduce((acc, r) => acc + r.count, 0);
  return rows.map((r) => ({
    ...r,
    percentage: total > 0 ? Math.round((r.count / total) * 1000) / 10 : 0,
  }));
}

export const INVENTORY_REPORT_KEYS = new Set<string>([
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
]);

export async function getInventoryCategorySummaryData(
  exec: DbExecutor,
  org: InventoryReportOrgContext,
  perms: ResolvedReportActorPermissions,
  filters: ReportFilterInput,
) {
  const orgCond = org.organizationId ? sql`l.organization_id = ${org.organizationId}` : sql`1 = 1`;
  const orgCondCfg = org.organizationId ? sql`c.organization_id = ${org.organizationId}` : sql`1 = 1`;
  const orgCondLedger = org.organizationId
    ? sql`sl.organization_id = ${org.organizationId}`
    : sql`1 = 1`;
  const canVal = perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read');

  const [statusDist, trendRes, totalsRes] = await Promise.all([
    exec.execute<{ key: string; label: string; count: string }>(sql`
      SELECT l.quality_status::text AS key, l.quality_status::text AS label, COUNT(*)::text AS count
      FROM inventory_lots l
      WHERE ${orgCond}
        AND (l.available_qty + l.reserved_qty + l.quarantined_qty) > 0
      GROUP BY 1, 2
      ORDER BY COUNT(*) DESC
    `),
    exec.execute<{ period: string; cnt: string }>(sql`
      SELECT
        to_char(date_trunc('month', sl.occurred_at AT TIME ZONE ${org.timezone}), 'YYYY-MM') AS period,
        COUNT(*)::text AS cnt
      FROM inventory_stock_ledger sl
      WHERE ${orgCondLedger}
        AND ${tsDateFilter(sql`sl.occurred_at`, org.timezone, filters.dateFrom, filters.dateTo)}
      GROUP BY 1
      ORDER BY 1 ASC
      LIMIT 24
    `),
    exec.execute<{
      configured_items: string;
      available_qty: string;
      reserved_qty: string;
      quarantined_qty: string;
      expired_on_hand_qty: string;
      total_valuation_inr: string;
    }>(sql`
      SELECT
        (SELECT COUNT(*)::text FROM inventory_item_configs c WHERE ${orgCondCfg} AND c.is_active = true) AS configured_items,
        COALESCE(SUM(l.available_qty), 0)::text AS available_qty,
        COALESCE(SUM(l.reserved_qty), 0)::text AS reserved_qty,
        COALESCE(SUM(l.quarantined_qty), 0)::text AS quarantined_qty,
        COALESCE(SUM(CASE WHEN (l.has_expiry_hold = true OR (l.expiry_date IS NOT NULL AND l.expiry_date < ${org.todayIso}::date))
          THEN (l.available_qty + l.reserved_qty + l.quarantined_qty) ELSE 0 END), 0)::text AS expired_on_hand_qty,
        ${canVal ? sql`COALESCE(SUM((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr), 0)::text` : sql`'0'`} AS total_valuation_inr
      FROM inventory_lots l
      WHERE ${orgCond}
    `),
  ]);

  const trendSeries: ReportTrendPoint[] = trendRes.rows.map((r) => ({
    period: r.period,
    label: r.period,
    count: toNumber(r.cnt),
  }));

  return {
    org,
    totals: totalsRes.rows[0]!,
    charts: [
      {
        chartKey: 'inventory_lot_status_dist',
        title: 'Active Lot Quality & Hold Distribution',
        subtitle: 'Physical lots with remaining stock grouped by QC/expiry state',
        chartType: 'distribution' as const,
        series: toDistribution(
          statusDist.rows.map((r) => ({ key: r.key, label: r.label, count: toNumber(r.count) })),
        ),
      },
      {
        chartKey: 'inventory_ledger_activity_trend',
        title: 'Monthly Stock Ledger Transactions',
        subtitle: 'Immutable receipt, issue, reservation, return, and adjustment movements',
        chartType: 'trend' as const,
        series: trendSeries,
      },
    ],
  };
}

export async function queryInventoryReportRows(
  exec: DbExecutor,
  org: InventoryReportOrgContext,
  perms: ResolvedReportActorPermissions,
  reportKey: ActiveReportKey,
  filters: ReportFilterInput,
  limitOverride?: number,
): Promise<{ organizationName: string; rows: ReportTableRow[]; meta: PaginationMeta }> {
  const limit = limitOverride ?? filters.limit;
  const offset = limitOverride ? 0 : (filters.page - 1) * limit;
  const dirSql = filters.sortDir === 'asc' ? sql`ASC` : sql`DESC`;
  const searchPat = filters.search ? `%${filters.search.replace(/[%_\\]/g, '\\$&')}%` : null;
  const orgId = org.organizationId;
  const orgLot = orgId ? sql`l.organization_id = ${orgId}` : sql`1 = 1`;
  const orgCfg = orgId ? sql`c.organization_id = ${orgId}` : sql`1 = 1`;
  const canVal = perms.isSuperAdmin || perms.permissionSet.has('inventory.valuation.read');

  if (reportKey === 'inventory_stock_on_hand' || reportKey === 'inventory_stock_by_item' || reportKey === 'inventory_bucket_breakdown' || reportKey === 'inventory_fifo_valuation') {
    const conds: SQL[] = [orgCfg];
    if (filters.status) {
      conds.push(filters.status.toUpperCase() === 'ACTIVE' ? sql`c.is_active = true` : sql`c.is_active = false`);
    }
    if (searchPat) {
      conds.push(sql`(c.item_key ILIKE ${searchPat} OR COALESCE(p.part_number,'') ILIKE ${searchPat} OR COALESCE(p.part_description,'') ILIKE ${searchPat} OR COALESCE(rm.material_grade,'') ILIKE ${searchPat} OR COALESCE(rms.size_label,'') ILIKE ${searchPat})`);
    }
    const whereSql = sql.join(conds, sql` AND `);

    const itemOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'itemCode':
          return sql`COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) ${dirSql}, c.id ASC`;
        case 'availableQty':
          return sql`COALESCE(SUM(l.available_qty), 0) ${dirSql}, c.id ASC`;
        case 'reservedQty':
          return sql`COALESCE(SUM(l.reserved_qty), 0) ${dirSql}, c.id ASC`;
        case 'quarantinedQty':
          return sql`COALESCE(SUM(l.quarantined_qty), 0) ${dirSql}, c.id ASC`;
        case 'valuationInr':
          return canVal
            ? sql`COALESCE(SUM((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr), 0) ${dirSql}, c.id ASC`
            : sql`COALESCE(SUM(l.available_qty + l.reserved_qty + l.quarantined_qty), 0) ${dirSql}, c.id ASC`;
        default:
          return sql`COALESCE(SUM(l.available_qty + l.reserved_qty + l.quarantined_qty), 0) ${dirSql}, c.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_item_configs c
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          c.id::text AS id,
          COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) AS "itemCode",
          COALESCE(p.part_description, rm.material_grade || ' — ' || rms.size_label, c.item_key) AS "itemName",
          c.item_kind::text AS "itemKind",
          c.base_uom AS "baseUom",
          COALESCE(SUM(l.available_qty), 0)::float AS "availableQty",
          COALESCE(SUM(l.reserved_qty), 0)::float AS "reservedQty",
          COALESCE(SUM(l.quarantined_qty), 0)::float AS "quarantinedQty",
          COALESCE(SUM(l.available_qty + l.reserved_qty + l.quarantined_qty), 0)::float AS "onHandQty",
          COUNT(l.id) FILTER (WHERE (l.available_qty + l.reserved_qty + l.quarantined_qty) > 0)::int AS "activeLots",
          ${canVal ? sql`COALESCE(SUM((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr), 0)::float` : sql`NULL::float`} AS "valuationInr",
          CASE WHEN c.is_active THEN 'ACTIVE' ELSE 'INACTIVE' END AS status
        FROM inventory_item_configs c
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        LEFT JOIN inventory_lots l ON l.item_config_id = c.id AND l.organization_id = c.organization_id
        WHERE ${whereSql}
        GROUP BY c.id, p.part_number, p.part_description, rm.material_grade, rms.size_label
        ORDER BY ${itemOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);

    return {
      organizationName: org.organizationName,
      rows: rowsRes.rows,
      meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
    };
  }

  if (reportKey === 'inventory_stock_by_lot' || reportKey === 'inventory_expiry_near_expiry' || reportKey === 'inventory_qc_quarantine_rejection') {
    const conds: SQL[] = [orgLot];
    if (reportKey === 'inventory_expiry_near_expiry') {
      conds.push(sql`l.expiry_date IS NOT NULL AND (l.available_qty + l.reserved_qty + l.quarantined_qty) > 0 AND (l.has_expiry_hold = true OR l.expiry_date <= (${org.todayIso}::date + INTERVAL '30 days')::date)`);
    }
    if (reportKey === 'inventory_qc_quarantine_rejection') {
      conds.push(sql`(l.quality_status IN ('PENDING_QC', 'PARTIALLY_ACCEPTED', 'QUARANTINED', 'REJECTED') OR l.quarantined_qty > 0 OR l.rejected_qty > 0)`);
    }
    if (filters.status) conds.push(sql`l.quality_status::text = ${filters.status}`);
    if (filters.vendorId) conds.push(sql`l.vendor_id = ${filters.vendorId}::uuid`);
    if (searchPat) {
      conds.push(sql`(l.lot_number ILIKE ${searchPat} OR COALESCE(l.heat_number,'') ILIKE ${searchPat} OR COALESCE(l.supplier_batch_number,'') ILIKE ${searchPat} OR c.item_key ILIKE ${searchPat} OR COALESCE(p.part_number,'') ILIKE ${searchPat} OR COALESCE(rm.material_grade,'') ILIKE ${searchPat} OR COALESCE(rms.size_label,'') ILIKE ${searchPat})`);
    }
    const whereSql = sql.join(conds, sql` AND `);

    const lotOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'lotNumber':
          return sql`l.lot_number ${dirSql}, l.id ASC`;
        case 'onHandQty':
          return sql`(l.available_qty + l.reserved_qty + l.quarantined_qty) ${dirSql}, l.id ASC`;
        case 'availableQty':
          return sql`l.available_qty ${dirSql}, l.id ASC`;
        case 'expiryDate':
          return sql`l.expiry_date ${dirSql} NULLS LAST, l.id ASC`;
        case 'valuationInr':
          return canVal
            ? sql`((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr) ${dirSql}, l.id ASC`
            : sql`l.received_at ${dirSql}, l.id ASC`;
        default:
          return reportKey === 'inventory_expiry_near_expiry'
            ? sql`l.expiry_date ASC NULLS LAST, l.id ASC`
            : sql`l.received_at ${dirSql}, l.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_lots l
        JOIN inventory_item_configs c ON c.id = l.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          l.id::text AS id,
          l.lot_number AS "lotNumber",
          COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) AS "itemCode",
          l.stock_stage::text AS "stockStage",
          l.quality_status::text AS status,
          l.uom,
          l.available_qty::float AS "availableQty",
          l.reserved_qty::float AS "reservedQty",
          l.quarantined_qty::float AS "quarantinedQty",
          l.rejected_qty::float AS "rejectedQty",
          (l.available_qty + l.reserved_qty + l.quarantined_qty)::float AS "onHandQty",
          ${canVal ? sql`((l.available_qty + l.reserved_qty + l.quarantined_qty) * l.unit_cost_inr)::float` : sql`NULL::float`} AS "valuationInr",
          COALESCE(to_char(l.expiry_date, 'YYYY-MM-DD'), '—') AS "expiryDate",
          to_char((l.received_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "receivedDate"
        FROM inventory_lots l
        JOIN inventory_item_configs c ON c.id = l.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        WHERE ${whereSql}
        ORDER BY ${lotOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);

    return {
      organizationName: org.organizationName,
      rows: rowsRes.rows,
      meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
    };
  }

  if (reportKey === 'inventory_receipt_register') {
    const orgR = orgId ? sql`r.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgR, tsDateFilter(sql`r.received_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (filters.status) conds.push(sql`r.status::text = ${filters.status}`);
    if (filters.vendorId) conds.push(sql`r.vendor_id = ${filters.vendorId}::uuid`);
    if (searchPat) conds.push(sql`(r.receipt_number ILIKE ${searchPat} OR COALESCE(r.source_reference,'') ILIKE ${searchPat} OR COALESCE(v.display_name,'') ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const rcptOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'receiptNumber':
          return sql`r.receipt_number ${dirSql}, r.id ASC`;
        case 'receivedQty':
          return sql`COALESCE(SUM(rl.base_qty), 0) ${dirSql}, r.id ASC`;
        case 'totalCostInr':
          return canVal ? sql`COALESCE(SUM(rl.extended_cost_inr), 0) ${dirSql}, r.id ASC` : sql`r.received_at ${dirSql}, r.id ASC`;
        default:
          return sql`r.received_at ${dirSql}, r.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_receipts r
        LEFT JOIN vendors v ON v.id = r.vendor_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          r.id::text AS id,
          r.receipt_number AS "receiptNumber",
          r.receipt_type::text AS "receiptType",
          r.status::text AS status,
          COALESCE(v.display_name, '—') AS "vendorName",
          COUNT(rl.id)::int AS "lineCount",
          COALESCE(SUM(rl.base_qty), 0)::float AS "receivedQty",
          ${canVal ? sql`COALESCE(SUM(rl.extended_cost_inr), 0)::float` : sql`NULL::float`} AS "totalCostInr",
          to_char((r.received_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "receivedAt"
        FROM inventory_receipts r
        LEFT JOIN vendors v ON v.id = r.vendor_id
        LEFT JOIN inventory_receipt_lines rl ON rl.receipt_id = r.id
        WHERE ${whereSql}
        GROUP BY r.id, v.display_name
        ORDER BY ${rcptOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  if (reportKey === 'inventory_issue_register' || reportKey === 'inventory_production_consumption') {
    const orgI = orgId ? sql`i.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgI, tsDateFilter(sql`i.issued_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (reportKey === 'inventory_production_consumption') {
      conds.push(sql`i.work_order_id IS NOT NULL`);
    }
    if (filters.status) conds.push(sql`i.status::text = ${filters.status}`);
    if (searchPat) conds.push(sql`(i.issue_number ILIKE ${searchPat} OR i.reason ILIKE ${searchPat} OR COALESCE(pwo.work_order_number,'') ILIKE ${searchPat} OR COALESCE(p.part_number,'') ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const issOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'issueNumber':
          return sql`i.issue_number ${dirSql}, i.id ASC`;
        case 'issuedQty':
          return sql`i.issued_qty ${dirSql}, i.id ASC`;
        case 'netConsumedQty':
          return sql`(i.issued_qty - i.reversed_qty - COALESCE((SELECT SUM(rt.returned_qty - rt.reversed_qty) FROM inventory_returns rt WHERE rt.issue_id = i.id AND rt.organization_id = i.organization_id), 0)) ${dirSql}, i.id ASC`;
        case 'totalCostInr':
          return canVal ? sql`i.total_cost_inr ${dirSql}, i.id ASC` : sql`i.issued_at ${dirSql}, i.id ASC`;
        default:
          return sql`i.issued_at ${dirSql}, i.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_issues i
        JOIN inventory_item_configs c ON c.id = i.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN production_work_orders pwo ON pwo.id = i.work_order_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          i.id::text AS id,
          i.issue_number AS "issueNumber",
          i.issue_type::text AS "issueType",
          COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) AS "itemCode",
          COALESCE(pwo.work_order_number, '—') AS "workOrderNumber",
          i.uom,
          i.issued_qty::float AS "issuedQty",
          (i.issued_qty - i.reversed_qty - COALESCE((
            SELECT SUM(rt.returned_qty - rt.reversed_qty)
            FROM inventory_returns rt
            WHERE rt.issue_id = i.id
              AND rt.organization_id = i.organization_id
          ), 0))::float AS "netConsumedQty",
          ${canVal ? sql`i.total_cost_inr::float` : sql`NULL::float`} AS "totalCostInr",
          i.status::text AS status,
          to_char((i.issued_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "issuedAt"
        FROM inventory_issues i
        JOIN inventory_item_configs c ON c.id = i.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        LEFT JOIN production_work_orders pwo ON pwo.id = i.work_order_id
        WHERE ${whereSql}
        ORDER BY ${issOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  if (reportKey === 'inventory_reservation_register') {
    const orgR = orgId ? sql`r.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgR, tsDateFilter(sql`r.created_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (filters.status) conds.push(sql`r.status::text = ${filters.status}`);
    if (searchPat) conds.push(sql`(r.reservation_number ILIKE ${searchPat} OR COALESCE(r.source_reference,'') ILIKE ${searchPat} OR COALESCE(p.part_number,'') ILIKE ${searchPat} OR COALESCE(rm.material_grade,'') ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const resOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'reservationNumber':
          return sql`r.reservation_number ${dirSql}, r.id ASC`;
        case 'reservedQty':
          return sql`r.reserved_qty ${dirSql}, r.id ASC`;
        case 'remainingQty':
          return sql`(r.reserved_qty - r.consumed_qty - r.released_qty) ${dirSql}, r.id ASC`;
        default:
          return sql`r.created_at ${dirSql}, r.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_reservations r
        JOIN inventory_item_configs c ON c.id = r.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          r.id::text AS id,
          r.reservation_number AS "reservationNumber",
          r.source_type::text AS "sourceType",
          COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) AS "itemCode",
          r.uom,
          r.reserved_qty::float AS "reservedQty",
          r.consumed_qty::float AS "consumedQty",
          (r.reserved_qty - r.consumed_qty - r.released_qty)::float AS "remainingQty",
          r.status::text AS status,
          to_char((r.created_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "createdAt"
        FROM inventory_reservations r
        JOIN inventory_item_configs c ON c.id = r.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        WHERE ${whereSql}
        ORDER BY ${resOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  if (reportKey === 'inventory_production_returns') {
    const orgRt = orgId ? sql`rt.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgRt, tsDateFilter(sql`rt.returned_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (filters.status) conds.push(sql`rt.status::text = ${filters.status}`);
    if (searchPat) conds.push(sql`(rt.return_number ILIKE ${searchPat} OR rt.reason ILIKE ${searchPat} OR COALESCE(p.part_number,'') ILIKE ${searchPat} OR COALESCE(rm.material_grade,'') ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const retOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'returnNumber':
          return sql`rt.return_number ${dirSql}, rt.id ASC`;
        case 'returnedQty':
          return sql`rt.returned_qty ${dirSql}, rt.id ASC`;
        default:
          return sql`rt.returned_at ${dirSql}, rt.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_returns rt
        JOIN inventory_item_configs c ON c.id = rt.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          rt.id::text AS id,
          rt.return_number AS "returnNumber",
          i.issue_number AS "issueNumber",
          COALESCE(p.part_number, rm.material_grade || ' / ' || rms.size_label, c.item_key) AS "itemCode",
          rt.uom,
          rt.returned_qty::float AS "returnedQty",
          rt.reversed_qty::float AS "reversedQty",
          rt.requires_qc AS "requiresQc",
          rt.status::text AS status,
          to_char((rt.returned_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "returnedAt"
        FROM inventory_returns rt
        JOIN inventory_issues i ON i.id = rt.issue_id
        JOIN inventory_item_configs c ON c.id = rt.item_config_id
        LEFT JOIN parts p ON p.id = c.part_id
        LEFT JOIN raw_materials rm ON rm.id = c.raw_material_id
        LEFT JOIN raw_material_sizes rms ON rms.id = c.raw_material_size_id
        WHERE ${whereSql}
        ORDER BY ${retOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  if (reportKey === 'inventory_supplier_returns') {
    const orgSr = orgId ? sql`sr.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgSr, tsDateFilter(sql`sr.returned_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (filters.vendorId) conds.push(sql`sr.vendor_id = ${filters.vendorId}::uuid`);
    if (searchPat) conds.push(sql`(sr.supplier_return_number ILIKE ${searchPat} OR sr.reason ILIKE ${searchPat} OR COALESCE(v.display_name,'') ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const srOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'supplierReturnNumber':
          return sql`sr.supplier_return_number ${dirSql}, sr.id ASC`;
        case 'returnedQty':
          return sql`sr.total_returned_qty ${dirSql}, sr.id ASC`;
        default:
          return sql`sr.returned_at ${dirSql}, sr.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`
        SELECT COUNT(*)::text AS total
        FROM inventory_supplier_returns sr
        JOIN vendors v ON v.id = sr.vendor_id
        WHERE ${whereSql}
      `),
      exec.execute<ReportTableRow>(sql`
        SELECT
          sr.id::text AS id,
          sr.supplier_return_number AS "supplierReturnNumber",
          v.display_name AS "vendorName",
          sr.total_returned_qty::float AS "returnedQty",
          ${canVal ? sql`sr.total_cost_inr::float` : sql`NULL::float`} AS "totalCostInr",
          sr.reason,
          to_char((sr.returned_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "returnedAt"
        FROM inventory_supplier_returns sr
        JOIN vendors v ON v.id = sr.vendor_id
        WHERE ${whereSql}
        ORDER BY ${srOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  if (reportKey === 'inventory_adjustments_register') {
    const orgAdj = orgId ? sql`a.organization_id = ${orgId}` : sql`1 = 1`;
    const conds: SQL[] = [orgAdj, tsDateFilter(sql`a.adjusted_at`, org.timezone, filters.dateFrom, filters.dateTo)];
    if (filters.status) conds.push(sql`a.status::text = ${filters.status}`);
    if (searchPat) conds.push(sql`(a.adjustment_number ILIKE ${searchPat} OR a.reason_code ILIKE ${searchPat} OR l.lot_number ILIKE ${searchPat})`);
    const whereSql = sql.join(conds, sql` AND `);

    const adjOrderExpr = (() => {
      switch (filters.sortBy) {
        case 'adjustmentNumber':
          return sql`a.adjustment_number ${dirSql}, a.id ASC`;
        case 'qty':
          return sql`a.qty ${dirSql}, a.id ASC`;
        default:
          return sql`a.adjusted_at ${dirSql}, a.id ASC`;
      }
    })();

    const [cntRes, rowsRes] = await Promise.all([
      exec.execute<{ total: string }>(sql`SELECT COUNT(*)::text AS total FROM inventory_adjustments a JOIN inventory_lots l ON l.id = a.lot_id WHERE ${whereSql}`),
      exec.execute<ReportTableRow>(sql`
        SELECT
          a.id::text AS id,
          a.adjustment_number AS "adjustmentNumber",
          a.adjustment_type::text AS "adjustmentType",
          l.lot_number AS "lotNumber",
          a.uom,
          a.qty::float AS qty,
          ${canVal ? sql`a.extended_cost_inr::float` : sql`NULL::float`} AS "extendedCostInr",
          a.reason_code AS "reasonCode",
          a.status::text AS status,
          to_char((a.adjusted_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "adjustedAt"
        FROM inventory_adjustments a
        JOIN inventory_lots l ON l.id = a.lot_id
        WHERE ${whereSql}
        ORDER BY ${adjOrderExpr}
        LIMIT ${limit} OFFSET ${offset}
      `),
    ]);
    return { organizationName: org.organizationName, rows: rowsRes.rows, meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)) };
  }

  // inventory_movement_register & inventory_reversal_history
  const orgSl = orgId ? sql`sl.organization_id = ${orgId}` : sql`1 = 1`;
  const conds: SQL[] = [orgSl, tsDateFilter(sql`sl.occurred_at`, org.timezone, filters.dateFrom, filters.dateTo)];
  if (reportKey === 'inventory_reversal_history') {
    conds.push(sql`sl.movement_type IN ('RECEIPT_REVERSAL', 'ISSUE_REVERSAL', 'SHOP_FLOOR_RETURN_REVERSAL', 'ADJUSTMENT_REVERSAL')`);
  }
  if (filters.status) conds.push(sql`sl.movement_type::text = ${filters.status}`);
  if (searchPat) conds.push(sql`(sl.ledger_number ILIKE ${searchPat} OR COALESCE(sl.source_reference,'') ILIKE ${searchPat} OR l.lot_number ILIKE ${searchPat})`);
  const whereSql = sql.join(conds, sql` AND `);

  const slOrderExpr = (() => {
    switch (filters.sortBy) {
      case 'ledgerNumber':
        return sql`sl.ledger_number ${dirSql}, sl.id ASC`;
      case 'qtyDelta':
        return sql`sl.qty_delta ${dirSql}, sl.id ASC`;
      case 'movementType':
        return sql`sl.movement_type ${dirSql}, sl.id ASC`;
      default:
        return sql`sl.occurred_at ${dirSql}, sl.id ASC`;
    }
  })();

  const [cntRes, rowsRes] = await Promise.all([
    exec.execute<{ total: string }>(sql`SELECT COUNT(*)::text AS total FROM inventory_stock_ledger sl JOIN inventory_lots l ON l.id = sl.lot_id WHERE ${whereSql}`),
    exec.execute<ReportTableRow>(sql`
      SELECT
        sl.id::text AS id,
        sl.ledger_number AS "ledgerNumber",
        l.lot_number AS "lotNumber",
        sl.movement_type::text AS "movementType",
        sl.bucket_affected::text AS "bucketAffected",
        sl.qty_delta::float AS "qtyDelta",
        sl.uom,
        ${canVal ? sql`sl.extended_cost_inr::float` : sql`NULL::float`} AS "extendedCostInr",
        COALESCE(sl.source_reference, '—') AS "sourceReference",
        to_char((sl.occurred_at AT TIME ZONE ${org.timezone})::date, 'YYYY-MM-DD') AS "occurredAt"
      FROM inventory_stock_ledger sl
      JOIN inventory_lots l ON l.id = sl.lot_id
      WHERE ${whereSql}
      ORDER BY ${slOrderExpr}
      LIMIT ${limit} OFFSET ${offset}
    `),
  ]);

  return {
    organizationName: org.organizationName,
    rows: rowsRes.rows,
    meta: toMeta(filters.page, limit, toNumber(cntRes.rows[0]?.total)),
  };
}
