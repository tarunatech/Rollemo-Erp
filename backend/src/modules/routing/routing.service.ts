import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, schema, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import {
  buildSafeContentDisposition,
  documentRepository,
  getDefaultLocalStorageProvider,
} from '../documents/index.js';
import { createAuthoritativeWorkOrderTx } from '../production/production.service.js';
import type { QcCheckpointType } from '../quality/quality.types.js';
import { getOrganizationTodayIsoDate } from '../quality/qualityToleranceEngine.js';
import { routingRepository } from './routing.repository.js';
import type {
  RoutingActorContext,
  RoutingOperationInput,
  RoutingRevisionStatus,
} from './routing.types.js';

const {
  bomHeaders,
  bomRevisions,
  documents,
  engineeringDrawingRevisions,
  machineCategories,
  machines,
  parts,
  qualityGates,
  qualityInspectionPlans,
  routingHeaders,
  routingOperationDocuments,
  routingOperationEligibleMachines,
  routingOperationSkills,
  routingOperations,
  routingProductionSnapshots,
  routingRevisions,
  skillDefinitions,
  skillProficiencyLevels,
} = schema;

async function allocateRoutingNumber(tx: DatabaseTransaction): Promise<string> {
  const def = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === 'ROUTING');
  if (def) {
    await tx.execute(sql`
      INSERT INTO document_sequences (document_type, prefix, next_number, padding, reset_cycle, current_period, is_active)
      VALUES (${def.documentType}, ${def.prefix}, 1, ${def.padding}, ${def.resetCycle}, to_char(CURRENT_DATE, 'YYYY'), true)
      ON CONFLICT (document_type) DO NOTHING
    `);
  }
  const { documentNumber } = await documentSequenceService.allocateNextNumber('ROUTING', { tx });
  return documentNumber;
}

function isActorSuperAdmin(actor: RoutingActorContext): boolean {
  const roles = actor.authenticatedUser?.roles ?? [];
  const perms = actor.authenticatedUser?.permissions ?? [];
  return roles.some((r) => r.code === 'SUPER_ADMIN') || perms.includes('*');
}

function toFixedStr(val: number | null | undefined, scale: number): string | null {
  if (val === null || val === undefined) return null;
  return val.toFixed(scale);
}

async function validateAndPersistOperationResources(
  orgId: string,
  operationId: string,
  machineCategoryId: string | null | undefined,
  input: Pick<RoutingOperationInput, 'eligibleMachines' | 'requiredSkills'>,
  tx: DatabaseTransaction,
) {
  if (input.eligibleMachines) {
    await tx
      .delete(routingOperationEligibleMachines)
      .where(eq(routingOperationEligibleMachines.routingOperationId, operationId));

    const seenMachines = new Set<string>();
    for (const em of input.eligibleMachines) {
      if (seenMachines.has(em.machineId)) {
        throw ApiError.badRequest('Duplicate machineId in eligibleMachines');
      }
      seenMachines.add(em.machineId);

      const [mach] = await tx
        .select()
        .from(machines)
        .where(eq(machines.id, em.machineId))
        .limit(1);
      if (!mach) throw ApiError.notFound(`Machine ${em.machineId} not found`);
      if (!mach.isActive || mach.status === 'RETIRED') {
        throw ApiError.conflict(`Machine ${mach.machineCode} is inactive or RETIRED and cannot be assigned`);
      }
      if (machineCategoryId && mach.categoryId !== machineCategoryId) {
        throw ApiError.badRequest(
          `Machine ${mach.machineCode} does not belong to the selected machine category`,
        );
      }

      await tx.insert(routingOperationEligibleMachines).values({
        organizationId: orgId,
        routingOperationId: operationId,
        machineId: em.machineId,
        isPreferred: Boolean(em.isPreferred),
        notes: em.notes ?? null,
      });
    }
  }

  if (input.requiredSkills) {
    await tx
      .delete(routingOperationSkills)
      .where(eq(routingOperationSkills.routingOperationId, operationId));

    const seenSkills = new Set<string>();
    for (const sk of input.requiredSkills) {
      if (seenSkills.has(sk.skillId)) {
        throw ApiError.badRequest('Duplicate skillId in requiredSkills');
      }
      seenSkills.add(sk.skillId);

      const [skillDef] = await tx
        .select()
        .from(skillDefinitions)
        .where(eq(skillDefinitions.id, sk.skillId))
        .limit(1);
      if (!skillDef) throw ApiError.notFound(`Skill ${sk.skillId} not found`);
      if (!skillDef.isActive) {
        throw ApiError.conflict(`Skill ${skillDef.skillCode} is inactive`);
      }

      if (sk.minimumLevelId) {
        const [lvl] = await tx
          .select()
          .from(skillProficiencyLevels)
          .where(eq(skillProficiencyLevels.id, sk.minimumLevelId))
          .limit(1);
        if (!lvl) throw ApiError.notFound('Minimum proficiency level not found');
        if (lvl.scaleId !== skillDef.proficiencyScaleId) {
          throw ApiError.badRequest(
            `Proficiency level ${lvl.levelCode} does not belong to skill ${skillDef.skillCode}'s scale`,
          );
        }
      }

      await tx.insert(routingOperationSkills).values({
        organizationId: orgId,
        routingOperationId: operationId,
        skillId: sk.skillId,
        minimumLevelId: sk.minimumLevelId ?? null,
        isMandatory: sk.isMandatory ?? true,
        notes: sk.notes ?? null,
      });
    }
  }
}

async function assertBomRevisionMatchesPart(
  tx: DatabaseTransaction,
  bomRevisionId: string,
  partId: string,
  expectedBomId?: string | null,
) {
  const [bRev] = await tx
    .select({
      id: bomRevisions.id,
      bomId: bomRevisions.bomId,
      parentPartId: bomHeaders.parentPartId,
    })
    .from(bomRevisions)
    .innerJoin(bomHeaders, eq(bomRevisions.bomId, bomHeaders.id))
    .where(eq(bomRevisions.id, bomRevisionId))
    .limit(1);
  if (!bRev) throw ApiError.notFound('BOM revision not found');
  if (bRev.parentPartId !== partId) {
    throw ApiError.badRequest('BOM revision belongs to a different part');
  }
  if (expectedBomId && bRev.bomId !== expectedBomId) {
    throw ApiError.badRequest('BOM revision does not belong to selected BOM header');
  }
}

async function assertRevisionActiveOpsRequireQc(
  tx: DatabaseTransaction,
  routingRevisionId: string,
  actionLabel: string,
) {
  const nonQcActiveOps = await tx
    .select({ operationCode: routingOperations.operationCode })
    .from(routingOperations)
    .where(
      and(
        eq(routingOperations.routingRevisionId, routingRevisionId),
        eq(routingOperations.isActive, true),
        eq(routingOperations.isQcRequired, false),
      ),
    );
  if (nonQcActiveOps.length > 0) {
    throw ApiError.conflict(
      `Operation ${nonQcActiveOps[0].operationCode} does not have mandatory QC enabled and cannot be ${actionLabel}; clone into a new draft revision or enable QC verification first`,
    );
  }
}

