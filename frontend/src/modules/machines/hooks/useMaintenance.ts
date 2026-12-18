import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { maintenanceService } from '../services/maintenance.service';
import type {
  CompleteMaintenanceOrderInput,
  CreateCorrectiveOrderInput,
  CreateMaintenancePlanInput,
  ListMaintenanceOrdersQuery,
  ListMaintenancePlansQuery,
  MaintenanceDocumentKind,
  PostponeMaintenancePlanInput,
  UpdateMaintenanceOrderInput,
  UpdateMaintenancePlanInput,
} from '../types/maintenance.types';

export function useMaintenancePlansListQuery(
  query: ListMaintenancePlansQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.maintenancePlans.list(query as Record<string, unknown>),
    queryFn: () => maintenanceService.listPlans(query),
    enabled: options.enabled ?? true,
  });
}

export function useMaintenancePlanDetailQuery(
  planId: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.maintenancePlans.detail(planId),
    queryFn: () => maintenanceService.getPlanDetail(planId),
    enabled: Boolean(planId) && (options.enabled ?? true),
  });
}

export function useMaintenanceOrdersListQuery(
  query: ListMaintenanceOrdersQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.maintenanceOrders.list(query as Record<string, unknown>),
    queryFn: () => maintenanceService.listOrders(query),
    enabled: options.enabled ?? true,
  });
}

export function useMaintenanceOrderDetailQuery(
  orderId: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.maintenanceOrders.detail(orderId),
    queryFn: () => maintenanceService.getOrderDetail(orderId),
    enabled: Boolean(orderId) && (options.enabled ?? true),
  });
}

