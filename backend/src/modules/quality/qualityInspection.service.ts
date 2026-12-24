import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { schema, withTransaction } from '../../database/index.js';
import type {
  CocSummarySnapshot,
  QualityCharacteristicSnapshot,
} from '../../database/schema/quality.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { syncModule11FromQualityTx } from '../production/productionSync.js';
import {
  allocateQualityDocumentNumber,
  notifyQualityApprovers,
  syncWorkOrderCompletionIfAccounted,
} from './quality.helpers.js';
import { qualityRepository } from './quality.repository.js';
import {
  buildSafeQualityCocFilename,
  renderCertificateOfConformancePdfBuffer,
} from './qualityCocPdf.service.js';
import {
  assertEquipmentUsableForInspection,
  evaluateInspectionSummary,
  evaluateSampleWithinTolerance,
  formatQty3,
  getOrganizationTodayIsoDate,
  reconcileDispositionQuantities,
  roundQty3,
  toFiniteNumber,
} from './qualityToleranceEngine.js';
import type {
  QcAutoEvaluationResult,
  QcCalibrationImpactStatus,
  QcCalibrationResult,
  QcCharacteristicCriticality,
  QcCharacteristicDataType,
  QcCheckpointType,
  QcDispositionDecision,
  QcEquipmentCategory,
  QcEquipmentStatus,
  QcInspectionType,
  QcNcrSeverity,
  QualityActorContext,
} from './quality.types.js';

const {
  qcFinishedGoodsEligibility,
  qcPhaseHandovers,
  qcProductionPhases,
  qcProductionWorkOrders,
  qualityCertificates,
  qualityInspectionDispositions,
  qualityInspectionMeasurements,
  qualityInspections,
  qualityNcrs,
  qualityRejections,
  qualityReworkOrders,
  salesOrderHeaders,
} = schema;

