import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveAndStoreMultipartUpload } from '../documents/uploadStream.service.js';
import type { PeopleActorContext } from './people.authz.js';
import { skillService, type SkillService } from './skills.service.js';
import type { EmployeeSkillDocumentKind } from './skills.types.js';
import type {
  CreateEmployeeSkillInput,
  CreateProficiencyScaleInput,
  CreateSkillCategoryInput,
  CreateSkillDefinitionInput,
  DeactivateWithReasonInput,
  ExpiringSkillsQuery,
  ListEmployeeSkillsQuery,
  ListSkillCategoriesQuery,
  ListSkillDefinitionsQuery,
  MissingSkillsQuery,
  RenewEmployeeSkillInput,
  RevokeEmployeeSkillInput,
  SkillMatrixQuery,
  SubmitEmployeeSkillInput,
  UpdateEmployeeSkillInput,
  UpdateProficiencyScaleInput,
  UpdateSkillCategoryInput,
  UpdateSkillDefinitionInput,
  VerifyEmployeeSkillInput,
} from './skills.validation.js';

function getActor(req: Request): PeopleActorContext {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function maxFileSizeBytes(): number {
  return env.MAX_FILE_SIZE;
}

export function createSkillController(service: SkillService = skillService) {
  return {
    // Categories
    listCategories: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listCategories(
        req.query as unknown as ListSkillCategoriesQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createCategory: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createCategory(req.body as CreateSkillCategoryInput, actor);
      res.status(201).json({ success: true, data });
    }),

    updateCategory: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { categoryId } = req.params as { categoryId: string };
      const data = await service.updateCategory(
        categoryId,
        req.body as UpdateSkillCategoryInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    deactivateCategory: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { categoryId } = req.params as { categoryId: string };
      const data = await service.deactivateCategory(
        categoryId,
        req.body as DeactivateWithReasonInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    // Proficiency scales
    listProficiencyScales: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.listProficiencyScales(actor);
      res.status(200).json({ success: true, data });
    }),

    createProficiencyScale: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createProficiencyScale(
        req.body as CreateProficiencyScaleInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    updateProficiencyScale: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { scaleId } = req.params as { scaleId: string };
      const data = await service.updateProficiencyScale(
        scaleId,
        req.body as UpdateProficiencyScaleInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    // Skill Definitions
    listSkillDefinitions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listSkillDefinitions(
        req.query as unknown as ListSkillDefinitionsQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    getSkillDefinitionById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { skillId } = req.params as { skillId: string };
      const data = await service.getSkillDefinitionById(skillId, actor);
      res.status(200).json({ success: true, data });
    }),

    createSkillDefinition: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createSkillDefinition(
        req.body as CreateSkillDefinitionInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    updateSkillDefinition: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { skillId } = req.params as { skillId: string };
      const data = await service.updateSkillDefinition(
        skillId,
        req.body as UpdateSkillDefinitionInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    activateSkillDefinition: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { skillId } = req.params as { skillId: string };
      const data = await service.activateSkillDefinition(skillId, actor);
      res.status(200).json({ success: true, data });
    }),

    deactivateSkillDefinition: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { skillId } = req.params as { skillId: string };
      const data = await service.deactivateSkillDefinition(
        skillId,
        req.body as DeactivateWithReasonInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    // Matrix & Analytics
    getSkillMatrix: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.getSkillMatrix(req.query as unknown as SkillMatrixQuery, actor);
      res.status(200).json({ success: true, data: result.data, meta: result.meta });
    }),

    getExpiringSkillsReport: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.getExpiringSkillsReport(
        req.query as unknown as ExpiringSkillsQuery,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    getMissingSkillsReport: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.getMissingSkillsReport(
        req.query as unknown as MissingSkillsQuery,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    listVerificationQueue: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listEmployeeSkills(
        {
          ...(req.query as unknown as ListEmployeeSkillsQuery),
          status: 'PENDING_VERIFICATION',
        },
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    // Employee Skill Records
    listEmployeeSkills: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listEmployeeSkills(
        req.query as unknown as ListEmployeeSkillsQuery,
        actor,
      );
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    listMySkills: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await service.listMySkills(
        req.query as unknown as ListEmployeeSkillsQuery,
        actor,
      );
      res.status(200).json({
        success: true,
        data: { employee: result.employee, items: result.items },
        meta: result.meta,
      });
    }),

    getEmployeeSkillById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.getEmployeeSkillById(recordId, actor);
      res.status(200).json({ success: true, data });
    }),

    addEmployeeSkill: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.addEmployeeSkill(req.body as CreateEmployeeSkillInput, actor);
      res.status(201).json({ success: true, data });
    }),

    updateEmployeeSkillDraft: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.updateEmployeeSkillDraft(
        recordId,
        req.body as UpdateEmployeeSkillInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    submitEmployeeSkill: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.submitEmployeeSkill(
        recordId,
        req.body as SubmitEmployeeSkillInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    verifyEmployeeSkill: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.verifyEmployeeSkill(
        recordId,
        req.body as VerifyEmployeeSkillInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    renewEmployeeSkill: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.renewEmployeeSkill(
        recordId,
        req.body as RenewEmployeeSkillInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    revokeEmployeeSkill: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const data = await service.revokeEmployeeSkill(
        recordId,
        req.body as RevokeEmployeeSkillInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    uploadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId } = req.params as { recordId: string };
      const { documentKind, remarks } = req.query as unknown as {
        documentKind: EmployeeSkillDocumentKind;
        remarks?: string | null;
      };
      const kind = documentKind ?? 'ASSESSMENT_EVIDENCE';

      await service.verifyRecordCanAcceptDocumentUpload(recordId, kind, actor);

      const uploaded = await receiveAndStoreMultipartUpload(req, {
        maxFileSizeBytes: maxFileSizeBytes(),
        storageProvider: service.getUploadStorageProvider(),
      });

      const data = await service.registerUploadedDocument(
        recordId,
        { documentKind: kind, remarks: remarks ?? null },
        uploaded,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    downloadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { recordId, documentId } = req.params as { recordId: string; documentId: string };
      const result = await service.prepareDocumentDownload(recordId, documentId, actor);

      const closeStreamAndHandle = () => {
        result.stream.destroy();
        void result.closeHandle().catch(() => {});
      };
      const onAbort = () => closeStreamAndHandle();
      const onResClose = () => {
        if (!res.writableEnded) closeStreamAndHandle();
      };

      try {
        res.setHeader('Content-Type', result.metadata.mimeType ?? 'application/octet-stream');
        res.setHeader('Content-Disposition', result.contentDisposition);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        if (typeof result.metadata.fileSizeBytes === 'number') {
          res.setHeader('Content-Length', String(result.metadata.fileSizeBytes));
        }
        req.once('aborted', onAbort);
        res.once('close', onResClose);
        res.status(200);
        await pipeline(result.stream, res);
      } catch (err) {
        closeStreamAndHandle();
        if (!res.headersSent) throw err;
        res.destroy();
      } finally {
        req.removeListener('aborted', onAbort);
        res.removeListener('close', onResClose);
        await result.closeHandle().catch(() => {});
      }
    }),
  };
}

export const skillController = createSkillController();
