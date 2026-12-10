import { describe, expect, it } from 'vitest';
import { createAppQueryClient, shouldRetryQuery } from '@/app/providers/queryClient';
import { CACHE_POLICIES, createModuleQueryKeys, QUERY_KEYS } from '@/constants/queryKeys';
import { NormalizedApiError } from '@/services/api/interceptors';
import { useUiStore } from '@/store/ui.store';

describe('TanStack Query & Zustand foundation', () => {
  it('configures QueryClient with expected cache policies and retry defaults', () => {
    const queryClient = createAppQueryClient();
    const defaults = queryClient.getDefaultOptions();

    expect(defaults.queries?.staleTime).toBe(CACHE_POLICIES.STANDARD.staleTime);
    expect(defaults.queries?.gcTime).toBe(CACHE_POLICIES.STANDARD.gcTime);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries?.refetchOnReconnect).toBe('always');
    expect(defaults.mutations?.retry).toBe(0);
  });

  it('skips retries for 4xx client errors and canceled requests, retries transient errors once', () => {
    expect(shouldRetryQuery(0, new NormalizedApiError(401, 'UNAUTHORIZED', 'Unauthorized'))).toBe(false);
    expect(shouldRetryQuery(0, new NormalizedApiError(404, 'NOT_FOUND', 'Missing'))).toBe(false);
    expect(shouldRetryQuery(0, new NormalizedApiError(0, 'REQUEST_CANCELED', 'Canceled'))).toBe(false);
    expect(shouldRetryQuery(0, new NormalizedApiError(503, 'UNAVAILABLE', 'Retryable'))).toBe(true);
    expect(shouldRetryQuery(1, new NormalizedApiError(503, 'UNAVAILABLE', 'Maxed out'))).toBe(false);
  });

  it('builds consistent hierarchical module query keys', () => {
    const workOrderKeys = createModuleQueryKeys<{ status?: string }>('work-orders');

    expect(workOrderKeys.all).toEqual(['work-orders']);
    expect(workOrderKeys.lists()).toEqual(['work-orders', 'list']);
    expect(workOrderKeys.list({ status: 'OPEN' })).toEqual([
      'work-orders',
      'list',
      { status: 'OPEN' },
    ]);
    expect(workOrderKeys.details()).toEqual(['work-orders', 'detail']);
    expect(workOrderKeys.detail('WO-42')).toEqual(['work-orders', 'detail', 'WO-42']);
    expect(QUERY_KEYS.health).toEqual(['health']);
  });

  it('keeps Zustand store scoped to shared client UI preferences', () => {
    const initial = useUiStore.getState();
    expect(initial.sidebarCollapsed).toBe(false);

    initial.toggleSidebar();
    initial.setActivePlant('GIDC-TR');
    initial.setCurrency('USD');

    const updated = useUiStore.getState();
    expect(updated.sidebarCollapsed).toBe(true);
    expect(updated.activePlant).toBe('GIDC-TR');
    expect(updated.currency).toBe('USD');
  });
});
