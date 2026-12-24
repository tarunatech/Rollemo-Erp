import {
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  ChangeMachineStatusInput,
  CreateDowntimeInput,
  CreateMachineInput,
  DeactivateMachineInput,
  ListDowntimeQuery,
  ListMachinesQuery,
  MachineCategoryRecord,
  MachineDetailRecord,
  MachineDowntimeLogRecord,
  MachineOutcomesQuery,
  MachineOutcomesResponse,
  MachineRecord,
  ReactivateMachineInput,
  ResolveDowntimeInput,
  RetireMachineInput,
  UpdateMachineInput,
} from '../types/machines.types';

function cleanListParams(query?: ListMachinesQuery): Record<string, unknown> | undefined {
  if (!query) {
    return undefined;
  }

  const params: Record<string, unknown> = {};
  if (query.page !== undefined) params.page = query.page;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.search && query.search.trim().length > 0) params.search = query.search.trim();
  if (query.categoryId) params.categoryId = query.categoryId;
  if (query.categoryCode) params.categoryCode = query.categoryCode;
  if (query.status) params.status = query.status;
  if (query.isActive !== undefined) params.isActive = query.isActive;
  if (query.sortBy) params.sortBy = query.sortBy;
  if (query.sortOrder) params.sortOrder = query.sortOrder;

  return params;
}

export const machinesService = {
  listCategories(): Promise<MachineCategoryRecord[]> {
    return apiGet<MachineCategoryRecord[]>(API_ENDPOINTS.MACHINES.CATEGORIES);
  },

  listMachines(query?: ListMachinesQuery): Promise<PaginatedResult<MachineRecord>> {
    return apiGetPaginated<MachineRecord>(API_ENDPOINTS.MACHINES.LIST, {
      params: cleanListParams(query),
    });
  },

  getMachineDetail(machineId: string): Promise<MachineDetailRecord> {
    return apiGet<MachineDetailRecord>(API_ENDPOINTS.MACHINES.detail(machineId));
  },

  createMachine(payload: CreateMachineInput): Promise<MachineDetailRecord> {
    return apiPost<MachineDetailRecord, CreateMachineInput>(API_ENDPOINTS.MACHINES.create, payload);
  },

  updateMachine(machineId: string, payload: UpdateMachineInput): Promise<MachineDetailRecord> {
    return apiPatch<MachineDetailRecord, UpdateMachineInput>(
      API_ENDPOINTS.MACHINES.update(machineId),
      payload,
    );
  },

  changeMachineStatus(
    machineId: string,
    payload: ChangeMachineStatusInput,
  ): Promise<MachineDetailRecord> {
    return apiPost<MachineDetailRecord, ChangeMachineStatusInput>(
      API_ENDPOINTS.MACHINES.status(machineId),
      payload,
    );
  },

  deactivateMachine(
    machineId: string,
    payload: DeactivateMachineInput,
  ): Promise<MachineDetailRecord> {
    return apiPost<MachineDetailRecord, DeactivateMachineInput>(
      API_ENDPOINTS.MACHINES.deactivate(machineId),
      payload,
    );
  },

  reactivateMachine(
    machineId: string,
    payload: ReactivateMachineInput,
  ): Promise<MachineDetailRecord> {
    return apiPost<MachineDetailRecord, ReactivateMachineInput>(
      API_ENDPOINTS.MACHINES.reactivate(machineId),
      payload,
    );
  },

  retireMachine(
    machineId: string,
    payload: RetireMachineInput,
  ): Promise<MachineDetailRecord> {
    return apiPost<MachineDetailRecord, RetireMachineInput>(
      API_ENDPOINTS.MACHINES.retire(machineId),
      payload,
    );
  },

  getMachineOutcomes(
    machineId: string,
    query?: MachineOutcomesQuery,
  ): Promise<MachineOutcomesResponse> {
    const params: Record<string, unknown> = {};
    if (query?.dateFrom) params.dateFrom = query.dateFrom;
    if (query?.dateTo) params.dateTo = query.dateTo;
    return apiGet<MachineOutcomesResponse>(API_ENDPOINTS.MACHINES.outcomes(machineId), {
      params,
    });
  },

  listMachineDowntime(
    machineId: string,
    query?: ListDowntimeQuery,
  ): Promise<PaginatedResult<MachineDowntimeLogRecord>> {
    const params: Record<string, unknown> = {};
    if (query?.page !== undefined) params.page = query.page;
    if (query?.limit !== undefined) params.limit = query.limit;
    if (query?.category) params.category = query.category;
    if (query?.status) params.status = query.status;
    if (query?.dateFrom) params.dateFrom = query.dateFrom;
    if (query?.dateTo) params.dateTo = query.dateTo;
    return apiGetPaginated<MachineDowntimeLogRecord>(API_ENDPOINTS.MACHINES.downtime(machineId), {
      params,
    });
  },

  logMachineDowntime(
    machineId: string,
    payload: CreateDowntimeInput,
  ): Promise<MachineDowntimeLogRecord> {
    return apiPost<MachineDowntimeLogRecord, CreateDowntimeInput>(
      API_ENDPOINTS.MACHINES.downtime(machineId),
      payload,
    );
  },

  resolveMachineDowntime(
    machineId: string,
    downtimeId: string,
    payload: ResolveDowntimeInput,
  ): Promise<MachineDowntimeLogRecord> {
    return apiPost<MachineDowntimeLogRecord, ResolveDowntimeInput>(
      API_ENDPOINTS.MACHINES.downtimeResolve(machineId, downtimeId),
      payload,
    );
  },
};