export function createQualityInspectionService() {
  return {
    // ---- Inspection Plans & Quality Gates ----

    async listPlans(
      actor: QualityActorContext,
      filters: { page: number; limit: number; search?: string; checkpointType?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listInspectionPlans(org.id, filters);
    },

    async createPlan(
      actor: QualityActorContext,
      input: {
        planCode: string;
        title: string;
        checkpointType: QcCheckpointType;
        partId?: string | null;
        description?: string | null;
        activateImmediately?: boolean;
        characteristics: Array<{
          sequenceNumber: number;
          characteristicName: string;
          specificationText?: string | null;
          dataType: QcCharacteristicDataType;
          criticality: QcCharacteristicCriticality;
          nominalValue?: number | null;
          lowerLimit?: number | null;
          upperLimit?: number | null;
          uom?: string | null;
          requiredSampleCount: number;
          measurementMethod?: string | null;
        }>;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const seqSet = new Set<number>();
        for (const ch of input.characteristics) {
          if (seqSet.has(ch.sequenceNumber)) {
            throw ApiError.badRequest(`Duplicate characteristic sequenceNumber ${ch.sequenceNumber}`);
          }
          seqSet.add(ch.sequenceNumber);
        }

        const created = await qualityRepository.createInspectionPlanWithCharacteristics(
          {
            organizationId: org.id,
            planCode: input.planCode.trim().toUpperCase(),
            title: input.title,
            checkpointType: input.checkpointType,
            partId: input.partId ?? null,
            description: input.description ?? null,
            activateImmediately: input.activateImmediately ?? true,
            actorUserId: actor.userId,
            characteristics: input.characteristics.map((c) => ({
              sequenceNumber: c.sequenceNumber,
              characteristicName: c.characteristicName,
              specificationText: c.specificationText ?? null,
              dataType: c.dataType,
              criticality: c.criticality,
              nominalValue:
                c.nominalValue !== null && c.nominalValue !== undefined
                  ? c.nominalValue.toFixed(4)
                  : null,
              lowerLimit:
                c.lowerLimit !== null && c.lowerLimit !== undefined ? c.lowerLimit.toFixed(4) : null,
              upperLimit:
                c.upperLimit !== null && c.upperLimit !== undefined ? c.upperLimit.toFixed(4) : null,
              uom: c.uom ?? null,
              requiredSampleCount: c.requiredSampleCount,
              measurementMethod: c.measurementMethod ?? null,
            })),
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_PLAN_CREATED',
            module: 'quality',
            entityType: 'quality_inspection_plan',
            entityId: created.id,
            updatedValues: {
              planCode: created.planCode,
              revisionNumber: created.revisionNumber,
              checkpointType: created.checkpointType,
              characteristicCount: created.characteristics.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async listGates(
      actor: QualityActorContext,
      filters: { page: number; limit: number; search?: string; checkpointType?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listQualityGates(org.id, filters);
    },

    async createGate(
      actor: QualityActorContext,
      input: {
        gateCode: string;
        gateName: string;
        checkpointType: QcCheckpointType;
        inspectionPlanId: string;
        blocksNextPhase: boolean;
        requiresCalibrationCheck: boolean;
        requiresCocOnPass: boolean;
        description?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const plan = await qualityRepository.findInspectionPlanDetail(org.id, input.inspectionPlanId, tx);
        if (!plan) {
          throw ApiError.notFound('Inspection plan not found in organization');
        }

        const gate = await qualityRepository.createQualityGate(
          {
            organizationId: org.id,
            gateCode: input.gateCode.trim().toUpperCase(),
            gateName: input.gateName,
            checkpointType: input.checkpointType,
            inspectionPlanId: plan.id,
            blocksNextPhase: input.blocksNextPhase,
            requiresCalibrationCheck: input.requiresCalibrationCheck,
            requiresCocOnPass: input.requiresCocOnPass,
            description: input.description ?? null,
            actorUserId: actor.userId,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_GATE_CREATED',
            module: 'quality',
            entityType: 'quality_gate',
            entityId: gate.id,
            updatedValues: {
              gateCode: gate.gateCode,
              revisionNumber: gate.revisionNumber,
              checkpointType: gate.checkpointType,
              blocksNextPhase: gate.blocksNextPhase,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return gate;
      });
    },

    // ---- Measuring Equipment & Calibration ----

    async listEquipment(
      actor: QualityActorContext,
      filters: { page: number; limit: number; search?: string; status?: string; category?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listMeasuringEquipment(org.id, filters);
    },

    async createEquipment(
      actor: QualityActorContext,
      input: {
        equipmentCode: string;
        equipmentName: string;
        category: QcEquipmentCategory;
        serialNumber?: string | null;
        manufacturer?: string | null;
        modelNumber?: string | null;
        locationDescription?: string | null;
        accuracySpecification?: string | null;
        calibrationFrequencyDays?: number | null;
        lastCalibrationDate?: string | null;
        nextDueDate?: string | null;
        calibrationAgency?: string | null;
        certificateNumber?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const orgTodayIso = getOrganizationTodayIsoDate(org.timezone);

        if (input.lastCalibrationDate && input.nextDueDate && input.nextDueDate < input.lastCalibrationDate) {
          throw ApiError.badRequest('nextDueDate cannot be earlier than lastCalibrationDate');
        }

        const initialStatus: QcEquipmentStatus =
          input.nextDueDate && input.nextDueDate < orgTodayIso ? 'OVERDUE' : 'ACTIVE';

        const created = await qualityRepository.createMeasuringEquipment(
          {
            organizationId: org.id,
            equipmentCode: input.equipmentCode.trim().toUpperCase(),
            equipmentName: input.equipmentName,
            category: input.category,
            serialNumber: input.serialNumber ?? null,
            manufacturer: input.manufacturer ?? null,
            modelNumber: input.modelNumber ?? null,
            locationDescription: input.locationDescription ?? null,
            accuracySpecification: input.accuracySpecification ?? null,
            calibrationFrequencyDays: input.calibrationFrequencyDays ?? null,
            lastCalibrationDate: input.lastCalibrationDate ?? null,
            nextDueDate: input.nextDueDate ?? null,
            calibrationAgency: input.calibrationAgency ?? null,
            certificateNumber: input.certificateNumber ?? null,
            status: initialStatus,
            actorUserId: actor.userId,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_EQUIPMENT_CREATED',
            module: 'quality',
            entityType: 'quality_measuring_equipment',
            entityId: created.id,
            updatedValues: {
              equipmentCode: created.equipmentCode,
              category: created.category,
              status: created.status,
              nextDueDate: created.nextDueDate,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async getEquipmentDetail(actor: QualityActorContext, equipmentId: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const eqRow = await qualityRepository.findEquipmentById(org.id, equipmentId);
      if (!eqRow) throw ApiError.notFound('Measuring equipment not found');
      const history = await qualityRepository.listCalibrationHistory(org.id, equipmentId);
      const impactReviews = await qualityRepository.listCalibrationImpactReviews(org.id, equipmentId);
      return { equipment: eqRow, calibrationHistory: history, impactReviews };
    },

    async recordCalibration(
      actor: QualityActorContext,
      equipmentId: string,
      input: {
        calibrationDate: string;
        nextDueDate: string;
        calibrationResult: QcCalibrationResult;
        certificateNumber: string;
        performedByName?: string | null;
        agencyName?: string | null;
        asFoundDeviation?: string | null;
        asLeftDeviation?: string | null;
        remarks?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const orgTodayIso = getOrganizationTodayIsoDate(org.timezone);
        const eqRow = await qualityRepository.findEquipmentById(org.id, equipmentId, true, tx);
        if (!eqRow) throw ApiError.notFound('Measuring equipment not found');
        if (input.nextDueDate < input.calibrationDate) {
          throw ApiError.badRequest('nextDueDate cannot precede calibrationDate');
        }

        const record = await qualityRepository.insertCalibrationRecord(
          {
            organizationId: org.id,
            equipmentId: eqRow.id,
            calibrationDate: input.calibrationDate,
            nextDueDate: input.nextDueDate,
            calibrationResult: input.calibrationResult,
            certificateNumber: input.certificateNumber,
            performedByName: input.performedByName ?? null,
            agencyName: input.agencyName ?? null,
            asFoundDeviation: input.asFoundDeviation ?? null,
            asLeftDeviation: input.asLeftDeviation ?? null,
            remarks: input.remarks ?? null,
            recordedByUserId: actor.userId,
          },
          tx,
        );

        let nextStatus: QcEquipmentStatus = 'ACTIVE';
        if (input.calibrationResult === 'FAIL') {
          nextStatus = 'OUT_OF_TOLERANCE';
        } else if (input.nextDueDate < orgTodayIso) {
          nextStatus = 'OVERDUE';
        }

        const updated = await qualityRepository.updateEquipmentStatusAndDates(
          eqRow.id,
          {
            lastCalibrationDate: input.calibrationDate,
            nextDueDate: input.nextDueDate,
            calibrationAgency: input.agencyName ?? eqRow.calibrationAgency,
            certificateNumber: input.certificateNumber,
            status: nextStatus,
            statusReason:
              nextStatus === 'OUT_OF_TOLERANCE'
                ? input.remarks ?? 'Calibration failed / out of tolerance'
                : null,
            updatedBy: actor.userId,
          },
          tx,
        );

        let impactReviews: unknown[] = [];
        if (input.calibrationResult === 'FAIL') {
          const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          const affected = await qualityRepository.findRecentInspectionsUsingEquipment(org.id, eqRow.id, since, tx);
          impactReviews = await qualityRepository.insertCalibrationImpactReviews(
            affected.map((a) => ({
              organizationId: org.id,
              equipmentId: eqRow.id,
              triggerCalibrationRecordId: record.id,
              inspectionId: a.inspectionId,
              impactSummary: `Equipment ${eqRow.equipmentCode} failed calibration (${input.certificateNumber}). Historical inspection ${a.inspectionNumber} requires containment/impact review without modifying stored measurements.`,
            })),
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_CALIBRATION_RECORDED',
            module: 'quality',
            entityType: 'quality_calibration_record',
            entityId: record.id,
            updatedValues: {
              equipmentCode: eqRow.equipmentCode,
              calibrationResult: input.calibrationResult,
              nextDueDate: input.nextDueDate,
              resultingStatus: nextStatus,
              impactReviewsCreated: impactReviews.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { equipment: updated, calibrationRecord: record, impactReviews };
      });
    },

    async flagEquipmentStatus(
      actor: QualityActorContext,
      equipmentId: string,
      input: { status: 'OVERDUE' | 'OUT_OF_TOLERANCE' | 'INACTIVE'; reason: string; impactLookbackDays: number },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const eqRow = await qualityRepository.findEquipmentById(org.id, equipmentId, true, tx);
        if (!eqRow) throw ApiError.notFound('Measuring equipment not found');

        const updated = await qualityRepository.updateEquipmentStatusAndDates(
          eqRow.id,
          {
            status: input.status,
            isActive: input.status === 'INACTIVE' ? false : eqRow.isActive,
            statusReason: input.reason,
            updatedBy: actor.userId,
          },
          tx,
        );

        const since = new Date(Date.now() - input.impactLookbackDays * 24 * 60 * 60 * 1000);
        const affected = await qualityRepository.findRecentInspectionsUsingEquipment(org.id, eqRow.id, since, tx);
        const impactReviews = await qualityRepository.insertCalibrationImpactReviews(
          affected.map((a) => ({
            organizationId: org.id,
            equipmentId: eqRow.id,
            triggerCalibrationRecordId: null,
            inspectionId: a.inspectionId,
            impactSummary: `Instrument ${eqRow.equipmentCode} marked ${input.status}: ${input.reason}`,
          })),
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_EQUIPMENT_STATUS_FLAGGED',
            module: 'quality',
            entityType: 'quality_measuring_equipment',
            entityId: eqRow.id,
            previousValues: { status: eqRow.status, isActive: eqRow.isActive },
            updatedValues: {
              status: input.status,
              reason: input.reason,
              impactReviewsCreated: impactReviews.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { equipment: updated, impactReviews };
      });
    },

    async listImpactReviews(actor: QualityActorContext) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listCalibrationImpactReviews(org.id);
    },

    async resolveImpactReview(
      actor: QualityActorContext,
      impactReviewId: string,
      input: { status: Exclude<QcCalibrationImpactStatus, 'PENDING_REVIEW'>; resolutionNotes: string },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const updated = await qualityRepository.updateCalibrationImpactReview(
          org.id,
          impactReviewId,
          {
            status: input.status,
            resolutionNotes: input.resolutionNotes,
            reviewedByUserId: actor.userId,
          },
          tx,
        );
        if (!updated) throw ApiError.notFound('Calibration impact review not found');
        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_CALIBRATION_IMPACT_REVIEWED',
            module: 'quality',
            entityType: 'quality_calibration_impact_review',
            entityId: updated.id,
            updatedValues: { status: updated.status, resolutionNotes: updated.resolutionNotes },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return updated;
      });
    },

    // ---- Inspections & Measurements ----

    async listInspections(
      actor: QualityActorContext,
      filters: { page: number; limit: number; status?: string; checkpointType?: string; workOrderId?: string; vendorId?: string; search?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listInspections(org.id, filters);
    },

    async getInspectionDetail(actor: QualityActorContext, inspectionId: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const detail = await qualityRepository.findInspectionDetail(org.id, inspectionId);
      if (!detail) throw ApiError.notFound('Quality inspection not found');
      const evaluated = evaluateInspectionSummary(
        detail.inspection.characteristicsSnapshotJson,
        detail.measurements.map((m) => ({
          characteristicSequence: m.characteristicSequence,
          sampleIndex: m.sampleIndex,
          measuredNumericValue: m.measuredNumericValue ? Number(m.measuredNumericValue) : null,
          measuredPass: m.measuredPass,
          isWithinTolerance: m.isWithinTolerance,
        })),
      );
      return { ...detail, evaluation: evaluated };
    },

    async createInspection(
      actor: QualityActorContext,
      input: {
        inspectionType: QcInspectionType;
        checkpointType: QcCheckpointType;
        workOrderId?: string | null;
        phaseId?: string | null;
        handoverId?: string | null;
        vendorId?: string | null;
        partId?: string | null;
        machineId?: string | null;
        qualityGateId?: string | null;
        inspectionPlanId?: string | null;
        lotNumber?: string | null;
        heatNumber?: string | null;
        grnReference?: string | null;
        inspectedQty: number;
        remarks?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(actor.userId, org.timezone, tx);

        let characteristicsSnapshot: QualityCharacteristicSnapshot[] = [];
        let planRevisionSnapshot: number | null = null;
        let resolvedPlanId = input.inspectionPlanId ?? null;

        if (input.qualityGateId) {
          const gateSnap = await qualityRepository.buildPhasePlanSnapshotFromGate(org.id, input.qualityGateId, tx);
          if (gateSnap) {
            resolvedPlanId = gateSnap.planId;
            planRevisionSnapshot = gateSnap.revisionNumber;
            characteristicsSnapshot = gateSnap.characteristics;
          }
        } else if (resolvedPlanId) {
          const plan = await qualityRepository.findInspectionPlanDetail(org.id, resolvedPlanId, tx);
          if (!plan) throw ApiError.notFound('Inspection plan not found in organization');
          planRevisionSnapshot = plan.revisionNumber;
          characteristicsSnapshot = plan.characteristics.map((c) => ({
            sequenceNumber: c.sequenceNumber,
            characteristicName: c.characteristicName,
            specificationText: c.specificationText,
            dataType: c.dataType,
            criticality: c.criticality,
            nominalValue: c.nominalValue,
            lowerLimit: c.lowerLimit,
            upperLimit: c.upperLimit,
            uom: c.uom,
            requiredSampleCount: c.requiredSampleCount,
            measurementMethod: c.measurementMethod,
          }));
        }

        const inspectionNumber = await allocateQualityDocumentNumber('QUALITY_INSPECTION', tx);

        const [created] = await tx
          .insert(qualityInspections)
          .values({
            organizationId: org.id,
            inspectionNumber,
            inspectionType: input.inspectionType,
            checkpointType: input.checkpointType,
            status: 'PENDING',
            workOrderId: input.workOrderId ?? null,
            phaseId: input.phaseId ?? null,
            handoverId: input.handoverId ?? null,
            vendorId: input.vendorId ?? null,
            partId: input.partId ?? null,
            machineId: input.machineId ?? null,
            qualityGateId: input.qualityGateId ?? null,
            inspectionPlanId: resolvedPlanId,
            planRevisionSnapshot,
            characteristicsSnapshotJson: characteristicsSnapshot,
            lotNumber: input.lotNumber ?? null,
            heatNumber: input.heatNumber ?? null,
            grnReference: input.grnReference ?? null,
            inspectedQty: formatQty3(input.inspectedQty),
            autoEvaluationResult: characteristicsSnapshot.length === 0 ? 'PASS' : 'INCOMPLETE',
            inspectorUserId: actor.userId,
            inspectorEmployeeId: shiftSnap.employeeId,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftNameSnapshot: shiftSnap.shiftName,
            shiftProductionDate: shiftSnap.shiftProductionDate,
            remarks: input.remarks ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_INSPECTION_CREATED',
            module: 'quality',
            entityType: 'quality_inspection',
            entityId: created.id,
            updatedValues: {
              inspectionNumber: created.inspectionNumber,
              checkpointType: created.checkpointType,
              inspectedQty: created.inspectedQty,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async recordMeasurements(
      actor: QualityActorContext,
      inspectionId: string,
      input: {
        samples: Array<{
          characteristicSequence: number;
          sampleIndex: number;
          measuredNumericValue?: number | null;
          measuredPass?: boolean | null;
          equipmentId?: string | null;
          notes?: string | null;
        }>;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const orgTodayIso = getOrganizationTodayIsoDate(org.timezone);
        const insp = await qualityRepository.findInspectionById(org.id, inspectionId, true, tx);
        if (!insp) throw ApiError.notFound('Quality inspection not found');

        if (!['PENDING', 'IN_PROGRESS'].includes(insp.status)) {
          throw ApiError.conflict(`Cannot modify measurements when inspection status is ${insp.status}`);
        }

        const requiresCalibration = await qualityRepository.findInspectionCalibrationRequirement(
          org.id,
          insp.qualityGateId,
          insp.phaseId,
          tx,
        );

        const charMap = new Map(
          insp.characteristicsSnapshotJson.map((c) => [c.sequenceNumber, c]),
        );

        for (const sample of input.samples) {
          const charSnap = charMap.get(sample.characteristicSequence);
          if (!charSnap) {
            throw ApiError.badRequest(
              `Characteristic sequence ${sample.characteristicSequence} is not part of this inspection plan`,
            );
          }

          if (requiresCalibration && !sample.equipmentId) {
            throw ApiError.badRequest(
              `Measuring equipment (equipmentId) is required for sample #${sample.sampleIndex} of ${charSnap.characteristicName} because the linked Quality Gate mandates calibration verification`,
            );
          }

          let equipmentSnapshot: { id: string; code: string; nextDueDate: string | null } | null = null;
          if (sample.equipmentId) {
            const eqRow = await qualityRepository.findEquipmentById(org.id, sample.equipmentId, false, tx);
            if (!eqRow) throw ApiError.notFound('Measuring equipment not found');
            assertEquipmentUsableForInspection({
              equipmentCode: eqRow.equipmentCode,
              isActive: eqRow.isActive,
              status: eqRow.status,
              nextDueDate: eqRow.nextDueDate,
              orgTodayIso,
              requireValidDueDate: requiresCalibration,
            });
            equipmentSnapshot = {
              id: eqRow.id,
              code: eqRow.equipmentCode,
              nextDueDate: eqRow.nextDueDate,
            };
          }

          const withinTol = evaluateSampleWithinTolerance({
            dataType: charSnap.dataType,
            lowerLimit: charSnap.lowerLimit,
            upperLimit: charSnap.upperLimit,
            measuredNumericValue: sample.measuredNumericValue ?? null,
            measuredPass: sample.measuredPass ?? null,
          });

          await tx
            .insert(qualityInspectionMeasurements)
            .values({
              organizationId: org.id,
              inspectionId: insp.id,
              characteristicSequence: charSnap.sequenceNumber,
              characteristicName: charSnap.characteristicName,
              criticality: charSnap.criticality,
              dataType: charSnap.dataType,
              sampleIndex: sample.sampleIndex,
              nominalValue: charSnap.nominalValue,
              lowerLimit: charSnap.lowerLimit,
              upperLimit: charSnap.upperLimit,
              uom: charSnap.uom,
              measuredNumericValue:
                sample.measuredNumericValue !== null && sample.measuredNumericValue !== undefined
                  ? Number(sample.measuredNumericValue).toFixed(4)
                  : null,
              measuredPass: sample.measuredPass ?? null,
              isWithinTolerance: withinTol,
              equipmentId: equipmentSnapshot?.id ?? null,
              equipmentCodeSnapshot: equipmentSnapshot?.code ?? null,
              calibrationDueDateSnapshot: equipmentSnapshot?.nextDueDate ?? null,
              measuredByUserId: actor.userId,
              notes: sample.notes ?? null,
            })
            .onConflictDoUpdate({
              target: [
                qualityInspectionMeasurements.inspectionId,
                qualityInspectionMeasurements.characteristicSequence,
                qualityInspectionMeasurements.sampleIndex,
              ],
              set: {
                measuredNumericValue:
                  sample.measuredNumericValue !== null && sample.measuredNumericValue !== undefined
                    ? Number(sample.measuredNumericValue).toFixed(4)
                    : null,
                measuredPass: sample.measuredPass ?? null,
                isWithinTolerance: withinTol,
                equipmentId: equipmentSnapshot?.id ?? null,
                equipmentCodeSnapshot: equipmentSnapshot?.code ?? null,
                calibrationDueDateSnapshot: equipmentSnapshot?.nextDueDate ?? null,
                measuredByUserId: actor.userId,
                measuredAt: new Date(),
                notes: sample.notes ?? null,
              },
            });
        }

        const allMeasurements = await qualityRepository.listMeasurementsForInspection(insp.id, tx);
        const evaluation = evaluateInspectionSummary(
          insp.characteristicsSnapshotJson,
          allMeasurements.map((m) => ({
            characteristicSequence: m.characteristicSequence,
            sampleIndex: m.sampleIndex,
            measuredNumericValue: m.measuredNumericValue ? Number(m.measuredNumericValue) : null,
            measuredPass: m.measuredPass,
            isWithinTolerance: m.isWithinTolerance,
          })),
        );

        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(actor.userId, org.timezone, tx);

        const [updatedInsp] = await tx
          .update(qualityInspections)
          .set({
            status: 'IN_PROGRESS',
            autoEvaluationResult: evaluation.autoEvaluationResult as QcAutoEvaluationResult,
            inspectorEmployeeId: insp.inspectorEmployeeId ?? shiftSnap.employeeId,
            shiftId: insp.shiftId ?? shiftSnap.shiftId,
            shiftCodeSnapshot: insp.shiftCodeSnapshot ?? shiftSnap.shiftCode,
            shiftNameSnapshot: insp.shiftNameSnapshot ?? shiftSnap.shiftName,
            shiftProductionDate: insp.shiftProductionDate ?? shiftSnap.shiftProductionDate,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(qualityInspections.id, insp.id))
          .returning();

        if (insp.handoverId) {
          await tx
            .update(qcPhaseHandovers)
            .set({ status: 'IN_INSPECTION', updatedAt: new Date() })
            .where(
              and(
                eq(qcPhaseHandovers.id, insp.handoverId),
                eq(qcPhaseHandovers.status, 'PENDING_QC'),
              ),
            );
        }

        return { inspection: updatedInsp, measurements: allMeasurements, evaluation };
      });
    },

    async submitInspection(actor: QualityActorContext, inspectionId: string, remarks?: string | null) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const insp = await qualityRepository.findInspectionById(org.id, inspectionId, true, tx);
        if (!insp) throw ApiError.notFound('Quality inspection not found');

        if (!['PENDING', 'IN_PROGRESS'].includes(insp.status)) {
          throw ApiError.conflict(`Inspection ${insp.inspectionNumber} is already in status ${insp.status}`);
        }

        const measurements = await qualityRepository.listMeasurementsForInspection(insp.id, tx);
        const evaluation = evaluateInspectionSummary(
          insp.characteristicsSnapshotJson,
          measurements.map((m) => ({
            characteristicSequence: m.characteristicSequence,
            sampleIndex: m.sampleIndex,
            measuredNumericValue: m.measuredNumericValue ? Number(m.measuredNumericValue) : null,
            measuredPass: m.measuredPass,
            isWithinTolerance: m.isWithinTolerance,
          })),
        );

        if (evaluation.missingMandatoryMeasurements) {
          throw ApiError.badRequest(
            'Cannot submit inspection: mandatory characteristic sample measurements are incomplete',
          );
        }

        // Verify no invalid/uncalibrated equipment slipped in before submission
        const requiresCalibration = await qualityRepository.findInspectionCalibrationRequirement(
          org.id,
          insp.qualityGateId,
          insp.phaseId,
          tx,
        );
        if (requiresCalibration && measurements.some((m) => !m.equipmentId)) {
          throw ApiError.conflict(
            'Cannot submit inspection: all measurements must reference valid calibrated equipment (requiresCalibrationCheck = true)',
          );
        }

        const orgTodayIso = getOrganizationTodayIsoDate(org.timezone);
        const equipIds = Array.from(
          new Set(measurements.map((m) => m.equipmentId).filter((v): v is string => Boolean(v))),
        );
        for (const eqId of equipIds) {
          const eqRow = await qualityRepository.findEquipmentById(org.id, eqId, false, tx);
          if (!eqRow) throw ApiError.notFound('Referenced measuring equipment missing');
          assertEquipmentUsableForInspection({
            equipmentCode: eqRow.equipmentCode,
            isActive: eqRow.isActive,
            status: eqRow.status,
            nextDueDate: eqRow.nextDueDate,
            orgTodayIso,
            requireValidDueDate: requiresCalibration,
          });
        }

        const [submitted] = await tx
          .update(qualityInspections)
          .set({
            status: 'SUBMITTED',
            autoEvaluationResult: evaluation.autoEvaluationResult,
            submittedByUserId: actor.userId,
            submittedAt: new Date(),
            remarks: remarks ?? insp.remarks,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(qualityInspections.id, insp.id))
          .returning();

        await notifyQualityApprovers(
          {
            excludeUserId: actor.userId,
            title: `Inspection ${submitted.inspectionNumber} Ready for Disposition`,
            message: `Auto-evaluation: ${evaluation.autoEvaluationResult}. Awaiting independent QC disposition approval.`,
            entityType: 'quality_inspection',
            entityId: submitted.id,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_INSPECTION_SUBMITTED',
            module: 'quality',
            entityType: 'quality_inspection',
            entityId: submitted.id,
            updatedValues: {
              inspectionNumber: submitted.inspectionNumber,
              autoEvaluationResult: evaluation.autoEvaluationResult,
              totalFailedSamples: evaluation.totalFailedSamples,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { inspection: submitted, evaluation };
      });
    },

    async approveDisposition(
      actor: QualityActorContext,
      inspectionId: string,
      input: {
        decision: QcDispositionDecision;
        acceptedQty: number;
        reworkQty: number;
        rejectedQty: number;
        reworkInstructions?: string | null;
        rejectionReasonCode?: string | null;
        rejectionReasonDescription?: string | null;
        raiseNcrOnFail?: boolean;
        ncrTitle?: string | null;
        ncrSeverity?: QcNcrSeverity;
        remarks?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const insp = await qualityRepository.findInspectionById(org.id, inspectionId, true, tx);
        if (!insp) throw ApiError.notFound('Quality inspection not found');

        if (['PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED'].includes(insp.status)) {
          throw ApiError.conflict(`Inspection ${insp.inspectionNumber} has already been finalized (${insp.status})`);
        }
        if (insp.status !== 'SUBMITTED') {
          throw ApiError.conflict(
            `Inspection ${insp.inspectionNumber} must be SUBMITTED before disposition approval (current: ${insp.status})`,
          );
        }
        if (
          insp.inspectorUserId === actor.userId ||
          insp.submittedByUserId === actor.userId
        ) {
          throw ApiError.forbidden('Inspector cannot self-approve their own quality inspection');
        }

        const existingMeasurements = await qualityRepository.listMeasurementsForInspection(insp.id, tx);
        if (existingMeasurements.some((m) => m.measuredByUserId === actor.userId)) {
          throw ApiError.forbidden(
            'Segregation of duties: user who recorded measurements cannot approve this inspection',
          );
        }

        const inspectedQty = toFiniteNumber(insp.inspectedQty, 'inspectedQty');
        const reconciled = reconcileDispositionQuantities({
          inspectedQty,
          decision: input.decision,
          acceptedQty: input.acceptedQty,
          reworkQty: input.reworkQty,
          rejectedQty: input.rejectedQty,
        });

        // Disallow PASS / partial acceptance when authoritative evaluation is FAIL with critical failures on full PASS
        if (input.decision === 'PASS' && insp.autoEvaluationResult === 'FAIL') {
          throw ApiError.conflict(
            'Cannot issue full PASS disposition when sample measurements contain out-of-tolerance failures',
          );
        }
        if (insp.autoEvaluationResult === 'INCOMPLETE') {
          throw ApiError.conflict('Cannot approve inspection while mandatory sample measurements are incomplete');
        }

        const now = new Date();
        let nextPhaseIdReleased: string | null = null;
        let releasedToFinishedGoods = false;
        let createdNcrId: string | null = null;
        let createdReworkOrderId: string | null = null;

        // Handle Phase Handover / Work Order / Rework Progression atomically under row lock
        let woRow = insp.workOrderId
          ? await qualityRepository.findWorkOrderById(org.id, insp.workOrderId, true, tx)
          : null;
        let phaseRow = insp.phaseId
          ? await qualityRepository.findPhaseById(org.id, insp.phaseId, true, tx)
          : null;

        if (insp.handoverId) {
          const [handover] = await tx
            .select()
            .from(qcPhaseHandovers)
            .where(eq(qcPhaseHandovers.id, insp.handoverId))
            .for('update')
            .limit(1);

          if (!handover) throw ApiError.notFound('Linked phase handover not found');
          if (['PASSED', 'FAILED', 'PARTIALLY_ACCEPTED'].includes(handover.status)) {
            throw ApiError.conflict('Phase handover has already been dispositioned');
          }

          await tx
            .update(qcPhaseHandovers)
            .set({
              releasedQty: formatQty3(roundQty3(Number(handover.releasedQty) + reconciled.acceptedQty)),
              reworkQty: formatQty3(roundQty3(Number(handover.reworkQty) + reconciled.reworkQty)),
              rejectedQty: formatQty3(roundQty3(Number(handover.rejectedQty) + reconciled.rejectedQty)),
              status:
                reconciled.resultingStatus === 'PASSED'
                  ? 'PASSED'
                  : reconciled.resultingStatus === 'PARTIALLY_ACCEPTED'
                    ? 'PARTIALLY_ACCEPTED'
                    : reconciled.resultingStatus === 'REWORK_REQUIRED'
                      ? 'REWORK_REQUIRED'
                      : 'FAILED',
              releasedByUserId: reconciled.acceptedQty > 0 ? actor.userId : null,
              releasedAt: reconciled.acceptedQty > 0 ? now : null,
              updatedAt: now,
            })
            .where(eq(qcPhaseHandovers.id, handover.id));
        }

        // Finalize Inspection Row FIRST so database phase/FG triggers observe approved status & acceptedQty
        const [finalizedInsp] = await tx
          .update(qualityInspections)
          .set({
            status: reconciled.resultingStatus,
            acceptedQty: formatQty3(reconciled.acceptedQty),
            reworkQty: formatQty3(reconciled.reworkQty),
            rejectedQty: formatQty3(reconciled.rejectedQty),
            approvedByUserId: actor.userId,
            approvedAt: now,
            remarks: input.remarks ?? insp.remarks,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(qualityInspections.id, insp.id))
          .returning();

        let releasedToNextPhaseCount = 0;
        let heldForNextPhaseQty = 0;

        if (phaseRow) {
          let updatedReleased = roundQty3(Number(phaseRow.qcReleasedQty));
          let updatedHeld = roundQty3(Number(phaseRow.qcHeldQty ?? 0));
          const updatedRework = roundQty3(
            insp.inspectionType === 'REINSPECTION'
              ? Math.max(0, Number(phaseRow.qcReworkQty) - inspectedQty) + reconciled.reworkQty
              : Number(phaseRow.qcReworkQty) + reconciled.reworkQty,
          );
          const updatedScrap = roundQty3(Number(phaseRow.qcScrapQty) + reconciled.rejectedQty);

          let pendingNextPhaseUpdate: {
            id: string;
            eligibleInputQty: string;
            status: typeof phaseRow.status;
            releasedAt: Date;
          } | null = null;
          let pendingFgEligibilityInsert = false;

          if (reconciled.acceptedQty > 0 && woRow) {
            if (phaseRow.isFinalPhase) {
              releasedToFinishedGoods = true;
              updatedReleased = roundQty3(updatedReleased + reconciled.acceptedQty);
              pendingFgEligibilityInsert = true;
            } else {
              const allPhases = await qualityRepository.listPhasesForWorkOrder(woRow.id, true, tx);
              const nextPhase = allPhases.find((p) => p.phaseNumber > phaseRow!.phaseNumber);
              if (nextPhase) {
                if (['LOCKED', 'RELEASED_TO_PRODUCTION'].includes(nextPhase.status)) {
                  nextPhaseIdReleased = nextPhase.id;
                  releasedToNextPhaseCount = reconciled.acceptedQty;
                  updatedReleased = roundQty3(updatedReleased + reconciled.acceptedQty);
                  const newNextEligible = roundQty3(Number(nextPhase.eligibleInputQty) + reconciled.acceptedQty);
                  pendingNextPhaseUpdate = {
                    id: nextPhase.id,
                    eligibleInputQty: formatQty3(newNextEligible),
                    status: nextPhase.status === 'LOCKED' ? 'RELEASED_TO_PRODUCTION' : nextPhase.status,
                    releasedAt: nextPhase.releasedAt ?? now,
                  };
                } else {
                  // Next phase already started execution with an earlier batch; isolate newly accepted rework qty in qcHeldQty
                  heldForNextPhaseQty = reconciled.acceptedQty;
                  updatedHeld = roundQty3(updatedHeld + reconciled.acceptedQty);
                }
              }
            }
          }

          let nextPhaseStatus = phaseRow.status;
          const phaseEligible = roundQty3(Number(phaseRow.eligibleInputQty));
          const phaseOpScrap = roundQty3(Number(phaseRow.operatorRejectedQty));
          const phaseAccountedTotal = roundQty3(updatedReleased + updatedScrap + phaseOpScrap);
          const phaseAllEligibleAccounted =
            woRow?.ownershipMode === 'MODULE_11_AUTHORITATIVE'
              ? phaseEligible > 0 &&
                phaseAccountedTotal >= phaseEligible - 0.0005 &&
                Math.abs(updatedReleased + updatedScrap - Number(phaseRow.completedGoodQty)) < 0.001
              : reconciled.resultingStatus === 'PASSED' ||
                Math.abs(updatedReleased + updatedScrap - Number(phaseRow.completedGoodQty)) < 0.001;

          if (updatedRework <= 0 && updatedHeld <= 0 && updatedReleased > 0) {
            nextPhaseStatus = phaseAllEligibleAccounted ? 'QC_PASSED' : 'PARTIALLY_RELEASED';
          } else if (updatedReleased > 0 || updatedHeld > 0) {
            nextPhaseStatus = 'PARTIALLY_RELEASED';
          } else if (updatedRework > 0) {
            nextPhaseStatus = 'REWORK_IN_PROGRESS';
          } else {
            nextPhaseStatus = 'QC_FAILED';
          }

          // Update source phase FIRST so prev.qcReleasedQty >= nextPhase.eligibleInputQty holds at every SQL step
          await tx
            .update(qcProductionPhases)
            .set({
              qcReleasedQty: formatQty3(updatedReleased),
              qcHeldQty: formatQty3(updatedHeld),
              qcReworkQty: formatQty3(updatedRework),
              qcScrapQty: formatQty3(updatedScrap),
              status: nextPhaseStatus,
              releasedAt: releasedToNextPhaseCount > 0 || releasedToFinishedGoods ? now : phaseRow.releasedAt,
              updatedAt: now,
            })
            .where(eq(qcProductionPhases.id, phaseRow.id));

          if (pendingNextPhaseUpdate) {
            await tx
              .update(qcProductionPhases)
              .set({
                eligibleInputQty: pendingNextPhaseUpdate.eligibleInputQty,
                status: pendingNextPhaseUpdate.status,
                releasedAt: pendingNextPhaseUpdate.releasedAt,
                updatedAt: now,
              })
              .where(eq(qcProductionPhases.id, pendingNextPhaseUpdate.id));
          }

          if (pendingFgEligibilityInsert && woRow) {
            const requiresCoc = Boolean(phaseRow.inspectionPlanSnapshotJson?.requiresCocOnPass);
            await tx
              .insert(qcFinishedGoodsEligibility)
              .values({
                organizationId: org.id,
                workOrderId: woRow.id,
                finalInspectionId: insp.id,
                certificateId: null,
                eligibleQty: formatQty3(reconciled.acceptedQty),
                status: requiresCoc ? 'HOLD' : 'ELIGIBLE',
                verifiedByUserId: actor.userId,
                verifiedAt: now,
              })
              .onConflictDoNothing({
                target: [
                  qcFinishedGoodsEligibility.workOrderId,
                  qcFinishedGoodsEligibility.finalInspectionId,
                ],
              });

            await tx
              .update(qcProductionWorkOrders)
              .set({
                releasedGoodQty: formatQty3(roundQty3(Number(woRow.releasedGoodQty) + reconciled.acceptedQty)),
                scrapQty: formatQty3(roundQty3(Number(woRow.scrapQty) + reconciled.rejectedQty)),
                reworkPendingQty: formatQty3(
                  roundQty3(
                    insp.inspectionType === 'REINSPECTION'
                      ? Math.max(0, Number(woRow.reworkPendingQty) - inspectedQty) + reconciled.reworkQty
                      : Number(woRow.reworkPendingQty) + reconciled.reworkQty,
                  ),
                ),
                updatedAt: now,
              })
              .where(eq(qcProductionWorkOrders.id, woRow.id));
          }
        }

        // Update Work Order scrap & rework tracking even if not final phase or no accepted qty
        if (woRow && (!phaseRow || !phaseRow.isFinalPhase || reconciled.acceptedQty === 0)) {
          const adjRework =
            insp.inspectionType === 'REINSPECTION'
              ? Math.max(0, Number(woRow.reworkPendingQty) - inspectedQty) + reconciled.reworkQty
              : Number(woRow.reworkPendingQty) + reconciled.reworkQty;
          await tx
            .update(qcProductionWorkOrders)
            .set({
              scrapQty: formatQty3(roundQty3(Number(woRow.scrapQty) + reconciled.rejectedQty)),
              reworkPendingQty: formatQty3(roundQty3(adjRework)),
              updatedAt: now,
            })
            .where(eq(qcProductionWorkOrders.id, woRow.id));
        }

        if (woRow) {
          await syncWorkOrderCompletionIfAccounted(org.id, woRow.id, tx);
        }

        // Raise NCR automatically on any failure/rework/rejection when configured
        if ((reconciled.reworkQty > 0 || reconciled.rejectedQty > 0) && (input.raiseNcrOnFail ?? true)) {
          const ncrNumber = await allocateQualityDocumentNumber('QUALITY_NCR', tx);
          const [ncr] = await tx
            .insert(qualityNcrs)
            .values({
              organizationId: org.id,
              ncrNumber,
              title:
                input.ncrTitle?.trim() ||
                `Non-Conformance on ${insp.inspectionNumber} (${insp.checkpointType})`,
              description:
                input.rejectionReasonDescription?.trim() ||
                input.remarks?.trim() ||
                `Inspection ${insp.inspectionNumber} failed tolerance / acceptance criteria (Rework: ${reconciled.reworkQty}, Rejected: ${reconciled.rejectedQty}).`,
              severity: input.ncrSeverity ?? 'HIGH',
              status: 'OPEN',
              checkpointType: insp.checkpointType,
              workOrderId: insp.workOrderId,
              phaseId: insp.phaseId,
              inspectionId: insp.id,
              vendorId: insp.vendorId,
              partId: insp.partId,
              affectedQty: formatQty3(roundQty3(reconciled.reworkQty + reconciled.rejectedQty)),
              raisedByUserId: actor.userId,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();
          createdNcrId = ncr.id;
        }

        // Record Rejection / Scrap ledger entry
        if (reconciled.rejectedQty > 0) {
          const sourceMap: Record<QcCheckpointType, 'RAW_MATERIAL' | 'CASTING' | 'PLATING' | 'SUBCONTRACT_RETURN' | 'IN_PROCESS' | 'FINAL'> = {
            INCOMING_RAW_MATERIAL: 'RAW_MATERIAL',
            CASTING_RECEIPT: 'CASTING',
            PLATED_PART_RECEIPT: 'PLATING',
            SUBCONTRACT_RETURN: 'SUBCONTRACT_RETURN',
            FIRST_PIECE: 'IN_PROCESS',
            IN_PROCESS_PHASE: 'IN_PROCESS',
            POLISHING_COMPLETION: 'IN_PROCESS',
            FINISHING_COMPLETION: 'IN_PROCESS',
            FINAL_CMM: 'FINAL',
          };

          await tx.insert(qualityRejections).values({
            organizationId: org.id,
            sourceType: insp.reworkOrderId ? 'IN_PROCESS' : sourceMap[insp.checkpointType],
            workOrderId: insp.workOrderId,
            phaseId: insp.phaseId,
            inspectionId: insp.id,
            ncrId: createdNcrId,
            vendorId: insp.vendorId,
            partId: insp.partId,
            rejectedQty: formatQty3(reconciled.rejectedQty),
            uom: woRow?.uom ?? 'NOS',
            reasonCode: input.rejectionReasonCode?.trim().toUpperCase() || 'QC_SPEC_FAIL',
            reasonDescription:
              input.rejectionReasonDescription?.trim() ||
              input.remarks?.trim() ||
              `Rejected during ${insp.inspectionNumber}`,
            disposition: insp.vendorId ? 'RETURN_TO_VENDOR' : 'SCRAP',
            recordedByUserId: actor.userId,
          });
        }

        // Create Rework Order isolating reworkQty
        if (reconciled.reworkQty > 0 && insp.workOrderId) {
          const reworkNumber = await allocateQualityDocumentNumber('QUALITY_REWORK', tx);
          const [rw] = await tx
            .insert(qualityReworkOrders)
            .values({
              organizationId: org.id,
              reworkNumber,
              workOrderId: insp.workOrderId,
              phaseId: insp.phaseId,
              sourceInspectionId: insp.id,
              ncrId: createdNcrId,
              reworkQty: formatQty3(reconciled.reworkQty),
              instructions:
                input.reworkInstructions?.trim() ||
                input.remarks?.trim() ||
                `Rework failed features per ${insp.inspectionNumber} and resubmit for mandatory reinspection.`,
              status: 'OPEN',
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();
          createdReworkOrderId = rw.id;
        }

        const [dispositionRow] = await tx
          .insert(qualityInspectionDispositions)
          .values({
            organizationId: org.id,
            inspectionId: insp.id,
            handoverId: insp.handoverId,
            decision: input.decision,
            acceptedQty: formatQty3(reconciled.acceptedQty),
            reworkQty: formatQty3(reconciled.reworkQty),
            rejectedQty: formatQty3(reconciled.rejectedQty),
            releasedToNextPhaseId: nextPhaseIdReleased,
            releasedToFinishedGoods,
            ncrId: createdNcrId,
            remarks: input.remarks ?? null,
            decidedByUserId: actor.userId,
            decidedAt: now,
          })
          .returning();

        // Update linked rework order status carefully so remaining batches or sibling reinspections are never prematurely closed
        if (insp.reworkOrderId) {
          const [lockedRw] = await tx
            .select()
            .from(qualityReworkOrders)
            .where(eq(qualityReworkOrders.id, insp.reworkOrderId))
            .for('update')
            .limit(1);

          if (lockedRw) {
            const rwRemaining = roundQty3(
              Number(lockedRw.reworkQty) -
                Number(lockedRw.completedReworkQty) -
                Number(lockedRw.scrapDuringReworkQty),
            );
            const openSiblingReinsps = await tx
              .select({ id: qualityInspections.id })
              .from(qualityInspections)
              .where(
                and(
                  eq(qualityInspections.reworkOrderId, lockedRw.id),
                  ne(qualityInspections.id, insp.id),
                  inArray(qualityInspections.status, ['PENDING', 'IN_PROGRESS', 'SUBMITTED']),
                ),
              )
              .limit(1);

            const nextRwStatus =
              rwRemaining > 0.0005
                ? 'IN_PROGRESS'
                : openSiblingReinsps.length > 0
                  ? 'COMPLETED_AWAITING_REINSPECTION'
                  : 'REINSPECTED';

            await tx
              .update(qualityReworkOrders)
              .set({ status: nextRwStatus, updatedBy: actor.userId, updatedAt: now })
              .where(eq(qualityReworkOrders.id, lockedRw.id));
          }
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_INSPECTION_DISPOSITIONED',
            module: 'quality',
            entityType: 'quality_inspection',
            entityId: insp.id,
            updatedValues: {
              inspectionNumber: insp.inspectionNumber,
              decision: input.decision,
              resultingStatus: reconciled.resultingStatus,
              acceptedQty: reconciled.acceptedQty,
              reworkQty: reconciled.reworkQty,
              rejectedQty: reconciled.rejectedQty,
              releasedToNextPhaseId: nextPhaseIdReleased,
              releasedToFinishedGoods,
              ncrId: createdNcrId,
              reworkOrderId: createdReworkOrderId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        if (woRow) {
          await syncModule11FromQualityTx(tx, woRow.id, actor.userId);
        }

        return {
          inspection: finalizedInsp,
          disposition: dispositionRow,
          releasedToNextPhaseId: nextPhaseIdReleased,
          heldForNextPhaseQty,
          releasedToFinishedGoods,
          ncrId: createdNcrId,
          reworkOrderId: createdReworkOrderId,
        };
      });
    },

    // ---- Certificates of Conformance (COC) ----

    async listCertificates(
      actor: QualityActorContext,
      filters: { page: number; limit: number; workOrderId?: string; status?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listCertificates(org.id, filters);
    },

    async issueCertificate(
      actor: QualityActorContext,
      input: { inspectionId: string; remarks?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const insp = await qualityRepository.findInspectionById(org.id, input.inspectionId, true, tx);
        if (!insp) throw ApiError.notFound('Quality inspection not found');

        if (!['PASSED', 'PARTIALLY_ACCEPTED'].includes(insp.status) || Number(insp.acceptedQty) <= 0) {
          throw ApiError.conflict(
            'Certificate of Conformance can only be issued after a PASSED or PARTIALLY_ACCEPTED final inspection with acceptedQty > 0',
          );
        }
        if (!insp.workOrderId) {
          throw ApiError.badRequest('Inspection must belong to a Work Order to issue a Certificate of Conformance');
        }
        if (insp.phaseId) {
          const ph = await qualityRepository.findPhaseById(org.id, insp.phaseId, false, tx);
          if (ph && !ph.isFinalPhase && insp.checkpointType !== 'FINAL_CMM') {
            throw ApiError.conflict(
              'Certificate of Conformance can only be issued for final phase or FINAL_CMM inspection',
            );
          }
        }

        const wo = await qualityRepository.findWorkOrderById(org.id, insp.workOrderId, false, tx);
        if (!wo) throw ApiError.notFound('Work order not found');

        const existingIssuedCert = await tx
          .select({ id: qualityCertificates.id })
          .from(qualityCertificates)
          .where(
            and(
              eq(qualityCertificates.inspectionId, insp.id),
              eq(qualityCertificates.status, 'ISSUED'),
            ),
          )
          .limit(1);
        if (existingIssuedCert.length > 0) {
          throw ApiError.conflict(
            'An active Certificate of Conformance is already issued for this inspection',
          );
        }

        // Ensure no pending unreviewed calibration impact blocks this inspection
        const pendingImpacts = await tx
          .select({ id: schema.qualityCalibrationImpactReviews.id })
          .from(schema.qualityCalibrationImpactReviews)
          .where(
            and(
              eq(schema.qualityCalibrationImpactReviews.organizationId, org.id),
              eq(schema.qualityCalibrationImpactReviews.inspectionId, insp.id),
              eq(schema.qualityCalibrationImpactReviews.status, 'PENDING_REVIEW'),
            ),
          )
          .limit(1);
        if (pendingImpacts.length > 0) {
          throw ApiError.conflict(
            'Cannot issue Certificate of Conformance while inspection has a PENDING_REVIEW calibration impact alert',
          );
        }

        const measurements = await qualityRepository.listMeasurementsForInspection(insp.id, tx);
        const byChar = new Map<number, typeof measurements>();
        for (const m of measurements) {
          const list = byChar.get(m.characteristicSequence) ?? [];
          list.push(m);
          byChar.set(m.characteristicSequence, list);
        }

        let salesOrderNumber: string | null = null;
        let customerName: string | null = null;
        if (wo.salesOrderId) {
          const [so] = await tx
            .select({
              orderNumber: salesOrderHeaders.salesOrderNumber,
              customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
            })
            .from(salesOrderHeaders)
            .where(eq(salesOrderHeaders.id, wo.salesOrderId))
            .limit(1);
          salesOrderNumber = so?.orderNumber ?? null;
          customerName = so?.customerNameSnapshot ?? null;
        }

        const issuerName = await qualityRepository.findUserDisplayName(actor.userId, tx);
        const issuedAt = new Date();

        const summary: CocSummarySnapshot = {
          workOrderNumber: wo.workOrderNumber,
          partNumber: wo.partNumberSnapshot,
          partDescription: wo.partDescriptionSnapshot,
          customerName,
          salesOrderNumber,
          inspectionNumber: insp.inspectionNumber,
          lotNumber: insp.lotNumber ?? wo.lotNumber,
          certifiedQty: insp.acceptedQty,
          uom: wo.uom,
          measurementSummary: insp.characteristicsSnapshotJson.map((ch) => {
            const rows = byChar.get(ch.sequenceNumber) ?? [];
            const vals = rows.map((r) =>
              ch.dataType === 'NUMERIC' ? (r.measuredNumericValue ?? '-') : r.measuredPass ? 'PASS' : 'FAIL',
            );
            const allOk = rows.length > 0 && rows.every((r) => r.isWithinTolerance);
            return {
              characteristicName: ch.characteristicName,
              specificationText: ch.specificationText,
              lowerLimit: ch.lowerLimit,
              upperLimit: ch.upperLimit,
              uom: ch.uom,
              measuredSummary: vals.length > 0 ? vals.join(', ') : 'Approved',
              isWithinTolerance: allOk || rows.length === 0,
            };
          }),
          issuedByName: issuerName,
          issuedAtIso: issuedAt.toISOString(),
        };

        const certificateNumber = await allocateQualityDocumentNumber('QUALITY_COC', tx);
        const [cert] = await tx
          .insert(qualityCertificates)
          .values({
            organizationId: org.id,
            certificateNumber,
            revisionNumber: 1,
            workOrderId: wo.id,
            inspectionId: insp.id,
            partId: wo.partId,
            salesOrderId: wo.salesOrderId,
            lotNumber: insp.lotNumber ?? wo.lotNumber,
            certifiedQty: insp.acceptedQty,
            uom: wo.uom,
            status: 'ISSUED',
            summaryJson: summary,
            issuedByUserId: actor.userId,
            issuedAt,
          })
          .returning()
          .catch((err) => {
            qualityRepository.mapPgQualityError(err);
            throw err;
          });

        // Activate Finished Goods & Dispatch Eligibility once COC is issued without reverting DISPATCHED records
        await tx
          .update(qcFinishedGoodsEligibility)
          .set({
            certificateId: cert.id,
            status: 'ELIGIBLE',
            updatedAt: issuedAt,
          })
          .where(
            and(
              eq(qcFinishedGoodsEligibility.workOrderId, wo.id),
              eq(qcFinishedGoodsEligibility.finalInspectionId, insp.id),
              eq(qcFinishedGoodsEligibility.status, 'HOLD'),
            ),
          );

        await tx
          .update(qcFinishedGoodsEligibility)
          .set({
            certificateId: cert.id,
            updatedAt: issuedAt,
          })
          .where(
            and(
              eq(qcFinishedGoodsEligibility.workOrderId, wo.id),
              eq(qcFinishedGoodsEligibility.finalInspectionId, insp.id),
              eq(qcFinishedGoodsEligibility.status, 'ELIGIBLE'),
              isNull(qcFinishedGoodsEligibility.certificateId),
            ),
          );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_COC_ISSUED',
            module: 'quality',
            entityType: 'quality_certificate',
            entityId: cert.id,
            updatedValues: {
              certificateNumber: cert.certificateNumber,
              workOrderNumber: wo.workOrderNumber,
              inspectionNumber: insp.inspectionNumber,
              certifiedQty: cert.certifiedQty,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return cert;
      });
    },

    async downloadCertificatePdf(actor: QualityActorContext, certificateId: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const cert = await qualityRepository.findCertificateById(org.id, certificateId);
      if (!cert) throw ApiError.notFound('Certificate of Conformance not found');
      if (cert.status === 'REVOKED') {
        throw ApiError.conflict('Cannot download a REVOKED Certificate of Conformance');
      }

      const buffer = await renderCertificateOfConformancePdfBuffer({
        organizationName: org.name,
        certificateNumber: cert.certificateNumber,
        revisionNumber: cert.revisionNumber,
        summary: cert.summaryJson,
      });

      return {
        fileName: buildSafeQualityCocFilename(cert.certificateNumber, cert.revisionNumber),
        mimeType: 'application/pdf' as const,
        buffer,
      };
    },
  };
}

export const qualityInspectionService = createQualityInspectionService();