export function useMaintenanceMutations(context: { machineId?: string; planId?: string; orderId?: string } = {}) {
  const queryClient = useQueryClient();

  const invalidateAll = async (ids: { machineId?: string; planId?: string; orderId?: string } = {}) => {
    const mId = ids.machineId ?? context.machineId;
    const pId = ids.planId ?? context.planId;
    const oId = ids.orderId ?? context.orderId;

    const tasks: Array<Promise<void>> = [
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.lists() }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.maintenancePlans.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.maintenanceOrders.all }),
    ];
    if (mId) {
      tasks.push(queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.detail(mId) }));
    }
    if (pId) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.maintenancePlans.detail(pId) }),
      );
    }
    if (oId) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.maintenanceOrders.detail(oId) }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.maintenanceOrderDocs(oId) }),
      );
    }
    await Promise.all(tasks);
  };

  const createPlan = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateMaintenancePlanInput) => maintenanceService.createPlan(payload),
    onSuccess: async (created) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenancePlans.detail(created.id), created);
      await invalidateAll({ machineId: created.machineId, planId: created.id });
      toast.success(`PM plan ${created.planCode} created.`);
    },
  });

  const updatePlan = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetPlanId, payload }: { targetPlanId?: string; payload: UpdateMaintenancePlanInput }) => {
      const id = targetPlanId ?? context.planId;
      if (!id) throw new Error('Plan ID is required.');
      return maintenanceService.updatePlan(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenancePlans.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, planId: updated.id });
      toast.success(`PM plan ${updated.planCode} updated.`);
    },
  });

  const deactivatePlan = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetPlanId, reason }: { targetPlanId?: string; reason: string }) => {
      const id = targetPlanId ?? context.planId;
      if (!id) throw new Error('Plan ID is required.');
      return maintenanceService.deactivatePlan(id, { reason });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenancePlans.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, planId: updated.id });
      toast.success(`PM plan ${updated.planCode} deactivated.`);
    },
  });

  const postponePlan = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetPlanId,
      payload,
    }: {
      targetPlanId?: string;
      payload: PostponeMaintenancePlanInput;
    }) => {
      const id = targetPlanId ?? context.planId;
      if (!id) throw new Error('Plan ID is required.');
      return maintenanceService.postponePlan(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenancePlans.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, planId: updated.id });
      toast.success(`PM plan ${updated.planCode} postponed to ${updated.nextDueDate}.`);
    },
  });

  const generateSchedules = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { asOfDate?: string; planId?: string; regenerateCancelled?: boolean } = {}) =>
      maintenanceService.generateSchedules(payload),
    onSuccess: async (res) => {
      await invalidateAll();
      const createdCount = res.results.filter((r) => r.action === 'CREATED').length;
      const updatedCount = res.results.filter((r) => r.action === 'UPDATED_STATUS').length;
      toast.success(
        `PM schedules evaluated (${res.asOfDate}): ${createdCount} created, ${updatedCount} status updated.`,
      );
    },
  });

  const createCorrectiveOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateCorrectiveOrderInput) =>
      maintenanceService.createCorrectiveOrder(payload),
    onSuccess: async (created) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(created.id), created);
      await invalidateAll({ machineId: created.machineId, orderId: created.id });
      toast.success(`Corrective breakdown ticket ${created.ticketNumber} created.`);
    },
  });

  const updateOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      payload,
    }: {
      targetOrderId?: string;
      payload: UpdateMaintenanceOrderInput;
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.updateOrder(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, orderId: updated.id });
      toast.success(`Maintenance order ${updated.ticketNumber} updated.`);
    },
  });

  const assignOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetOrderId, assignedEmployeeId }: { targetOrderId?: string; assignedEmployeeId: string }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.assignOrder(id, { assignedEmployeeId });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, orderId: updated.id });
      toast.success(`Technician assigned to ${updated.ticketNumber}.`);
    },
  });

  const startOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      payload = {},
    }: {
      targetOrderId?: string;
      payload?: { downtimeStartedAt?: string; notes?: string | null };
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.startOrder(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, orderId: updated.id });
      toast.success(`Maintenance work started on ${updated.ticketNumber}.`);
    },
  });

  const completeOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      payload = {},
    }: {
      targetOrderId?: string;
      payload?: CompleteMaintenanceOrderInput;
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.completeOrder(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, orderId: updated.id });
      toast.success(`Work marked complete for ${updated.ticketNumber}.`);
    },
  });

  const verifyOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      verificationNotes,
    }: {
      targetOrderId?: string;
      verificationNotes?: string | null;
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.verifyOrder(id, { verificationNotes });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({ machineId: updated.machineId, orderId: updated.id });
      toast.success(`Order ${updated.ticketNumber} verified independently.`);
    },
  });

  const releaseOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetOrderId, releaseNotes }: { targetOrderId?: string; releaseNotes: string }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.releaseOrder(id, { releaseNotes });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({
        machineId: updated.machineId,
        planId: updated.planId ?? undefined,
        orderId: updated.id,
      });
      toast.success(`Blocking hold released on ${updated.ticketNumber}.`);
    },
  });

  const closeOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      closureNotes,
    }: {
      targetOrderId?: string;
      closureNotes?: string | null;
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.closeOrder(id, { closureNotes });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({
        machineId: updated.machineId,
        planId: updated.planId ?? undefined,
        orderId: updated.id,
      });
      toast.success(`Maintenance order ${updated.ticketNumber} closed.`);
    },
  });

  const cancelOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetOrderId, reason }: { targetOrderId?: string; reason: string }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.cancelOrder(id, { reason });
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.maintenanceOrders.detail(updated.id), updated);
      await invalidateAll({
        machineId: updated.machineId,
        planId: updated.planId ?? undefined,
        orderId: updated.id,
      });
      toast.success(`Maintenance order ${updated.ticketNumber} cancelled.`);
    },
  });

  const uploadOrderDocument = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetOrderId,
      file,
      documentKind,
      remarks,
    }: {
      targetOrderId?: string;
      file: File;
      documentKind: MaintenanceDocumentKind;
      remarks?: string | null;
    }) => {
      const id = targetOrderId ?? context.orderId;
      if (!id) throw new Error('Order ID is required.');
      return maintenanceService.uploadOrderDocument(id, { file, documentKind, remarks });
    },
    onSuccess: async (_doc, variables) => {
      const id = variables.targetOrderId ?? context.orderId;
      await invalidateAll({ orderId: id });
      toast.success('Maintenance document uploaded to private Document Vault.');
    },
  });

  return {
    createPlan,
    updatePlan,
    deactivatePlan,
    postponePlan,
    generateSchedules,
    createCorrectiveOrder,
    updateOrder,
    assignOrder,
    startOrder,
    completeOrder,
    verifyOrder,
    releaseOrder,
    closeOrder,
    cancelOrder,
    uploadOrderDocument,
  };
}
