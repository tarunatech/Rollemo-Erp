import { CheckCircle, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/common';
import { Button, Card } from '@/components/ui';
import { ImportConfirmationDialog } from '../components/ImportConfirmationDialog';
import { ImportPreviewTable } from '../components/ImportPreviewTable';
import { ImportReconciliationReportView } from '../components/ImportReconciliationReport';
import { ImportSummaryCards } from '../components/ImportSummaryCards';
import { ImportUploadSection } from '../components/ImportUploadSection';
import {
  useCommitImport,
  useUpdateImportDecisions,
  useUploadImportPreview,
} from '../hooks/useItemMasterImport';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import type {
  ImportPreviewSummary,
  ImportReconciliationReport,
  PreviewDecisionValue,
} from '../types/itemMaster.types';

export function ItemMasterImportPage() {
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [originalFilename, setOriginalFilename] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportPreviewSummary | null>(null);
  const [reconciliation, setReconciliation] = useState<ImportReconciliationReport | null>(null);

  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [pendingDecisionKey, setPendingDecisionKey] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  const uploadMutation = useUploadImportPreview();
  const decisionMutation = useUpdateImportDecisions(previewToken);
  const commitMutation = useCommitImport();

  const handleUpload = async (file: File) => {
    if (uploadMutation.isPending) {
      return;
    }

    setUploadError(null);
    setDecisionError(null);
    setCommitError(null);
    setUploadProgress(0);

    try {
      const response = await uploadMutation.mutateAsync({
        file,
        onUploadProgress: setUploadProgress,
      });
      setPreviewToken(response.previewToken);
      setOriginalFilename(response.originalFilename);
      setExpiresAt(response.expiresAt);
      setSummary(response.summary);
      setReconciliation(null);
    } catch (error) {
      setUploadError(extractApiErrorMessage(error, 'Failed to preview Excel workbook.'));
    }
  };

  const handleDecision = async (recordKey: string, decision: PreviewDecisionValue) => {
    if (!previewToken || pendingDecisionKey !== null || decisionMutation.isPending) {
      return;
    }

    setDecisionError(null);
    setPendingDecisionKey(recordKey);

    try {
      const updated = await decisionMutation.mutateAsync([{ recordKey, decision }]);
      setSummary(updated.summary);
      setExpiresAt(updated.expiresAt);
    } catch (error) {
      setDecisionError(extractApiErrorMessage(error, 'Failed to save record decision.'));
    } finally {
      setPendingDecisionKey(null);
    }
  };

  const handleOpenConfirm = () => {
    setCommitError(null);
    setConfirmOpen(true);
  };

  const handleConfirmCommit = async () => {
    if (!previewToken || commitMutation.isPending) {
      return;
    }

    setCommitError(null);

    try {
      const report = await commitMutation.mutateAsync(previewToken);
      setConfirmOpen(false);
      setPreviewToken(null);
      setSummary(null);
      setExpiresAt(null);
      setReconciliation(report);
    } catch (error) {
      setCommitError(
        extractApiErrorMessage(
          error,
          'Failed to commit import. The preview token may have expired or already been used.',
        ),
      );
    }
  };

  const handleReset = () => {
    setPreviewToken(null);
    setOriginalFilename('');
    setExpiresAt(null);
    setSummary(null);
    setReconciliation(null);
    setUploadProgress(0);
    setUploadError(null);
    setDecisionError(null);
    setCommitError(null);
    setConfirmOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Item Master Excel Import"
        description="Upload a client .xlsx workbook, review parsed materials, sizes, suppliers, and parts, and commit approved changes."
        breadcrumbs={[
          { label: 'Item Master' },
          { label: 'Excel Import' },
        ]}
        actions={
          previewToken && !reconciliation ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={handleReset}
                disabled={commitMutation.isPending || pendingDecisionKey !== null}
              >
                <RefreshCw className="mr-1.5 h-4 w-4" />
                Upload Another File
              </Button>
              <Button
                type="button"
                onClick={handleOpenConfirm}
                disabled={commitMutation.isPending || pendingDecisionKey !== null}
              >
                <CheckCircle className="mr-1.5 h-4 w-4" />
                Commit Import
              </Button>
            </div>
          ) : undefined
        }
      />

      {reconciliation ? (
        <ImportReconciliationReportView report={reconciliation} onStartNewImport={handleReset} />
      ) : !previewToken || !summary ? (
        <ImportUploadSection
          onUpload={(file) => {
            void handleUpload(file);
          }}
          isUploading={uploadMutation.isPending}
          uploadProgress={uploadProgress}
          errorMessage={uploadError}
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-[#1E1F22]">
                Previewing workbook: <span className="font-semibold">{originalFilename}</span>
              </div>
              {expiresAt && (
                <div className="text-xs text-[#5C5F66]">
                  Preview expires: {new Date(expiresAt).toLocaleString()}
                </div>
              )}
            </div>
          </Card>

          {decisionError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {decisionError}
            </div>
          )}

          <ImportSummaryCards summary={summary} />

          <ImportPreviewTable
            previewToken={previewToken}
            summary={summary}
            onDecision={(recordKey, decision) => {
              void handleDecision(recordKey, decision);
            }}
            pendingDecisionKey={pendingDecisionKey}
          />

          <ImportConfirmationDialog
            open={confirmOpen}
            onClose={() => {
              setCommitError(null);
              setConfirmOpen(false);
            }}
            onConfirm={() => {
              void handleConfirmCommit();
            }}
            summary={summary}
            isPending={commitMutation.isPending}
            errorMessage={commitError}
          />
        </div>
      )}
    </div>
  );
}
