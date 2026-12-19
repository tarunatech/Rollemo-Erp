import { ArrowDownUp, Clock, Download, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { ReportKpiCard } from '../components/ReportKpiCard';
import { ReportsWorkspaceNav } from '../components/ReportsWorkspaceNav';
import {
  useReportCatalogQuery,
  useReportDetailQuery,
  useReportFilterOptionsQuery,
} from '../hooks/useReports';
import { reportsService } from '../services/reports.service';
import type {
  ExportFormat,
  ReportColumnDef,
  ReportTableRow,
} from '../types/reports.types';

function resolveRowLink(template: string | undefined, row: ReportTableRow): string | null {
  if (!template) return null;
  let missingParam = false;
  const resolved = template.replace(/\{([^}]+)\}/g, (_m, key: string) => {
    const val = row[key];
    if (val === null || val === undefined || val === '') {
      missingParam = true;
      return '';
    }
    return encodeURIComponent(String(val));
  });
  return missingParam ? null : resolved;
}

function formatCellValue(col: ReportColumnDef, raw: ReportTableRow[string]): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';

  if (col.format === 'currency_inr') {
    const num = Number(raw);
    return Number.isFinite(num)
      ? `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : String(raw);
  }
  if (col.format === 'number') {
    const num = Number(raw);
    return Number.isFinite(num) ? num.toLocaleString('en-IN') : String(raw);
  }
  if (col.format === 'percent') {
    const num = Number(raw);
    return Number.isFinite(num) ? `${(Math.round(num * 10) / 10).toFixed(1)}%` : String(raw);
  }
  return String(raw);
}

function statusBadgeTone(val: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  const upper = val.toUpperCase();
  if (
    upper.includes('APPROVED') ||
    upper === 'CONFIRMED' ||
    upper === 'COMPLETED' ||
    upper === 'ACTIVE' ||
    upper === 'VERIFIED' ||
    upper === 'ON_SCHEDULE' ||
    upper === 'YES'
  ) {
    return 'success';
  }
  if (upper.includes('BREAKDOWN') || upper.includes('OVERDUE') || upper.includes('REJECTED') || upper === 'EXPIRED' || upper === 'CANCELLED') {
    return 'danger';
  }
  if (upper.includes('PENDING') || upper.includes('HOLD') || upper === 'NEEDS_REVIEW' || upper === 'MAINTENANCE') {
    return 'warning';
  }
  if (upper === 'ISSUED' || upper === 'SENT' || upper === 'IN_PROGRESS') {
    return 'info';
  }
  return 'neutral';
}

export function ReportViewerPage() {
  const { reportKey = '' } = useParams<{ reportKey: string }>();

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [machineId, setMachineId] = useState('');
  const [shiftDefinitionId, setShiftDefinitionId] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [sortBy, setSortBy] = useState<string | undefined>(undefined);
  const [sortDir, setSortDir] = useState<'asc' | 'desc' | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const catalogQuery = useReportCatalogQuery();
  const filterOptionsQuery = useReportFilterOptionsQuery();

  const queryParams = {
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    search: searchInput.trim() || undefined,
    status: statusFilter.trim() || undefined,
    customerId: customerId || undefined,
    vendorId: vendorId || undefined,
    machineId: machineId || undefined,
    shiftDefinitionId: shiftDefinitionId || undefined,
    assignedToUserId: assignedToUserId || undefined,
    sortBy,
    sortDir,
    page,
    limit: 25,
  };

  const detailQuery = useReportDetailQuery(reportKey, queryParams);

  const handleExport = async (format: ExportFormat) => {
    setExportError(null);
    setExportingFormat(format);
    try {
      await reportsService.exportReport(reportKey, format, queryParams);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading report dataset..." />;
  }

  if (detailQuery.isError) {
    return (
      <ErrorState
        title="Unable to load report"
        message={detailQuery.error?.message || 'Permission denied or report query failed.'}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const data = detailQuery.data;
  if (!data) {
    return <EmptyState title="Report not found" />;
  }

  const { report } = data;
  const supported = new Set(report.supportedFilters);
  const opts = filterOptionsQuery.data;

  const tableColumns: TableColumn<ReportTableRow>[] = report.columns.map((col) => ({
    key: col.key,
    header: col.label,
    className: col.align === 'right' ? 'text-right' : undefined,
    render: (row) => {
      const raw = row[col.key];
      if (col.format === 'link') {
        const href = resolveRowLink(col.linkTemplate ?? report.drillDownRouteTemplate ?? undefined, row);
        const display = formatCellValue(col, raw);
        return href ? (
          <Link
            to={href}
            className="font-semibold text-[#1E1F22] underline decoration-[#F5B800] underline-offset-2 hover:text-[#8A6600]"
          >
            {display}
          </Link>
        ) : (
          <span className="font-medium text-[#1E1F22]">{display}</span>
        );
      }

      if (col.format === 'status' && raw !== null && raw !== undefined && raw !== '') {
        const text = typeof raw === 'boolean' ? (raw ? 'YES' : 'NO') : String(raw);
        return <Badge tone={statusBadgeTone(text)}>{text}</Badge>;
      }

      return (
        <span className={col.align === 'right' ? 'font-mono text-xs' : 'text-sm text-[#1E1F22]'}>
          {formatCellValue(col, raw)}
        </span>
      );
    },
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={report.title}
        description={report.description}
        breadcrumbs={[
          { label: 'ERP', to: ROUTES.DASHBOARD },
          { label: 'Reports & BI', to: ROUTES.REPORTS },
          { label: report.category.toUpperCase(), to: ROUTES.reportsCategory(report.category) },
          { label: report.title },
        ]}
        actions={
          data.exportAllowed ? (
            <div className="flex flex-wrap items-center gap-2">
              {(['csv', 'xlsx', 'pdf'] as const).map((fmt) => (
                <Button
                  key={fmt}
                  size="sm"
                  variant={fmt === 'csv' ? 'primary' : 'outline'}
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  isLoading={exportingFormat === fmt}
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport(fmt)}
                >
                  Export {fmt.toUpperCase()}
                </Button>
              ))}
            </div>
          ) : (
            <Badge tone="neutral">Export Locked</Badge>
          )
        }
      />

      {catalogQuery.data?.categories && (
        <ReportsWorkspaceNav categories={catalogQuery.data.categories} />
      )}

      {exportError && (
        <div className="rounded border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700">
          {exportError}
        </div>
      )}

      {data.kpis.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.kpis.map((metric) => (
            <ReportKpiCard key={metric.key} metric={metric} />
          ))}
        </div>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          {supported.has('dateRange') && (
            <>
              <div className="w-40">
                <Input
                  type="date"
                  label="Date From"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="w-40">
                <Input
                  type="date"
                  label="Date To"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
            </>
          )}

          {supported.has('customerId') && opts && (
            <div className="w-52">
              <Select
                label="Customer"
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Customers' },
                  ...opts.customers.map((c) => ({ value: c.id, label: c.label })),
                ]}
              />
            </div>
          )}

          {supported.has('vendorId') && opts && (
            <div className="w-52">
              <Select
                label="Vendor"
                value={vendorId}
                onChange={(e) => {
                  setVendorId(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Vendors' },
                  ...opts.vendors.map((v) => ({ value: v.id, label: v.label })),
                ]}
              />
            </div>
          )}

          {supported.has('machineId') && opts && (
            <div className="w-52">
              <Select
                label="Machine"
                value={machineId}
                onChange={(e) => {
                  setMachineId(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Machines' },
                  ...opts.machines.map((m) => ({ value: m.id, label: m.label })),
                ]}
              />
            </div>
          )}

          {supported.has('shiftDefinitionId') && opts && (
            <div className="w-48">
              <Select
                label="Shift"
                value={shiftDefinitionId}
                onChange={(e) => {
                  setShiftDefinitionId(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Shifts' },
                  ...opts.shifts.map((s) => ({ value: s.id, label: s.label })),
                ]}
              />
            </div>
          )}

          {supported.has('assignedToUserId') && opts && (
            <div className="w-52">
              <Select
                label="Assigned Owner"
                value={assignedToUserId}
                onChange={(e) => {
                  setAssignedToUserId(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All Users' },
                  ...opts.users.map((u) => ({ value: u.id, label: u.label })),
                ]}
              />
            </div>
          )}

          {supported.has('status') && (
            <div className="w-40">
              <Input
                label="Status"
                placeholder="e.g. CONFIRMED"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          )}

          {supported.has('search') && (
            <div className="w-56">
              <Input
                label="Search"
                placeholder="Code, name, PO, part..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          )}

          <div className="w-44">
            <Select
              label="Sort Column"
              value={sortBy ?? report.defaultSortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              options={report.columns.map((c) => ({ value: c.key, label: c.label }))}
            />
          </div>

          <Button
            size="sm"
            variant="outline"
            leftIcon={<ArrowDownUp className="h-3.5 w-3.5" />}
            onClick={() => {
              const currentDir = sortDir ?? report.defaultSortDir;
              setSortDir(currentDir === 'asc' ? 'desc' : 'asc');
              setPage(1);
            }}
          >
            {(sortDir ?? report.defaultSortDir).toUpperCase()}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setSearchInput('');
              setStatusFilter('');
              setCustomerId('');
              setVendorId('');
              setMachineId('');
              setShiftDefinitionId('');
              setAssignedToUserId('');
              setSortBy(undefined);
              setSortDir(undefined);
              setPage(1);
            }}
          >
            Reset
          </Button>

          <div className="ml-auto flex items-center gap-3 text-xs text-[#5C5F66]">
            <span className="inline-flex items-center gap-1">
              <Search className="h-3.5 w-3.5" />
              {data.meta.total.toLocaleString('en-IN')} rows
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {data.queryDurationMs} ms
            </span>
          </div>
        </div>
      </Card>

      {data.rows.length === 0 ? (
        <EmptyState
          title="No matching rows found"
          description="Try broadening your date window or clearing status/search filters."
        />
      ) : (
        <Table
          columns={tableColumns}
          data={data.rows}
          rowKey={(row) =>
            String(
              row.id ??
                row.costingSheetId ??
                row.rawMaterialId ??
                row.customerPartNumber ??
                row.employeeCode ??
                row.machineCode ??
                JSON.stringify(row),
            )
          }
          pagination={data.meta}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      )}
    </div>
  );
}
