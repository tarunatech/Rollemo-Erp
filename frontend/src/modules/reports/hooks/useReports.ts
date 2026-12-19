import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { reportsService } from '../services/reports.service';
import type { ReportQueryParams } from '../types/reports.types';

export function useReportCatalogQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: QUERY_KEYS.reports.catalog(),
    queryFn: () => reportsService.getCatalog(),
    enabled: options?.enabled ?? true,
  });
}

export function useReportFilterOptionsQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: QUERY_KEYS.reports.filterOptions(),
    queryFn: () => reportsService.getFilterOptions(),
    enabled: options?.enabled ?? true,
    staleTime: 60_000,
  });
}

export function useExecutiveOverviewQuery(
  params?: ReportQueryParams,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: QUERY_KEYS.reports.executive(params as Record<string, unknown> | undefined),
    queryFn: () => reportsService.getExecutiveOverview(params),
    enabled: options?.enabled ?? true,
  });
}

export function useReportCategorySummaryQuery(
  category: string,
  params?: ReportQueryParams,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: QUERY_KEYS.reports.categorySummary(
      category,
      params as Record<string, unknown> | undefined,
    ),
    queryFn: () => reportsService.getCategorySummary(category, params),
    enabled: Boolean(category) && (options?.enabled ?? true),
  });
}

export function useReportDetailQuery(
  reportKey: string,
  params?: ReportQueryParams,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: QUERY_KEYS.reports.detail(
      reportKey,
      params as Record<string, unknown> | undefined,
    ),
    queryFn: () => reportsService.getReportDetail(reportKey, params),
    enabled: Boolean(reportKey) && (options?.enabled ?? true),
  });
}
