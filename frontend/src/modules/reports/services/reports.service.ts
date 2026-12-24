import { apiClient, apiGet } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  ExecutiveOverviewResponse,
  ExportFormat,
  ReportCatalogResponse,
  ReportCategorySummaryResponse,
  ReportDetailResponse,
  ReportFilterOptionsResponse,
  ReportQueryParams,
} from '../types/reports.types';

function cleanReportParams(params?: ReportQueryParams): Record<string, unknown> | undefined {
  if (!params) return undefined;
  const cleaned: Record<string, unknown> = {};
  if (params.dateFrom) cleaned.dateFrom = params.dateFrom;
  if (params.dateTo) cleaned.dateTo = params.dateTo;
  if (params.comparePreviousPeriod !== undefined) {
    cleaned.comparePreviousPeriod = params.comparePreviousPeriod;
  }
  if (params.customerId) cleaned.customerId = params.customerId;
  if (params.vendorId) cleaned.vendorId = params.vendorId;
  if (params.machineId) cleaned.machineId = params.machineId;
  if (params.shiftDefinitionId) cleaned.shiftDefinitionId = params.shiftDefinitionId;
  if (params.assignedToUserId) cleaned.assignedToUserId = params.assignedToUserId;
  if (params.status) cleaned.status = params.status;
  if (params.search?.trim()) cleaned.search = params.search.trim();
  if (params.sortBy) cleaned.sortBy = params.sortBy;
  if (params.sortDir) cleaned.sortDir = params.sortDir;
  if (params.page !== undefined) cleaned.page = params.page;
  if (params.limit !== undefined) cleaned.limit = params.limit;
  return cleaned;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

function parseFilenameFromHeader(disposition: string | undefined, fallbackName: string): string {
  if (!disposition) return fallbackName;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const simpleMatch = /filename="?([^";]+)"?/i.exec(disposition);
  return simpleMatch?.[1]?.trim() || fallbackName;
}

export const reportsService = {
  getCatalog(): Promise<ReportCatalogResponse> {
    return apiGet<ReportCatalogResponse>(API_ENDPOINTS.REPORTS.catalog);
  },

  getFilterOptions(): Promise<ReportFilterOptionsResponse> {
    return apiGet<ReportFilterOptionsResponse>(API_ENDPOINTS.REPORTS.filterOptions);
  },

  getExecutiveOverview(params?: ReportQueryParams): Promise<ExecutiveOverviewResponse> {
    return apiGet<ExecutiveOverviewResponse>(API_ENDPOINTS.REPORTS.executive, {
      params: cleanReportParams(params),
    });
  },

  getCategorySummary(
    category: string,
    params?: ReportQueryParams,
  ): Promise<ReportCategorySummaryResponse> {
    return apiGet<ReportCategorySummaryResponse>(
      API_ENDPOINTS.REPORTS.categorySummary(category),
      { params: cleanReportParams(params) },
    );
  },

  getReportDetail(
    reportKey: string,
    params?: ReportQueryParams,
  ): Promise<ReportDetailResponse> {
    return apiGet<ReportDetailResponse>(API_ENDPOINTS.REPORTS.detail(reportKey), {
      params: cleanReportParams(params),
    });
  },

  async exportReport(
    reportKey: string,
    format: ExportFormat,
    params?: ReportQueryParams,
  ): Promise<void> {
    const cleaned = cleanReportParams(params) ?? {};
    const res = await apiClient.get<Blob>(API_ENDPOINTS.REPORTS.exportReport(reportKey), {
      params: { ...cleaned, format },
      responseType: 'blob',
    });
    const fallbackName = `${reportKey}_${new Date().toISOString().slice(0, 10)}.${format}`;
    const headerDisp =
      typeof res.headers?.['content-disposition'] === 'string'
        ? res.headers['content-disposition']
        : undefined;
    triggerBlobDownload(res.data, parseFilenameFromHeader(headerDisp, fallbackName));
  },
};