async function validateOperationMasterReferences(
  orgId: string,
  op: RoutingOperationInput,
  tx: DatabaseTransaction,
) {
  if (op.isQcRequired === false) {
    throw ApiError.badRequest(
      `Operation ${op.operationCode.trim().toUpperCase()} requires mandatory Quality Control verification before releasing the next phase`,
    );
  }
  if (op.machineCategoryId) {
    const [cat] = await tx
      .select({ id: machineCategories.id, isActive: machineCategories.isActive })
      .from(machineCategories)
      .where(eq(machineCategories.id, op.machineCategoryId))
      .limit(1);
    if (!cat || !cat.isActive) {
      throw ApiError.badRequest('Selected machine category is missing or inactive');
    }
  }
  if (op.qualityGateId) {
    const [gate] = await tx
      .select({ id: qualityGates.id, isActive: qualityGates.isActive })
      .from(qualityGates)
      .where(and(eq(qualityGates.id, op.qualityGateId), eq(qualityGates.organizationId, orgId)))
      .limit(1);
    if (!gate || !gate.isActive) {
      throw ApiError.badRequest('Selected quality gate is missing or inactive');
    }
  }
  if (op.inspectionPlanId) {
    const [plan] = await tx
      .select({ id: qualityInspectionPlans.id, isActive: qualityInspectionPlans.isActive })
      .from(qualityInspectionPlans)
      .where(
        and(
          eq(qualityInspectionPlans.id, op.inspectionPlanId),
          eq(qualityInspectionPlans.organizationId, orgId),
        ),
      )
      .limit(1);
    if (!plan || !plan.isActive) {
      throw ApiError.badRequest('Selected inspection plan is missing or inactive');
    }
  }
}

