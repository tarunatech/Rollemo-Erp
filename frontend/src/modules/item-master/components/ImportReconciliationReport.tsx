import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Button, Card } from '@/components/ui';
import type { ImportReconciliationReport } from '../types/itemMaster.types';

export interface ImportReconciliationReportProps {
  report: ImportReconciliationReport;
  onStartNewImport: () => void;
}

export function ImportReconciliationReportView({
  report,
  onStartNewImport,
}: ImportReconciliationReportProps) {
  return (
    <Card>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <div>
              <h2 className="text-lg font-semibold text-[#1E1F22]">
                Import Reconciliation Report
              </h2>
              <p className="text-sm text-[#5C5F66]">
                Workbook: <span className="font-medium text-[#1E1F22]">{report.originalFilename}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={ROUTES.ITEM_MASTER_RAW_MATERIALS}
              className="inline-flex h-9 items-center rounded-md border border-[#E5E2DA] bg-white px-3 text-sm font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
            >
              View Raw Materials
            </Link>
            <Link
              to={ROUTES.ITEM_MASTER_PARTS}
              className="inline-flex h-9 items-center rounded-md border border-[#E5E2DA] bg-white px-3 text-sm font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
            >
              View Parts
            </Link>
            <Button type="button" onClick={onStartNewImport}>
              Start New Import
            </Button>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Total Processed</dt>
            <dd className="mt-1 text-xl font-bold text-[#1E1F22]">{report.totalProcessed}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Inserted</dt>
            <dd className="mt-1 text-xl font-bold text-emerald-700">{report.inserted}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Updated</dt>
            <dd className="mt-1 text-xl font-bold text-blue-700">{report.updated}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Skipped</dt>
            <dd className="mt-1 text-xl font-bold text-[#1E1F22]">{report.skipped}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Kept Existing</dt>
            <dd className="mt-1 text-xl font-bold text-[#1E1F22]">{report.keptExisting}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Needs Review</dt>
            <dd className="mt-1 text-xl font-bold text-amber-700">{report.reviewRequired}</dd>
          </div>
          <div className="rounded-md border border-[#E5E2DA] p-3">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Failed</dt>
            <dd className="mt-1 text-xl font-bold text-red-700">{report.failedCount}</dd>
          </div>
        </dl>

        {report.failedRecords.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-red-700">Failed Records</h3>
            <div className="overflow-x-auto rounded-md border border-red-200">
              <table className="min-w-full divide-y divide-red-200 text-xs">
                <thead className="bg-red-50 text-left font-semibold text-red-900">
                  <tr>
                    <th className="px-3 py-2">Sheet</th>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Record Key</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-red-100 bg-white">
                  {report.failedRecords.map((rec) => (
                    <tr key={`${rec.recordKey}-${rec.excelRow}`}>
                      <td className="px-3 py-2 text-[#1E1F22]">{rec.sourceSheet}</td>
                      <td className="px-3 py-2 font-mono text-[#5C5F66]">#{rec.excelRow}</td>
                      <td className="px-3 py-2 font-mono text-[#5C5F66]">{rec.recordKey}</td>
                      <td className="px-3 py-2 text-red-700">{rec.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
