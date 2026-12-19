import { sql } from 'drizzle-orm';
import { getDb } from '../../database/index.js';
import { qualityRepository } from './quality.repository.js';
import { getOrganizationTodayIsoDate } from './qualityToleranceEngine.js';
import type { QualityActorContext, QualityDashboardOverview } from './quality.types.js';

export function createQualityDashboardService() {
  return {
    async getOverview(actor: QualityActorContext): Promise<QualityDashboardOverview> {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const db = getDb();
      const orgTodayIso = getOrganizationTodayIsoDate(org.timezone);

      const summaryRes = await db.execute(sql`
        SELECT
          (SELECT COUNT(*)::int FROM qc_phase_handovers WHERE organization_id = ${org.id} AND status IN ('PENDING_QC', 'IN_INSPECTION')) AS pending_handovers,
          (SELECT COUNT(*)::int FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('PENDING', 'IN_PROGRESS', 'SUBMITTED')) AS open_inspections,
          (SELECT COUNT(*)::int FROM quality_inspections WHERE organization_id = ${org.id} AND status = 'PASSED') AS passed_inspections,
          (SELECT COUNT(*)::int FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING')) AS failed_or_partial,
          (SELECT COUNT(*)::int FROM quality_inspections WHERE organization_id = ${org.id} AND inspection_type <> 'REINSPECTION' AND status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')) AS fpy_denominator,
          (SELECT COUNT(*)::int FROM quality_inspections WHERE organization_id = ${org.id} AND inspection_type <> 'REINSPECTION' AND status = 'PASSED') AS fpy_numerator,
          (SELECT COALESCE(SUM(inspected_qty), 0)::float FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')) AS total_inspected_qty,
          (SELECT COALESCE(SUM(accepted_qty), 0)::float FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')) AS total_accepted_qty,
          (SELECT COALESCE(SUM(rework_qty), 0)::float FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')) AS total_rework_qty,
          (SELECT COALESCE(SUM(rejected_qty), 0)::float FROM quality_inspections WHERE organization_id = ${org.id} AND status IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED')) AS total_rejected_qty,
          (SELECT COUNT(*)::int FROM quality_ncrs WHERE organization_id = ${org.id} AND status <> 'CLOSED') AS open_ncrs,
          (SELECT COUNT(*)::int FROM quality_capas WHERE organization_id = ${org.id} AND status NOT IN ('VERIFIED_EFFECTIVE', 'CLOSED') AND target_date < ${orgTodayIso}::date) AS overdue_capas,
          (SELECT COUNT(*)::int FROM quality_measuring_equipment WHERE organization_id = ${org.id} AND is_active = true AND (status IN ('CALIBRATION_DUE', 'OVERDUE') OR (next_due_date IS NOT NULL AND next_due_date <= ${orgTodayIso}::date))) AS calib_due_or_overdue,
          (SELECT COUNT(*)::int FROM quality_measuring_equipment WHERE organization_id = ${org.id} AND status = 'OUT_OF_TOLERANCE') AS out_of_tolerance_eq,
          (SELECT COUNT(*)::int FROM quality_calibration_impact_reviews WHERE organization_id = ${org.id} AND status = 'PENDING_REVIEW') AS pending_impact_reviews,
          (SELECT COUNT(*)::int FROM quality_certificates WHERE organization_id = ${org.id} AND status = 'ISSUED') AS issued_certificates
      `);

      const row = (summaryRes.rows[0] ?? {}) as Record<string, unknown>;
      const fpyDen = Number(row.fpy_denominator ?? 0);
      const fpyNum = Number(row.fpy_numerator ?? 0);
      const totalInspQty = Number(row.total_inspected_qty ?? 0);
      const totalRewQty = Number(row.total_rework_qty ?? 0);
      const totalRejQty = Number(row.total_rejected_qty ?? 0);

      const breakdownRes = await db.execute(sql`
        SELECT
          checkpoint_type::text AS "checkpointType",
          COUNT(*)::int AS "totalCount",
          COUNT(*) FILTER (WHERE status = 'PASSED')::int AS "passedCount",
          COUNT(*) FILTER (WHERE status IN ('FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED'))::int AS "failedCount"
        FROM quality_inspections
        WHERE organization_id = ${org.id}
        GROUP BY checkpoint_type
        ORDER BY COUNT(*) DESC
      `);

      const recentRes = await db.execute(sql`
        SELECT
          qi.id,
          qi.inspection_number AS "inspectionNumber",
          qi.checkpoint_type::text AS "checkpointType",
          qi.status::text AS "status",
          wo.work_order_number AS "workOrderNumber",
          qi.inspected_qty::text AS "inspectedQty",
          qi.accepted_qty::text AS "acceptedQty",
          qi.rework_qty::text AS "reworkQty",
          qi.rejected_qty::text AS "rejectedQty",
          qi.created_at::text AS "createdAt"
        FROM quality_inspections qi
        LEFT JOIN qc_production_work_orders wo ON qi.work_order_id = wo.id
        WHERE qi.organization_id = ${org.id}
        ORDER BY qi.created_at DESC
        LIMIT 8
      `);

      const alertsRes = await db.execute(sql`
        SELECT
          id,
          equipment_code AS "equipmentCode",
          equipment_name AS "equipmentName",
          category::text AS "category",
          status::text AS "status",
          next_due_date::text AS "nextDueDate"
        FROM quality_measuring_equipment
        WHERE organization_id = ${org.id}
          AND is_active = true
          AND (status IN ('CALIBRATION_DUE', 'OVERDUE', 'OUT_OF_TOLERANCE') OR (next_due_date IS NOT NULL AND next_due_date <= ${orgTodayIso}::date))
        ORDER BY next_due_date ASC NULLS LAST
        LIMIT 10
      `);

      const round2 = (n: number) => Math.round(n * 100) / 100;

      return {
        generatedAt: new Date().toISOString(),
        kpis: {
          pendingHandoversCount: Number(row.pending_handovers ?? 0),
          openInspectionsCount: Number(row.open_inspections ?? 0),
          passedInspectionsCount: Number(row.passed_inspections ?? 0),
          failedOrPartialInspectionsCount: Number(row.failed_or_partial ?? 0),
          firstPassYieldPct: fpyDen > 0 ? round2((fpyNum / fpyDen) * 100) : null,
          totalInspectedQty: round2(totalInspQty),
          totalAcceptedQty: round2(Number(row.total_accepted_qty ?? 0)),
          totalReworkQty: round2(totalRewQty),
          totalRejectedQty: round2(totalRejQty),
          scrapRatePct: totalInspQty > 0 ? round2((totalRejQty / totalInspQty) * 100) : null,
          reworkRatePct: totalInspQty > 0 ? round2((totalRewQty / totalInspQty) * 100) : null,
          openNcrsCount: Number(row.open_ncrs ?? 0),
          overdueCapasCount: Number(row.overdue_capas ?? 0),
          calibrationDueOrOverdueCount: Number(row.calib_due_or_overdue ?? 0),
          outOfToleranceEquipmentCount: Number(row.out_of_tolerance_eq ?? 0),
          pendingImpactReviewsCount: Number(row.pending_impact_reviews ?? 0),
          issuedCertificatesCount: Number(row.issued_certificates ?? 0),
        },
        checkpointBreakdown: breakdownRes.rows as QualityDashboardOverview['checkpointBreakdown'],
        recentInspections: recentRes.rows as QualityDashboardOverview['recentInspections'],
        calibrationAlerts: alertsRes.rows as QualityDashboardOverview['calibrationAlerts'],
      };
    },
  };
}

export const qualityDashboardService = createQualityDashboardService();