export function createRoutingService() {
  return {
    async getLookups(actor: RoutingActorContext) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      return routingRepository.getLookupCatalog(org.id);
    },

    async listRoutings(
      actor: RoutingActorContext,
      filters: {
        page: number;
        limit: number;
        search?: string;
        partId?: string;
        status?: RoutingRevisionStatus;
        effectiveState?: 'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED';
        isActive?: boolean;
      },
    ) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      const todayIso = getOrganizationTodayIsoDate(org.timezone);
      return routingRepository.listRoutings(org.id, filters, todayIso);
    },

    async getRoutingDetail(
      actor: RoutingActorContext,
      routingId: string,
      revisionId?: string,
    ) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      const detail = await routingRepository.findRoutingDetail(org.id, routingId, revisionId);
      if (!detail) throw ApiError.notFound('Manufacturing routing not found');
      return detail;
    },

    async createRouting(
      actor: RoutingActorContext,
      input: {
        routingCode?: string;
        routingName: string;
        partId: string;
        bomId?: string | null;
        bomRevisionId?: string | null;
        description?: string | null;
        manufacturingInstructions?: string | null;
        isDefaultForPart?: boolean;
        effectiveFrom?: string | null;
        effectiveTo?: string | null;
        notes?: string | null;
        operations?: RoutingOperationInput[];
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);

        const [part] = await tx
          .select()
          .from(parts)
          .where(eq(parts.id, input.partId))
          .limit(1);
        if (!part) throw ApiError.notFound('Part master record not found');
        if (!part.isActive) {
          throw ApiError.conflict(`Part ${part.partNumber} is inactive and cannot receive a routing`);
        }

        if (input.bomId) {
          const [bom] = await tx
            .select()
            .from(bomHeaders)
            .where(eq(bomHeaders.id, input.bomId))
            .limit(1);
          if (!bom) throw ApiError.notFound('BOM header not found');
          if (bom.parentPartId !== part.id) {
            throw ApiError.badRequest(
              `BOM ${bom.bomNumber} belongs to another part and cannot link to ${part.partNumber}`,
            );
          }
        }
        if (input.bomRevisionId) {
          await assertBomRevisionMatchesPart(tx, input.bomRevisionId, part.id, input.bomId);
        }

        const routingCode = input.routingCode
          ? input.routingCode.trim().toUpperCase()
          : await allocateRoutingNumber(tx);

        const [header] = await tx
          .insert(routingHeaders)
          .values({
            organizationId: org.id,
            routingCode,
            routingName: input.routingName.trim(),
            partId: part.id,
            bomId: input.bomId ?? null,
            description: input.description ?? null,
            manufacturingInstructions: input.manufacturingInstructions ?? null,
            isDefaultForPart: Boolean(input.isDefaultForPart),
            isActive: true,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning()
          .catch((err) => {
            routingRepository.mapPgRoutingError(err);
            throw err;
          });

        const [rev1] = await tx
          .insert(routingRevisions)
          .values({
            organizationId: org.id,
            routingId: header.id,
            revisionNumber: 1,
            bomRevisionId: input.bomRevisionId ?? null,
            status: 'DRAFT',
            effectiveFrom: input.effectiveFrom ?? null,
            effectiveTo: input.effectiveTo ?? null,
            notes: input.notes ?? null,
            changeSummary: 'Initial draft routing revision',
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        const opsInput = input.operations ?? [];
        const seqSet = new Set<number>();
        const activeSeqSet = new Set<number>();
        const codeSet = new Set<string>();
        for (const op of opsInput) {
          const normCode = op.operationCode.trim().toUpperCase();
          if (seqSet.has(op.operationSequence)) {
            throw ApiError.badRequest(`Duplicate operationSequence ${op.operationSequence}`);
          }
          if (codeSet.has(normCode)) {
            throw ApiError.badRequest(`Duplicate operationCode ${normCode}`);
          }
          seqSet.add(op.operationSequence);
          if (op.isActive ?? true) {
            activeSeqSet.add(op.operationSequence);
          }
          codeSet.add(normCode);
        }

        for (const op of opsInput) {
          const normCode = op.operationCode.trim().toUpperCase();
          if (
            op.dependsOnOperationSequence !== null &&
            op.dependsOnOperationSequence !== undefined &&
            (op.dependsOnOperationSequence >= op.operationSequence ||
              !activeSeqSet.has(op.dependsOnOperationSequence))
          ) {
            throw ApiError.badRequest(
              `Operation ${normCode} depends on sequence ${op.dependsOnOperationSequence}, which does not precede it or is inactive`,
            );
          }

          await validateOperationMasterReferences(org.id, op, tx);

          const [createdOp] = await tx
            .insert(routingOperations)
            .values({
              organizationId: org.id,
              routingRevisionId: rev1.id,
              operationSequence: op.operationSequence,
              operationCode: normCode,
              operationName: op.operationName.trim(),
              workInstructions: op.workInstructions ?? null,
              machineCategoryId: op.machineCategoryId ?? null,
              setupTime: toFixedStr(op.setupTime, 3),
              cycleTime: toFixedStr(op.cycleTime, 3),
              timeUnit: op.timeUnit ?? 'MINUTES',
              expectedOutputBasis: op.expectedOutputBasis ?? 'PER_PIECE',
              expectedOutputQty: (op.expectedOutputQty ?? 1).toFixed(3),
              inputOutputRatio: (op.inputOutputRatio ?? 1).toFixed(4),
              dependsOnOperationSequence: op.dependsOnOperationSequence ?? null,
              isQcRequired: true,
              checkpointType: (op.checkpointType ?? 'IN_PROCESS_PHASE') as QcCheckpointType,
              qualityGateId: op.qualityGateId ?? null,
              inspectionPlanId: op.inspectionPlanId ?? null,
              operationNotes: op.operationNotes ?? null,
              isActive: op.isActive ?? true,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();

          await validateAndPersistOperationResources(
            org.id,
            createdOp.id,
            op.machineCategoryId,
            {
              eligibleMachines: op.eligibleMachines,
              requiredSkills: op.requiredSkills,
            },
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_CREATED',
            module: 'routing',
            entityType: 'routing_header',
            entityId: header.id,
            updatedValues: {
              routingCode: header.routingCode,
              routingName: header.routingName,
              partNumber: part.partNumber,
              revisionNumber: 1,
              operationCount: opsInput.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return routingRepository.findRoutingDetail(org.id, header.id, rev1.id, tx);
      });
    },

    async updateRoutingHeader(
      actor: RoutingActorContext,
      routingId: string,
      input: {
        routingName?: string;
        bomId?: string | null;
        description?: string | null;
        manufacturingInstructions?: string | null;
        isDefaultForPart?: boolean;
        isActive?: boolean;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const existing = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!existing) throw ApiError.notFound('Manufacturing routing not found');

        if (input.bomId) {
          const [bom] = await tx
            .select()
            .from(bomHeaders)
            .where(eq(bomHeaders.id, input.bomId))
            .limit(1);
          if (!bom || bom.parentPartId !== existing.partId) {
            throw ApiError.badRequest('BOM does not match the routing part');
          }
        }

        const [updated] = await tx
          .update(routingHeaders)
          .set({
            routingName: input.routingName?.trim() ?? existing.routingName,
            bomId: input.bomId === undefined ? existing.bomId : input.bomId,
            description: input.description === undefined ? existing.description : input.description,
            manufacturingInstructions:
              input.manufacturingInstructions === undefined
                ? existing.manufacturingInstructions
                : input.manufacturingInstructions,
            isDefaultForPart:
              input.isDefaultForPart === undefined
                ? existing.isDefaultForPart
                : input.isDefaultForPart,
            isActive: input.isActive === undefined ? existing.isActive : input.isActive,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(routingHeaders.id, existing.id))
          .returning()
          .catch((err) => {
            routingRepository.mapPgRoutingError(err);
            throw err;
          });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_HEADER_UPDATED',
            module: 'routing',
            entityType: 'routing_header',
            entityId: updated.id,
            previousValues: {
              routingName: existing.routingName,
              isDefaultForPart: existing.isDefaultForPart,
              isActive: existing.isActive,
            },
            updatedValues: {
              routingName: updated.routingName,
              isDefaultForPart: updated.isDefaultForPart,
              isActive: updated.isActive,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async createRevision(
      actor: RoutingActorContext,
      routingId: string,
      input: {
        bomRevisionId?: string | null;
        effectiveFrom?: string | null;
        effectiveTo?: string | null;
        notes?: string | null;
        changeSummary?: string | null;
        copyFromRevisionId?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const header = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!header) throw ApiError.notFound('Manufacturing routing not found');

        if (input.bomRevisionId) {
          await assertBomRevisionMatchesPart(tx, input.bomRevisionId, header.partId, header.bomId);
        }

        const existingRevs = await tx
          .select()
          .from(routingRevisions)
          .where(eq(routingRevisions.routingId, header.id));

        const maxRevNum = existingRevs.reduce((max, r) => Math.max(max, r.revisionNumber), 0);
        const sourceRev =
          (input.copyFromRevisionId
            ? existingRevs.find((r) => r.id === input.copyFromRevisionId)
            : undefined) ??
          existingRevs.find((r) => r.id === header.activeRevisionId) ??
          existingRevs.sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ??
          null;

        const [createdRev] = await tx
          .insert(routingRevisions)
          .values({
            organizationId: org.id,
            routingId: header.id,
            revisionNumber: maxRevNum + 1,
            bomRevisionId:
              input.bomRevisionId === undefined
                ? (sourceRev?.bomRevisionId ?? null)
                : input.bomRevisionId,
            status: 'DRAFT',
            effectiveFrom: input.effectiveFrom ?? null,
            effectiveTo: input.effectiveTo ?? null,
            notes: input.notes ?? sourceRev?.notes ?? null,
            changeSummary:
              input.changeSummary ??
              (sourceRev ? `Cloned from Revision ${sourceRev.revisionNumber}` : null),
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        if (sourceRev) {
          const sourceOps = await routingRepository.listOperationsForRevision(sourceRev.id, tx);
          for (const op of sourceOps) {
            const [clonedOp] = await tx
              .insert(routingOperations)
              .values({
                organizationId: org.id,
                routingRevisionId: createdRev.id,
                operationSequence: op.operationSequence,
                operationCode: op.operationCode,
                operationName: op.operationName,
                workInstructions: op.workInstructions,
                machineCategoryId: op.machineCategoryId,
                setupTime: op.setupTime,
                cycleTime: op.cycleTime,
                timeUnit: op.timeUnit,
                expectedOutputBasis: op.expectedOutputBasis,
                expectedOutputQty: op.expectedOutputQty,
                inputOutputRatio: op.inputOutputRatio,
                dependsOnOperationSequence: op.dependsOnOperationSequence,
                isQcRequired: true,
                checkpointType: op.checkpointType,
                qualityGateId: op.qualityGateId,
                inspectionPlanId: op.inspectionPlanId,
                operationNotes: op.operationNotes,
                isActive: op.isActive,
                createdBy: actor.userId,
                updatedBy: actor.userId,
              })
              .returning();

            for (const em of op.eligibleMachines) {
              await tx.insert(routingOperationEligibleMachines).values({
                organizationId: org.id,
                routingOperationId: clonedOp.id,
                machineId: em.machineId,
                isPreferred: em.isPreferred,
                notes: em.notes,
              });
            }
            for (const sk of op.requiredSkills) {
              await tx.insert(routingOperationSkills).values({
                organizationId: org.id,
                routingOperationId: clonedOp.id,
                skillId: sk.skillId,
                minimumLevelId: sk.minimumLevelId,
                isMandatory: sk.isMandatory,
                notes: sk.notes,
              });
            }
            for (const dc of op.documents) {
              await tx.insert(routingOperationDocuments).values({
                organizationId: org.id,
                routingRevisionId: createdRev.id,
                routingOperationId: clonedOp.id,
                documentId: dc.documentId,
                drawingRevisionId: dc.drawingRevisionId,
                documentRole: dc.documentRole,
                notes: dc.notes,
                attachedBy: actor.userId,
              });
            }
          }
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_CREATED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: createdRev.id,
            updatedValues: {
              routingCode: header.routingCode,
              revisionNumber: createdRev.revisionNumber,
              clonedFromRevisionNumber: sourceRev?.revisionNumber ?? null,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return createdRev;
      });
    },

    async updateDraftRevision(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      input: {
        bomRevisionId?: string | null;
        effectiveFrom?: string | null;
        effectiveTo?: string | null;
        notes?: string | null;
        changeSummary?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const header = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!header) throw ApiError.notFound('Manufacturing routing not found');

        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot modify routing revision in status ${rev.status}`);
        }

        if (input.bomRevisionId) {
          await assertBomRevisionMatchesPart(tx, input.bomRevisionId, header.partId, header.bomId);
        }

        const nextEffectiveFrom =
          input.effectiveFrom === undefined ? rev.effectiveFrom : input.effectiveFrom;
        const nextEffectiveTo =
          input.effectiveTo === undefined ? rev.effectiveTo : input.effectiveTo;
        if (nextEffectiveFrom && nextEffectiveTo && nextEffectiveTo < nextEffectiveFrom) {
          throw ApiError.badRequest('effectiveTo cannot precede effectiveFrom');
        }

        const [updated] = await tx
          .update(routingRevisions)
          .set({
            bomRevisionId: input.bomRevisionId === undefined ? rev.bomRevisionId : input.bomRevisionId,
            effectiveFrom: nextEffectiveFrom,
            effectiveTo: nextEffectiveTo,
            notes: input.notes === undefined ? rev.notes : input.notes,
            changeSummary:
              input.changeSummary === undefined ? rev.changeSummary : input.changeSummary,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_UPDATED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: updated.id,
            updatedValues: {
              revisionNumber: updated.revisionNumber,
              bomRevisionId: updated.bomRevisionId,
              effectiveFrom: updated.effectiveFrom,
              effectiveTo: updated.effectiveTo,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async submitRevision(actor: RoutingActorContext, routingId: string, revisionId: string) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT revisions can be submitted (current: ${rev.status})`);
        }

        const ops = await tx
          .select()
          .from(routingOperations)
          .where(eq(routingOperations.routingRevisionId, rev.id));
        const activeOps = ops.filter((o) => o.isActive);
        if (activeOps.length === 0) {
          throw ApiError.conflict('Cannot submit routing revision without at least one active operation');
        }

        const activeSeqs = new Set(activeOps.map((o) => o.operationSequence));
        for (const op of activeOps) {
          if (
            op.dependsOnOperationSequence !== null &&
            !activeSeqs.has(op.dependsOnOperationSequence)
          ) {
            throw ApiError.conflict(
              `Operation ${op.operationCode} references missing/inactive dependency sequence ${op.dependsOnOperationSequence}`,
            );
          }
        }
        await assertRevisionActiveOpsRequireQc(tx, rev.id, 'submitted');

        const now = new Date();
        const [submitted] = await tx
          .update(routingRevisions)
          .set({
            status: 'PENDING_APPROVAL',
            submittedBy: actor.userId,
            submittedAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_SUBMITTED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: submitted.id,
            updatedValues: {
              revisionNumber: submitted.revisionNumber,
              activeOperationCount: activeOps.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return submitted;
      });
    },

    async rejectRevisionToDraft(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      notes?: string | null,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'PENDING_APPROVAL') {
          throw ApiError.conflict(
            `Only PENDING_APPROVAL revisions can be returned to draft (current: ${rev.status})`,
          );
        }

        const [returned] = await tx
          .update(routingRevisions)
          .set({
            status: 'DRAFT',
            notes: notes ?? rev.notes,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_RETURNED_TO_DRAFT',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: returned.id,
            updatedValues: { revisionNumber: returned.revisionNumber, notes: notes ?? null },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return returned;
      });
    },

    async approveRevision(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      input: { activateImmediately?: boolean; notes?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const header = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!header) throw ApiError.notFound('Manufacturing routing not found');

        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'PENDING_APPROVAL') {
          throw ApiError.conflict(
            `Only PENDING_APPROVAL revisions can be approved (current: ${rev.status})`,
          );
        }
        if (rev.submittedBy && rev.submittedBy === actor.userId && !isActorSuperAdmin(actor)) {
          throw ApiError.forbidden('Submitter cannot self-approve their own routing revision');
        }
        await assertRevisionActiveOpsRequireQc(tx, rev.id, 'approved');

        const now = new Date();
        const activate = input.activateImmediately ?? true;

        if (activate) {
          await tx
            .update(routingRevisions)
            .set({
              status: 'SUPERSEDED',
              supersededAt: now,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(
              and(eq(routingRevisions.routingId, header.id), eq(routingRevisions.status, 'ACTIVE')),
            );
        }

        const [approved] = await tx
          .update(routingRevisions)
          .set({
            status: activate ? 'ACTIVE' : 'APPROVED',
            approvedBy: actor.userId,
            approvedAt: now,
            activatedBy: activate ? actor.userId : rev.activatedBy,
            activatedAt: activate ? now : rev.activatedAt,
            notes: input.notes ?? rev.notes,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        if (activate) {
          await tx
            .update(routingHeaders)
            .set({
              activeRevisionId: approved.id,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(routingHeaders.id, header.id));
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: activate ? 'ROUTING_REVISION_APPROVED_AND_ACTIVATED' : 'ROUTING_REVISION_APPROVED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: approved.id,
            updatedValues: {
              routingCode: header.routingCode,
              revisionNumber: approved.revisionNumber,
              status: approved.status,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return approved;
      });
    },

    async activateRevision(actor: RoutingActorContext, routingId: string, revisionId: string) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const header = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!header) throw ApiError.notFound('Manufacturing routing not found');

        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (!['APPROVED', 'INACTIVE'].includes(rev.status)) {
          throw ApiError.conflict(
            `Only APPROVED or INACTIVE revisions can be activated (current: ${rev.status})`,
          );
        }
        await assertRevisionActiveOpsRequireQc(tx, rev.id, 'activated');

        const now = new Date();
        await tx
          .update(routingRevisions)
          .set({
            status: 'SUPERSEDED',
            supersededAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(
            and(eq(routingRevisions.routingId, header.id), eq(routingRevisions.status, 'ACTIVE')),
          );

        const [activated] = await tx
          .update(routingRevisions)
          .set({
            status: 'ACTIVE',
            approvedBy: rev.approvedBy ?? actor.userId,
            approvedAt: rev.approvedAt ?? now,
            activatedBy: actor.userId,
            activatedAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        await tx
          .update(routingHeaders)
          .set({ activeRevisionId: activated.id, updatedBy: actor.userId, updatedAt: now })
          .where(eq(routingHeaders.id, header.id));

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_ACTIVATED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: activated.id,
            updatedValues: { routingCode: header.routingCode, revisionNumber: activated.revisionNumber },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return activated;
      });
    },

    async deactivateRevision(actor: RoutingActorContext, routingId: string, revisionId: string) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const header = await routingRepository.findRoutingHeaderById(org.id, routingId, true, tx);
        if (!header) throw ApiError.notFound('Manufacturing routing not found');

        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (!['APPROVED', 'ACTIVE'].includes(rev.status)) {
          throw ApiError.conflict(`Cannot deactivate revision in status ${rev.status}`);
        }

        const now = new Date();
        const [deactivated] = await tx
          .update(routingRevisions)
          .set({ status: 'INACTIVE', updatedBy: actor.userId, updatedAt: now })
          .where(eq(routingRevisions.id, rev.id))
          .returning();

        if (header.activeRevisionId === rev.id) {
          await tx
            .update(routingHeaders)
            .set({ activeRevisionId: null, updatedBy: actor.userId, updatedAt: now })
            .where(eq(routingHeaders.id, header.id));
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_REVISION_DEACTIVATED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: deactivated.id,
            updatedValues: { routingCode: header.routingCode, revisionNumber: deactivated.revisionNumber },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return deactivated;
      });
    },

    async compareRevisions(
      actor: RoutingActorContext,
      routingId: string,
      baseRevisionId: string,
      targetRevisionId: string,
    ) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      const [baseRev, targetRev] = await Promise.all([
        routingRepository.findRoutingRevisionById(org.id, routingId, baseRevisionId),
        routingRepository.findRoutingRevisionById(org.id, routingId, targetRevisionId),
      ]);
      if (!baseRev || !targetRev) throw ApiError.notFound('Comparison routing revision not found');

      const [baseOps, targetOps] = await Promise.all([
        routingRepository.listOperationsForRevision(baseRev.id),
        routingRepository.listOperationsForRevision(targetRev.id),
      ]);

      const baseByCode = new Map(baseOps.map((o) => [o.operationCode, o]));
      const targetByCode = new Map(targetOps.map((o) => [o.operationCode, o]));

      const added = targetOps.filter((o) => !baseByCode.has(o.operationCode));
      const removed = baseOps.filter((o) => !targetByCode.has(o.operationCode));
      const modified: Array<{ operationCode: string; changes: string[] }> = [];

      for (const tOp of targetOps) {
        const bOp = baseByCode.get(tOp.operationCode);
        if (!bOp) continue;
        const changes: string[] = [];
        if (bOp.operationSequence !== tOp.operationSequence) {
          changes.push(`Sequence: ${bOp.operationSequence} → ${tOp.operationSequence}`);
        }
        if (bOp.operationName !== tOp.operationName) {
          changes.push(`Name: ${bOp.operationName} → ${tOp.operationName}`);
        }
        if (bOp.machineCategoryId !== tOp.machineCategoryId) {
          changes.push(
            `Machine Category: ${bOp.machineCategoryName ?? 'None'} → ${tOp.machineCategoryName ?? 'None'}`,
          );
        }
        if (bOp.cycleTime !== tOp.cycleTime || bOp.setupTime !== tOp.setupTime) {
          changes.push(
            `Time (${tOp.timeUnit}): setup ${bOp.setupTime ?? '-'} / cycle ${bOp.cycleTime ?? '-'} → setup ${tOp.setupTime ?? '-'} / cycle ${tOp.cycleTime ?? '-'}`,
          );
        }
        if (bOp.isQcRequired !== tOp.isQcRequired || bOp.qualityGateId !== tOp.qualityGateId) {
          changes.push(
            `QC Gate: ${bOp.isQcRequired ? (bOp.qualityGateCode ?? 'Mandatory') : 'None'} → ${tOp.isQcRequired ? (tOp.qualityGateCode ?? 'Mandatory') : 'None'}`,
          );
        }
        if (changes.length > 0) {
          modified.push({ operationCode: tOp.operationCode, changes });
        }
      }

      return {
        baseRevision: { id: baseRev.id, revisionNumber: baseRev.revisionNumber, status: baseRev.status },
        targetRevision: { id: targetRev.id, revisionNumber: targetRev.revisionNumber, status: targetRev.status },
        added,
        removed,
        modified,
      };
    },

    // ---- Draft Operation CRUD ----

    async addOperation(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      input: RoutingOperationInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot add operations when revision status is ${rev.status}`);
        }

        await validateOperationMasterReferences(org.id, input, tx);

        if (input.dependsOnOperationSequence !== null && input.dependsOnOperationSequence !== undefined) {
          const [dep] = await tx
            .select()
            .from(routingOperations)
            .where(
              and(
                eq(routingOperations.routingRevisionId, rev.id),
                eq(routingOperations.operationSequence, input.dependsOnOperationSequence),
                eq(routingOperations.isActive, true),
              ),
            )
            .limit(1);
          if (!dep) {
            throw ApiError.badRequest(
              `Dependency operationSequence ${input.dependsOnOperationSequence} does not exist or is inactive`,
            );
          }
        }

        const [createdOp] = await tx
          .insert(routingOperations)
          .values({
            organizationId: org.id,
            routingRevisionId: rev.id,
            operationSequence: input.operationSequence,
            operationCode: input.operationCode.trim().toUpperCase(),
            operationName: input.operationName.trim(),
            workInstructions: input.workInstructions ?? null,
            machineCategoryId: input.machineCategoryId ?? null,
            setupTime: toFixedStr(input.setupTime, 3),
            cycleTime: toFixedStr(input.cycleTime, 3),
            timeUnit: input.timeUnit ?? 'MINUTES',
            expectedOutputBasis: input.expectedOutputBasis ?? 'PER_PIECE',
            expectedOutputQty: (input.expectedOutputQty ?? 1).toFixed(3),
            inputOutputRatio: (input.inputOutputRatio ?? 1).toFixed(4),
            dependsOnOperationSequence: input.dependsOnOperationSequence ?? null,
            isQcRequired: true,
            checkpointType: (input.checkpointType ?? 'IN_PROCESS_PHASE') as QcCheckpointType,
            qualityGateId: input.qualityGateId ?? null,
            inspectionPlanId: input.inspectionPlanId ?? null,
            operationNotes: input.operationNotes ?? null,
            isActive: input.isActive ?? true,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning()
          .catch((err) => {
            routingRepository.mapPgRoutingError(err);
            throw err;
          });

        await validateAndPersistOperationResources(
          org.id,
          createdOp.id,
          input.machineCategoryId,
          {
            eligibleMachines: input.eligibleMachines,
            requiredSkills: input.requiredSkills,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_OPERATION_ADDED',
            module: 'routing',
            entityType: 'routing_operation',
            entityId: createdOp.id,
            updatedValues: {
              routingRevisionId: rev.id,
              operationSequence: createdOp.operationSequence,
              operationCode: createdOp.operationCode,
              isQcRequired: createdOp.isQcRequired,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return createdOp;
      });
    },

    async updateOperation(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      operationId: string,
      input: RoutingOperationInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot edit operations when revision status is ${rev.status}`);
        }

        const [existingOp] = await tx
          .select()
          .from(routingOperations)
          .where(
            and(
              eq(routingOperations.id, operationId),
              eq(routingOperations.routingRevisionId, rev.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!existingOp) throw ApiError.notFound('Routing operation not found');

        await validateOperationMasterReferences(org.id, input, tx);

        if (
          input.operationSequence !== existingOp.operationSequence ||
          input.isActive === false
        ) {
          const dependents = await tx
            .select({ code: routingOperations.operationCode })
            .from(routingOperations)
            .where(
              and(
                eq(routingOperations.routingRevisionId, rev.id),
                eq(routingOperations.dependsOnOperationSequence, existingOp.operationSequence),
              ),
            )
            .limit(1);
          if (dependents.length > 0) {
            throw ApiError.conflict(
              `Operation ${existingOp.operationCode} is referenced as a dependency by ${dependents[0].code}; use reorder or update dependent operations first`,
            );
          }
        }

        if (input.dependsOnOperationSequence !== null && input.dependsOnOperationSequence !== undefined) {
          const [dep] = await tx
            .select()
            .from(routingOperations)
            .where(
              and(
                eq(routingOperations.routingRevisionId, rev.id),
                eq(routingOperations.operationSequence, input.dependsOnOperationSequence),
                eq(routingOperations.isActive, true),
              ),
            )
            .limit(1);
          if (!dep || dep.id === existingOp.id) {
            throw ApiError.badRequest(
              `Invalid dependency operationSequence ${input.dependsOnOperationSequence}`,
            );
          }
        }

        const [updated] = await tx
          .update(routingOperations)
          .set({
            operationSequence: input.operationSequence,
            operationCode: input.operationCode.trim().toUpperCase(),
            operationName: input.operationName.trim(),
            workInstructions: input.workInstructions ?? null,
            machineCategoryId: input.machineCategoryId ?? null,
            setupTime: toFixedStr(input.setupTime, 3),
            cycleTime: toFixedStr(input.cycleTime, 3),
            timeUnit: input.timeUnit ?? 'MINUTES',
            expectedOutputBasis: input.expectedOutputBasis ?? 'PER_PIECE',
            expectedOutputQty: (input.expectedOutputQty ?? 1).toFixed(3),
            inputOutputRatio: (input.inputOutputRatio ?? 1).toFixed(4),
            dependsOnOperationSequence: input.dependsOnOperationSequence ?? null,
            isQcRequired: true,
            checkpointType: (input.checkpointType ?? 'IN_PROCESS_PHASE') as QcCheckpointType,
            qualityGateId: input.qualityGateId ?? null,
            inspectionPlanId: input.inspectionPlanId ?? null,
            operationNotes: input.operationNotes ?? null,
            isActive: input.isActive ?? true,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(routingOperations.id, existingOp.id))
          .returning()
          .catch((err) => {
            routingRepository.mapPgRoutingError(err);
            throw err;
          });

        await validateAndPersistOperationResources(
          org.id,
          updated.id,
          input.machineCategoryId,
          {
            eligibleMachines: input.eligibleMachines,
            requiredSkills: input.requiredSkills,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_OPERATION_UPDATED',
            module: 'routing',
            entityType: 'routing_operation',
            entityId: updated.id,
            updatedValues: {
              operationSequence: updated.operationSequence,
              operationCode: updated.operationCode,
              isQcRequired: updated.isQcRequired,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async deleteOperation(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      operationId: string,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot remove operations when revision status is ${rev.status}`);
        }

        const [op] = await tx
          .select()
          .from(routingOperations)
          .where(
            and(
              eq(routingOperations.id, operationId),
              eq(routingOperations.routingRevisionId, rev.id),
            ),
          )
          .limit(1);
        if (!op) throw ApiError.notFound('Routing operation not found');

        const dependents = await tx
          .select({ code: routingOperations.operationCode })
          .from(routingOperations)
          .where(
            and(
              eq(routingOperations.routingRevisionId, rev.id),
              eq(routingOperations.dependsOnOperationSequence, op.operationSequence),
            ),
          )
          .limit(1);
        if (dependents.length > 0) {
          throw ApiError.conflict(
            `Operation ${op.operationCode} is referenced as a dependency by ${dependents[0].code}`,
          );
        }

        await tx.delete(routingOperations).where(eq(routingOperations.id, op.id));

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_OPERATION_DELETED',
            module: 'routing',
            entityType: 'routing_operation',
            entityId: op.id,
            previousValues: {
              operationSequence: op.operationSequence,
              operationCode: op.operationCode,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { deletedOperationId: op.id };
      });
    },

    async reorderOperations(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      items: Array<{
        operationId: string;
        operationSequence: number;
        dependsOnOperationSequence?: number | null;
      }>,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot reorder operations when revision status is ${rev.status}`);
        }

        const seenIds = new Set<string>();
        const patchById = new Map<
          string,
          { operationSequence: number; dependsOnOperationSequence: number | null }
        >();
        for (const it of items) {
          if (seenIds.has(it.operationId)) {
            throw ApiError.badRequest(`Duplicate operationId ${it.operationId} in reorder request`);
          }
          seenIds.add(it.operationId);
          if (
            it.dependsOnOperationSequence !== null &&
            it.dependsOnOperationSequence !== undefined &&
            it.dependsOnOperationSequence >= it.operationSequence
          ) {
            throw ApiError.badRequest('Dependency sequence must precede reordered operationSequence');
          }
          patchById.set(it.operationId, {
            operationSequence: it.operationSequence,
            dependsOnOperationSequence:
              it.dependsOnOperationSequence === undefined ? null : it.dependsOnOperationSequence,
          });
        }

        const allRevisionOps = await tx
          .select()
          .from(routingOperations)
          .where(eq(routingOperations.routingRevisionId, rev.id))
          .for('update');
        const allOpsById = new Map(allRevisionOps.map((o) => [o.id, o]));
        for (const opId of seenIds) {
          if (!allOpsById.has(opId)) {
            throw ApiError.badRequest('One or more operationIds do not belong to this routing revision');
          }
        }

        // Validate full post-reorder sequence uniqueness and dependency integrity across ALL operations in the revision
        const resultingOps = allRevisionOps.map((op) => {
          const patch = patchById.get(op.id);
          return {
            id: op.id,
            operationCode: op.operationCode,
            isActive: op.isActive,
            operationSequence: patch ? patch.operationSequence : op.operationSequence,
            dependsOnOperationSequence: patch
              ? patch.dependsOnOperationSequence
              : op.dependsOnOperationSequence,
          };
        });

        const fullSeqToOp = new Map<number, (typeof resultingOps)[number]>();
        for (const rop of resultingOps) {
          if (fullSeqToOp.has(rop.operationSequence)) {
            throw ApiError.badRequest(
              `Duplicate resulting operationSequence ${rop.operationSequence} in revision`,
            );
          }
          fullSeqToOp.set(rop.operationSequence, rop);
        }
        for (const rop of resultingOps) {
          if (rop.dependsOnOperationSequence !== null) {
            const targetDep = fullSeqToOp.get(rop.dependsOnOperationSequence);
            if (!targetDep || !targetDep.isActive || targetDep.operationSequence >= rop.operationSequence) {
              throw ApiError.badRequest(
                `Operation ${rop.operationCode} depends on sequence ${rop.dependsOnOperationSequence}, which is missing, inactive, or does not precede ${rop.operationSequence}`,
              );
            }
          }
        }

        // Shift safely by +1,000,000 temporarily to avoid partial-step unique sequence collision
        for (const it of items) {
          await tx
            .update(routingOperations)
            .set({
              operationSequence: it.operationSequence + 1_000_000,
              dependsOnOperationSequence: null,
            })
            .where(eq(routingOperations.id, it.operationId));
        }

        for (const it of items) {
          await tx
            .update(routingOperations)
            .set({
              operationSequence: it.operationSequence,
              dependsOnOperationSequence:
                it.dependsOnOperationSequence === undefined ? null : it.dependsOnOperationSequence,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(routingOperations.id, it.operationId));
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_OPERATIONS_REORDERED',
            module: 'routing',
            entityType: 'routing_revision',
            entityId: rev.id,
            updatedValues: { operationCount: items.length },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return routingRepository.listOperationsForRevision(rev.id, tx);
      });
    },

    async attachDocument(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      input: {
        routingOperationId?: string | null;
        documentId: string;
        drawingRevisionId?: string | null;
        documentRole: string;
        notes?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot attach documents when revision status is ${rev.status}`);
        }

        const [doc] = await tx
          .select()
          .from(documents)
          .where(eq(documents.id, input.documentId))
          .limit(1);
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Referenced document not found');
        }

        if (input.routingOperationId) {
          const [op] = await tx
            .select({ id: routingOperations.id })
            .from(routingOperations)
            .where(
              and(
                eq(routingOperations.id, input.routingOperationId),
                eq(routingOperations.routingRevisionId, rev.id),
              ),
            )
            .limit(1);
          if (!op) throw ApiError.notFound('Target routing operation not found in revision');
        }

        if (input.drawingRevisionId) {
          const [drw] = await tx
            .select({ id: engineeringDrawingRevisions.id })
            .from(engineeringDrawingRevisions)
            .where(eq(engineeringDrawingRevisions.id, input.drawingRevisionId))
            .limit(1);
          if (!drw) throw ApiError.notFound('Referenced drawing revision not found');
        }

        const [attached] = await tx
          .insert(routingOperationDocuments)
          .values({
            organizationId: org.id,
            routingRevisionId: rev.id,
            routingOperationId: input.routingOperationId ?? null,
            documentId: doc.id,
            drawingRevisionId: input.drawingRevisionId ?? null,
            documentRole: input.documentRole,
            notes: input.notes ?? null,
            attachedBy: actor.userId,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_DOCUMENT_ATTACHED',
            module: 'routing',
            entityType: 'routing_operation_document',
            entityId: attached.id,
            updatedValues: {
              routingRevisionId: rev.id,
              routingOperationId: attached.routingOperationId,
              documentId: attached.documentId,
              documentRole: attached.documentRole,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return attached;
      });
    },

    async detachDocument(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      documentLinkId: string,
    ) {
      return withTransaction(async (tx) => {
        const org = await routingRepository.resolveOrganizationScope(actor.organizationId, tx);
        const rev = await routingRepository.findRoutingRevisionById(
          org.id,
          routingId,
          revisionId,
          true,
          tx,
        );
        if (!rev) throw ApiError.notFound('Routing revision not found');
        if (rev.status !== 'DRAFT') {
          throw ApiError.conflict(`Cannot detach documents when revision status is ${rev.status}`);
        }

        const [deleted] = await tx
          .delete(routingOperationDocuments)
          .where(
            and(
              eq(routingOperationDocuments.id, documentLinkId),
              eq(routingOperationDocuments.routingRevisionId, rev.id),
            ),
          )
          .returning();
        if (!deleted) throw ApiError.notFound('Routing document attachment not found');

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_DOCUMENT_DETACHED',
            module: 'routing',
            entityType: 'routing_operation_document',
            entityId: deleted.id,
            previousValues: {
              routingRevisionId: deleted.routingRevisionId,
              documentId: deleted.documentId,
              documentRole: deleted.documentRole,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { deletedDocumentLinkId: deleted.id };
      });
    },

    async downloadDocument(
      actor: RoutingActorContext,
      routingId: string,
      revisionId: string,
      documentLinkId: string,
    ) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      const rev = await routingRepository.findRoutingRevisionById(org.id, routingId, revisionId);
      if (!rev) throw ApiError.notFound('Routing revision not found');

      const detail = await routingRepository.findRoutingDetail(org.id, routingId, revisionId);
      const link = detail?.documents.find((d) => d.id === documentLinkId);
      if (!link) throw ApiError.notFound('Routing document link not found');

      const [initialDoc] = await db
        .select()
        .from(documents)
        .where(eq(documents.id, link.documentId))
        .limit(1);
      if (!initialDoc || !initialDoc.isActive || initialDoc.deletedAt !== null) {
        throw ApiError.notFound('Referenced document not found');
      }
      if (initialDoc.storageProvider !== 'local') {
        throw new ApiError(
          501,
          `Storage provider "${initialDoc.storageProvider}" is not available`,
          'UNSUPPORTED_STORAGE_PROVIDER',
        );
      }

      const storage = getDefaultLocalStorageProvider();
      const outcome = await withTransaction(async (tx) => {
        const lockAcquired = await documentRepository.tryAcquireObjectSharedAdvisoryLock(
          initialDoc.storageKey,
          tx,
        );
        if (!lockAcquired) {
          throw ApiError.conflict('Document object is temporarily locked; retry download');
        }
        const [doc] = await tx
          .select()
          .from(documents)
          .where(eq(documents.id, link.documentId))
          .limit(1);
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Referenced document not found');
        }
        const opened = await storage.openVerifiedObjectStream(
          doc.storageKey,
          doc.sha256Checksum,
          doc.fileSizeBytes,
        );
        return { doc, opened };
      });

      if (outcome.opened.status !== 'ok') {
        throw ApiError.notFound(
          'Controlled document binary is unavailable or failed checksum verification',
        );
      }

      return {
        metadata: {
          id: outcome.doc.id,
          originalFilename: outcome.doc.originalFilename,
          mimeType: outcome.doc.mimeType,
          fileSizeBytes: outcome.doc.fileSizeBytes,
          sha256Checksum: outcome.doc.sha256Checksum,
          storageProvider: outcome.doc.storageProvider,
          uploadedBy: outcome.doc.uploadedBy,
          uploadedAt: outcome.doc.uploadedAt,
          isActive: outcome.doc.isActive,
        },
        stream: outcome.opened.stream,
        contentDisposition: buildSafeContentDisposition(outcome.doc.originalFilename),
        closeHandle: outcome.opened.closeHandle,
      };
    },

    // ---- Module 8 -> Module 18 Adapter: Instantiate Production Work Order with Immutable Snapshot ----

    async instantiateProductionWorkOrder(
      actor: RoutingActorContext,
      routingId: string,
      input: {
        routingRevisionId?: string | null;
        bomRevisionId?: string | null;
        salesOrderId?: string | null;
        lotNumber?: string | null;
        plannedQty: number;
        notes?: string | null;
        machineAssignments?: Record<string, string>;
      },
    ) {
      const org = await routingRepository.resolveOrganizationScope(actor.organizationId);
      const todayIso = getOrganizationTodayIsoDate(org.timezone);

      const header = await routingRepository.findRoutingHeaderById(org.id, routingId);
      if (!header) throw ApiError.notFound('Manufacturing routing not found');
      if (!header.isActive) {
        throw ApiError.conflict(`Routing ${header.routingCode} is inactive`);
      }

      const targetRevId = input.routingRevisionId ?? header.activeRevisionId;
      if (!targetRevId) {
        throw ApiError.conflict(
          `Routing ${header.routingCode} has no active revision. Approve and activate a revision first.`,
        );
      }

      const rev = await routingRepository.findRoutingRevisionById(org.id, header.id, targetRevId);
      if (!rev) throw ApiError.notFound('Target routing revision not found');
      if (!['APPROVED', 'ACTIVE'].includes(rev.status)) {
        throw ApiError.conflict(
          `Production can only use APPROVED or ACTIVE routing revisions (current: ${rev.status})`,
        );
      }
      if (rev.effectiveFrom && todayIso < rev.effectiveFrom) {
        throw ApiError.conflict(
          `Routing revision ${rev.revisionNumber} is not effective until ${rev.effectiveFrom}`,
        );
      }
      if (rev.effectiveTo && todayIso > rev.effectiveTo) {
        throw ApiError.conflict(
          `Routing revision ${rev.revisionNumber} expired on ${rev.effectiveTo}`,
        );
      }

      const resolvedBomRevId = input.bomRevisionId ?? rev.bomRevisionId ?? null;
      if (resolvedBomRevId) {
        const db = (await import('../../database/index.js')).getDb();
        const [bomRevRow] = await db
          .select({
            id: bomRevisions.id,
            status: bomRevisions.status,
            parentPartId: bomHeaders.parentPartId,
          })
          .from(bomRevisions)
          .innerJoin(bomHeaders, eq(bomRevisions.bomId, bomHeaders.id))
          .where(eq(bomRevisions.id, resolvedBomRevId))
          .limit(1);
        if (!bomRevRow) {
          throw ApiError.notFound('Referenced BOM revision not found');
        }
        if (bomRevRow.parentPartId !== header.partId) {
          throw ApiError.badRequest('BOM revision belongs to a different part');
        }
        if (bomRevRow.status !== 'ACTIVE') {
          throw ApiError.conflict(
            `Production can only use an ACTIVE BOM revision (current: ${bomRevRow.status})`,
          );
        }
      }

      const detail = await routingRepository.findRoutingDetail(org.id, header.id, rev.id);
      if (!detail) throw ApiError.notFound('Routing detail not found');

      const activeOps = detail.operations.filter((o) => o.isActive);
      if (activeOps.length === 0) {
        throw ApiError.conflict('Cannot instantiate production work order from a routing with zero active operations');
      }

      if (input.machineAssignments) {
        const activeOpIdSet = new Set(activeOps.map((o) => o.id));
        for (const opIdKey of Object.keys(input.machineAssignments)) {
          if (!activeOpIdSet.has(opIdKey)) {
            throw ApiError.badRequest(
              `machineAssignments key ${opIdKey} does not match an active operation in revision ${rev.revisionNumber}`,
            );
          }
        }
      }

      // Delegate atomically to Module 11 Authoritative Work Order creator so Module 8, 11 & 18 share one record
      const result = await withTransaction(async (tx) => {
        const created = await createAuthoritativeWorkOrderTx(
          tx,
          { id: org.id, name: org.name, timezone: org.timezone },
          {
            userId: actor.userId,
            organizationId: org.id,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            authenticatedUser: actor.authenticatedUser,
          },
          {
            sourceType: input.salesOrderId ? 'SALES_ORDER' : 'STOCK_REPLENISHMENT',
            salesOrderId: input.salesOrderId ?? null,
            partId: header.partId,
            routingId: header.id,
            routingRevisionId: rev.id,
            bomRevisionId: resolvedBomRevId,
            plannedQty: input.plannedQty,
            lotNumber: input.lotNumber ?? null,
            notes:
              input.notes ??
              `Instantiated from Routing ${detail.routing.routingCode} Rev ${rev.revisionNumber}`,
            releaseImmediately: true,
            machineAssignments: input.machineAssignments,
          },
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'ROUTING_PRODUCTION_SNAPSHOT_CAPTURED',
            module: 'routing',
            entityType: 'routing_production_snapshot',
            entityId: created.routingSnapshot.id,
            updatedValues: {
              workOrderNumber: created.qcWorkOrder.workOrderNumber,
              authoritativeWorkOrderId: created.authoritativeWorkOrder.id,
              routingCode: detail.routing.routingCode,
              revisionNumber: rev.revisionNumber,
              plannedQty: input.plannedQty,
              operationCount: created.qcPhases.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return {
          workOrder: created.qcWorkOrder,
          phases: created.qcPhases,
          routingSnapshot: created.routingSnapshot,
          authoritativeWorkOrder: created.authoritativeWorkOrder,
        };
      });

      return result;
    },
  };
}

export const routingService = createRoutingService();
