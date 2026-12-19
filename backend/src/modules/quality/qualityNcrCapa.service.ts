import { and, eq } from 'drizzle-orm';
import { schema, withTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { allocateQualityDocumentNumber } from './quality.helpers.js';
import { qualityRepository } from './quality.repository.js';
import { formatQty3 } from './qualityToleranceEngine.js';
import type {
  QcCapaType,
  QcCheckpointType,
  QcFishboneCategory,
  QcNcrSeverity,
  QcRejectionDisposition,
  QcRejectionSource,
  QualityActorContext,
} from './quality.types.js';

const {
  qualityCapas,
  qualityNcrFiveWhySteps,
  qualityNcrs,
  qualityRejections,
} = schema;

export function createQualityNcrCapaService() {
  return {
    async listRejections(
      actor: QualityActorContext,
      filters: { page: number; limit: number; sourceType?: string; vendorId?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listRejections(org.id, filters);
    },

    async createRejection(
      actor: QualityActorContext,
      input: {
        sourceType: QcRejectionSource;
        workOrderId?: string | null;
        phaseId?: string | null;
        inspectionId?: string | null;
        vendorId?: string | null;
        partId?: string | null;
        rejectedQty: number;
        uom: string;
        reasonCode: string;
        reasonDescription: string;
        disposition: QcRejectionDisposition;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [created] = await tx
          .insert(qualityRejections)
          .values({
            organizationId: org.id,
            sourceType: input.sourceType,
            workOrderId: input.workOrderId ?? null,
            phaseId: input.phaseId ?? null,
            inspectionId: input.inspectionId ?? null,
            vendorId: input.vendorId ?? null,
            partId: input.partId ?? null,
            rejectedQty: formatQty3(input.rejectedQty),
            uom: input.uom,
            reasonCode: input.reasonCode.trim().toUpperCase(),
            reasonDescription: input.reasonDescription,
            disposition: input.disposition,
            recordedByUserId: actor.userId,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_REJECTION_RECORDED',
            module: 'quality',
            entityType: 'quality_rejection',
            entityId: created.id,
            updatedValues: {
              sourceType: created.sourceType,
              vendorId: created.vendorId,
              rejectedQty: created.rejectedQty,
              reasonCode: created.reasonCode,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async getVendorQualityScorecard(actor: QualityActorContext, vendorId?: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.getVendorQualityScorecard(org.id, vendorId);
    },

    async listNcrs(
      actor: QualityActorContext,
      filters: { page: number; limit: number; status?: string; search?: string; vendorId?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listNcrs(org.id, filters);
    },

    async getNcrDetail(actor: QualityActorContext, ncrId: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const detail = await qualityRepository.findNcrDetail(org.id, ncrId);
      if (!detail) throw ApiError.notFound('Non-Conformance Report not found');
      return detail;
    },

    async createNcr(
      actor: QualityActorContext,
      input: {
        title: string;
        description: string;
        severity: QcNcrSeverity;
        checkpointType: QcCheckpointType;
        workOrderId?: string | null;
        phaseId?: string | null;
        inspectionId?: string | null;
        vendorId?: string | null;
        partId?: string | null;
        affectedQty: number;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const ncrNumber = await allocateQualityDocumentNumber('QUALITY_NCR', tx);

        const [created] = await tx
          .insert(qualityNcrs)
          .values({
            organizationId: org.id,
            ncrNumber,
            title: input.title,
            description: input.description,
            severity: input.severity,
            status: 'OPEN',
            checkpointType: input.checkpointType,
            workOrderId: input.workOrderId ?? null,
            phaseId: input.phaseId ?? null,
            inspectionId: input.inspectionId ?? null,
            vendorId: input.vendorId ?? null,
            partId: input.partId ?? null,
            affectedQty: formatQty3(input.affectedQty),
            raisedByUserId: actor.userId,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_NCR_CREATED',
            module: 'quality',
            entityType: 'quality_ncr',
            entityId: created.id,
            updatedValues: { ncrNumber: created.ncrNumber, severity: created.severity, affectedQty: created.affectedQty },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async recordContainment(actor: QualityActorContext, ncrId: string, containmentAction: string) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const detail = await qualityRepository.findNcrDetail(org.id, ncrId, true, tx);
        if (!detail) throw ApiError.notFound('NCR not found');
        if (detail.ncr.status === 'CLOSED') {
          throw ApiError.conflict('Cannot modify a CLOSED NCR');
        }

        const now = new Date();
        const [updated] = await tx
          .update(qualityNcrs)
          .set({
            containmentAction,
            containedByUserId: actor.userId,
            containedAt: now,
            status: detail.ncr.status === 'OPEN' ? 'CONTAINED' : detail.ncr.status,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(qualityNcrs.id, ncrId))
          .returning();

        return updated;
      });
    },

    async upsertFiveWhySteps(
      actor: QualityActorContext,
      ncrId: string,
      steps: Array<{
        whyLevel: number;
        questionPrompt: string;
        answerText: string;
        evidenceNotes?: string | null;
      }>,
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const detail = await qualityRepository.findNcrDetail(org.id, ncrId, true, tx);
        if (!detail) throw ApiError.notFound('NCR not found');
        if (detail.ncr.status === 'CLOSED') {
          throw ApiError.conflict('Cannot update 5-Why analysis on a CLOSED NCR');
        }

        for (const s of steps) {
          await tx
            .insert(qualityNcrFiveWhySteps)
            .values({
              organizationId: org.id,
              ncrId,
              whyLevel: s.whyLevel,
              questionPrompt: s.questionPrompt,
              answerText: s.answerText,
              evidenceNotes: s.evidenceNotes ?? null,
              createdBy: actor.userId,
            })
            .onConflictDoUpdate({
              target: [qualityNcrFiveWhySteps.ncrId, qualityNcrFiveWhySteps.whyLevel],
              set: {
                questionPrompt: s.questionPrompt,
                answerText: s.answerText,
                evidenceNotes: s.evidenceNotes ?? null,
              },
            });
        }

        if (['OPEN', 'CONTAINED'].includes(detail.ncr.status)) {
          await tx
            .update(qualityNcrs)
            .set({ status: 'ROOT_CAUSE_ANALYSIS', updatedBy: actor.userId, updatedAt: new Date() })
            .where(eq(qualityNcrs.id, ncrId));
        }

        return qualityRepository.findNcrDetail(org.id, ncrId, false, tx);
      });
    },

    async updateRootCauseAndFishbone(
      actor: QualityActorContext,
      ncrId: string,
      input: {
        fishboneCategory: QcFishboneCategory;
        rootCauseSummary: string;
        dispositionNotes?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const detail = await qualityRepository.findNcrDetail(org.id, ncrId, true, tx);
        if (!detail) throw ApiError.notFound('NCR not found');
        if (detail.ncr.status === 'CLOSED') throw ApiError.conflict('NCR is already CLOSED');

        const [updated] = await tx
          .update(qualityNcrs)
          .set({
            fishboneCategory: input.fishboneCategory,
            rootCauseSummary: input.rootCauseSummary,
            dispositionNotes: input.dispositionNotes ?? detail.ncr.dispositionNotes,
            status: ['OPEN', 'CONTAINED'].includes(detail.ncr.status)
              ? 'ROOT_CAUSE_ANALYSIS'
              : detail.ncr.status,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(qualityNcrs.id, ncrId))
          .returning();

        return updated;
      });
    },

    async listCapas(actor: QualityActorContext, filters: { page: number; limit: number; status?: string }) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listCapas(org.id, filters);
    },

    async createCapa(
      actor: QualityActorContext,
      input: {
        ncrId: string;
        capaType: QcCapaType;
        title: string;
        actionPlan: string;
        ownerEmployeeId?: string | null;
        ownerUserId?: string | null;
        targetDate: string;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const detail = await qualityRepository.findNcrDetail(org.id, input.ncrId, true, tx);
        if (!detail) throw ApiError.notFound('NCR not found');
        if (detail.ncr.status === 'CLOSED') throw ApiError.conflict('Cannot add CAPA to a CLOSED NCR');

        const capaNumber = await allocateQualityDocumentNumber('QUALITY_CAPA', tx);
        const [capa] = await tx
          .insert(qualityCapas)
          .values({
            organizationId: org.id,
            capaNumber,
            ncrId: detail.ncr.id,
            capaType: input.capaType,
            title: input.title,
            actionPlan: input.actionPlan,
            ownerEmployeeId: input.ownerEmployeeId ?? null,
            ownerUserId: input.ownerUserId ?? null,
            targetDate: input.targetDate,
            status: 'OPEN',
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx
          .update(qualityNcrs)
          .set({ status: 'CAPA_IN_PROGRESS', updatedBy: actor.userId, updatedAt: new Date() })
          .where(eq(qualityNcrs.id, detail.ncr.id));

        return capa;
      });
    },

    async completeCapa(actor: QualityActorContext, capaId: string, implementationNotes: string) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [capa] = await tx
          .select()
          .from(qualityCapas)
          .where(and(eq(qualityCapas.id, capaId), eq(qualityCapas.organizationId, org.id)))
          .for('update')
          .limit(1);
        if (!capa) throw ApiError.notFound('CAPA not found');
        if (!['OPEN', 'IN_PROGRESS', 'INEFFECTIVE'].includes(capa.status)) {
          throw ApiError.conflict(`CAPA ${capa.capaNumber} cannot be marked complete from ${capa.status}`);
        }

        const [updated] = await tx
          .update(qualityCapas)
          .set({
            status: 'PENDING_VERIFICATION',
            implementationNotes,
            completedAt: new Date(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(qualityCapas.id, capa.id))
          .returning();

        return updated;
      });
    },

    async verifyCapa(
      actor: QualityActorContext,
      capaId: string,
      input: { effectivenessResult: 'EFFECTIVE' | 'INEFFECTIVE'; verificationNotes: string },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [capa] = await tx
          .select()
          .from(qualityCapas)
          .where(and(eq(qualityCapas.id, capaId), eq(qualityCapas.organizationId, org.id)))
          .for('update')
          .limit(1);
        if (!capa) throw ApiError.notFound('CAPA not found');
        if (capa.status !== 'PENDING_VERIFICATION') {
          throw ApiError.conflict('CAPA must be PENDING_VERIFICATION before verification');
        }

        const now = new Date();
        const nextStatus = input.effectivenessResult === 'EFFECTIVE' ? 'VERIFIED_EFFECTIVE' : 'INEFFECTIVE';
        const [updated] = await tx
          .update(qualityCapas)
          .set({
            status: nextStatus,
            effectivenessResult: input.effectivenessResult,
            verificationNotes: input.verificationNotes,
            verifiedByUserId: actor.userId,
            verifiedAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(qualityCapas.id, capa.id))
          .returning();

        return updated;
      });
    },

    async closeNcr(actor: QualityActorContext, ncrId: string, dispositionNotes?: string) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const detail = await qualityRepository.findNcrDetail(org.id, ncrId, true, tx);
        if (!detail) throw ApiError.notFound('NCR not found');
        if (detail.ncr.status === 'CLOSED') {
          throw ApiError.conflict('NCR is already CLOSED');
        }

        if (!detail.ncr.containmentAction || detail.ncr.containmentAction.trim().length < 5) {
          throw ApiError.conflict('Cannot close NCR: containment action must be recorded first');
        }
        if (detail.fiveWhySteps.length === 0) {
          throw ApiError.conflict('Cannot close NCR: at least one 5-Why root cause step is required');
        }
        if (!detail.ncr.fishboneCategory || !detail.ncr.rootCauseSummary) {
          throw ApiError.conflict(
            'Cannot close NCR: Fishbone category and root cause summary are required before closure',
          );
        }
        if (detail.capas.length === 0) {
          throw ApiError.conflict('Cannot close NCR: at least one CAPA must be created and verified effective');
        }
        const unverifiedCapa = detail.capas.find(
          (c) => !['VERIFIED_EFFECTIVE', 'CLOSED'].includes(c.status),
        );
        if (unverifiedCapa) {
          throw ApiError.conflict(
            `Cannot close NCR: CAPA ${unverifiedCapa.capaNumber} is ${unverifiedCapa.status} and must be VERIFIED_EFFECTIVE`,
          );
        }

        const now = new Date();
        const [closed] = await tx
          .update(qualityNcrs)
          .set({
            status: 'CLOSED',
            dispositionNotes: dispositionNotes ?? detail.ncr.dispositionNotes,
            closedByUserId: actor.userId,
            closedAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(qualityNcrs.id, ncrId))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_NCR_CLOSED',
            module: 'quality',
            entityType: 'quality_ncr',
            entityId: closed.id,
            updatedValues: { ncrNumber: closed.ncrNumber, fishboneCategory: closed.fishboneCategory },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return closed;
      });
    },
  };
}

export const qualityNcrCapaService = createQualityNcrCapaService();
