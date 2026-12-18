import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { machinesService } from '../services/machines.service';
import type {
  ChangeMachineStatusInput,
  CreateMachineInput,
  DeactivateMachineInput,
  ListMachinesQuery,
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

  return {
    createMachine,
    updateMachine,
    changeStatus,
    deactivateMachine,
  };
}
