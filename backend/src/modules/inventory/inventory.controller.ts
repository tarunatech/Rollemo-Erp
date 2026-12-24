import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { maskInventoryValuationDeep } from './inventory.decimal.js';
import { inventoryCoreService } from './inventoryCore.service.js';
import { hasValuationAccess, inventoryMasterService } from './inventoryMaster.service.js';
import { inventoryMovementsService } from './inventoryMovements.service.js';
import type { InventoryActorContext } from './inventory.types.js';

function getActor(req: Request): InventoryActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    organizationId: null,
    roleCodes: req.user.roles.map((r) => r.code),
    permissions: req.user.permissions,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function maskForActor<T>(actor: InventoryActorContext, payload: T): T {
  return maskInventoryValuationDeep(payload, hasValuationAccess(actor));
}

export function createInventoryController() {
  return {
    getLookups: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await inventoryMasterService.getLookups(actor);
      res.status(200).json({ success: true, data });
    }),

    getDashboard: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await inventoryMasterService.getDashboard(actor);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    listItems: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        itemKind?: 'PART' | 'RAW_MATERIAL_SIZE';
        isActive?: boolean;
        lowStockOnly?: boolean;
      };
      const result = await inventoryMasterService.listItems(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    getItemDetail: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const data = await inventoryMasterService.getItemDetail(actor, id);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    createItemConfig: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await inventoryMasterService.createItemConfig(actor, req.body);
      res.status(201).json({ success: true, data: maskForActor(actor, data) });
    }),

    updateItemConfig: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const data = await inventoryMasterService.updateItemConfig(actor, id, req.body);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    createUomConversion: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const data = await inventoryMasterService.createUomConversion(actor, id, req.body);
      res.status(201).json({ success: true, data });
    }),

    toggleUomConversion: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id, conversionId } = req.params as { id: string; conversionId: string };
      const { isActive } = req.body as { isActive: boolean };
      const data = await inventoryMasterService.toggleUomConversion(
        actor,
        id,
        conversionId,
        isActive,
      );
      res.status(200).json({ success: true, data });
    }),

    listLots: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        itemConfigId?: string;
        qualityStatus?: string;
        stockStage?: string;
        expiredOnly?: boolean;
        onHandOnly?: boolean;
        vendorId?: string;
      };
      const result = await inventoryMasterService.listLots(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    getLotDetail: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const data = await inventoryMasterService.getLotDetail(actor, id);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    applyLotQcDisposition: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const data = await inventoryCoreService.applyLotQcDisposition(actor, id, req.body);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    quarantineLotExpiry: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const { reason } = req.body as { reason?: string };
      const data = await inventoryCoreService.quarantineLotExpiry(actor, id, reason);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    listReceipts: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
        vendorId?: string;
      };
      const result = await inventoryMasterService.listReceipts(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    createReceipt: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryCoreService.createReceipt(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    reverseReceipt: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryCoreService.reverseReceipt(actor, id, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    listReservations: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
        itemConfigId?: string;
        workOrderId?: string;
      };
      const result = await inventoryMasterService.listReservations(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    createReservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryMovementsService.createReservation(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    releaseReservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.releaseOrCancelReservation(
        actor,
        id,
        'RELEASE',
        req.body,
      );
      res.status(200).json({ success: true, data: maskForActor(actor, result) });
    }),

    cancelReservation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.releaseOrCancelReservation(
        actor,
        id,
        'CANCEL',
        req.body,
      );
      res.status(200).json({ success: true, data: maskForActor(actor, result) });
    }),

    listIssues: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
        itemConfigId?: string;
        workOrderId?: string;
      };
      const result = await inventoryMasterService.listIssues(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    createIssue: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryMovementsService.createIssue(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    reverseIssue: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.reverseIssue(actor, id, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    listReturnsAndAdjustments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
        itemConfigId?: string;
        workOrderId?: string;
        vendorId?: string;
      };
      const data = await inventoryMasterService.listReturnsAndAdjustments(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),

    createReturn: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryMovementsService.createReturn(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    reverseReturn: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.reverseReturn(actor, id, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    createSupplierReturn: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryMovementsService.createSupplierReturn(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    createAdjustment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const result = await inventoryMovementsService.createAdjustment(actor, req.body);
      res.status(result.idempotentHit ? 200 : 201).json({ success: true, data: maskForActor(actor, result) });
    }),

    approveAdjustment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.approveAdjustment(actor, id);
      res.status(200).json({ success: true, data: maskForActor(actor, result) });
    }),

    reverseAdjustment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { id } = req.params as { id: string };
      const result = await inventoryMovementsService.reverseAdjustment(actor, id, req.body);
      res.status(200).json({ success: true, data: maskForActor(actor, result) });
    }),

    listLedger: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const q = req.query as unknown as {
        page: number;
        limit: number;
        itemConfigId?: string;
        lotId?: string;
        movementType?: string;
        sourceReference?: string;
        dateFrom?: string;
        dateTo?: string;
        search?: string;
      };
      const result = await inventoryMasterService.listLedger(actor, q);
      res.status(200).json({ success: true, data: maskForActor(actor, result.items), meta: result.meta });
    }),

    getWorkOrderMaterialRequirements: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await inventoryMasterService.getWorkOrderMaterialRequirements(
        actor,
        workOrderId,
      );
      res.status(200).json({ success: true, data: maskForActor(actor, data) });
    }),
  };
}

export const inventoryController = createInventoryController();
