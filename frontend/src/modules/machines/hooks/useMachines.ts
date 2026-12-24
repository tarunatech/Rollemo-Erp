import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { machinesService } from '../services/machines.service';
import type {
  ChangeMachineStatusInput,
  CreateDowntimeInput,
  CreateMachineInput,
  DeactivateMachineInput,
  ListDowntimeQuery,
  ListMachinesQuery,
  MachineOutcomesQuery,
  ReactivateMachineInput,
  ResolveDowntimeInput,
  RetireMachineInput,
  UpdateMachineInput,
} from '../types/machines.types';

export function useMachineCategoriesQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.machines.categories,
    queryFn: () => machinesService.listCategories(),
    staleTime: 5 * 60_000,
  });
}

export function useMachinesListQuery(
  query: ListMachinesQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.list(query as Record<string, unknown>),
    queryFn: () => machinesService.listMachines(query),
    enabled: options.enabled ?? true,
  });
}

export function useMachineDetailQuery(machineId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.detail(machineId),
    queryFn: () => machinesService.getMachineDetail(machineId),
    enabled: Boolean(machineId),
  });
}

export function useMachineOutcomesQuery(
  machineId: string,
  query: MachineOutcomesQuery = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.outcomes(machineId, query as Record<string, unknown>),
    queryFn: () => machinesService.getMachineOutcomes(machineId, query),
    enabled: (options.enabled ?? true) && Boolean(machineId),
  });
}

export function useMachineDowntimeQuery(
  machineId: string,
  query: ListDowntimeQuery = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.machines.downtime(machineId, query as Record<string, unknown>),
    queryFn: () => machinesService.listMachineDowntime(machineId, query),
    enabled: (options.enabled ?? true) && Boolean(machineId),
  });
}

export function useMachineMutations(machineId?: string) {
  const queryClient = useQueryClient();

  const invalidateMachineCaches = async (targetMachineId?: string) => {
    const tasks: Array<Promise<void>> = [
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.lists() }),
    ];
    const resolvedId = targetMachineId ?? machineId;
    if (resolvedId) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.machines.detail(resolvedId) }),
        queryClient.invalidateQueries({ queryKey: ['machines', 'outcomes', resolvedId] }),
        queryClient.invalidateQueries({ queryKey: ['machines', 'downtime', resolvedId] }),
      );
    }
    await Promise.all(tasks);
  };

  const createMachine = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateMachineInput) => machinesService.createMachine(payload),
    onSuccess: async (created) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(created.id), created);
      await invalidateMachineCaches(created.id);
      toast.success(`Machine ${created.machineCode} created.`);
    },
  });

  const updateMachine = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: UpdateMachineInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required for update.');
      }
      return machinesService.updateMachine(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(updated.id), updated);
      await invalidateMachineCaches(updated.id);
      toast.success(`Machine ${updated.machineCode} updated.`);
    },
  });

  const changeStatus = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: ChangeMachineStatusInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required for status change.');
      }
      return machinesService.changeMachineStatus(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(updated.id), updated);
      await invalidateMachineCaches(updated.id);
      toast.success(`Machine ${updated.machineCode} status changed to ${updated.status}.`);
    },
  });

  const deactivateMachine = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: DeactivateMachineInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required for deactivation.');
      }
      return machinesService.deactivateMachine(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(updated.id), updated);
      await invalidateMachineCaches(updated.id);
      toast.success(`Machine ${updated.machineCode} deactivated.`);
    },
  });

  const reactivateMachine = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: ReactivateMachineInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required for reactivation.');
      }
      return machinesService.reactivateMachine(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(updated.id), updated);
      await invalidateMachineCaches(updated.id);
      toast.success(`Machine ${updated.machineCode} reactivated.`);
    },
  });

  const retireMachine = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: RetireMachineInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required for retirement.');
      }
      return machinesService.retireMachine(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.machines.detail(updated.id), updated);
      await invalidateMachineCaches(updated.id);
      toast.success(`Machine ${updated.machineCode} permanently retired.`);
    },
  });

  const logDowntime = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      payload,
    }: {
      targetId?: string;
      payload: CreateDowntimeInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required to log downtime.');
      }
      return machinesService.logMachineDowntime(id, payload);
    },
    onSuccess: async (created) => {
      await invalidateMachineCaches(created.machineId);
      toast.success(`Downtime ${created.downtimeNumber} logged.`);
    },
  });

  const resolveDowntime = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetId,
      downtimeId,
      payload,
    }: {
      targetId?: string;
      downtimeId: string;
      payload: ResolveDowntimeInput;
    }) => {
      const id = targetId ?? machineId;
      if (!id) {
        throw new Error('Machine ID is required to resolve downtime.');
      }
      return machinesService.resolveMachineDowntime(id, downtimeId, payload);
    },
    onSuccess: async (resolved) => {
      await invalidateMachineCaches(resolved.machineId);
      toast.success(`Downtime ${resolved.downtimeNumber} resolved.`);
    },
  });

  return {
    createMachine,
    updateMachine,
    changeStatus,
    deactivateMachine,
    reactivateMachine,
    retireMachine,
    logDowntime,
    resolveDowntime,
  };
}
