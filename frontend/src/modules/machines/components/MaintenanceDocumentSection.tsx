import { Download, FileText, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Card, Input, Select } from '@/components/ui';
import { useAuthStore } from '@/store/auth.store';
import { maintenanceService } from '../services/maintenance.service';
import type {
  MaintenanceDocumentKind,
  MaintenanceOrderDetailRecord,
} from '../types/maintenance.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import {
  formatFileSizeBytes,
  formatMaintenanceDocKindLabel,
  getPermittedUploadDocumentKinds,
} from '../utils/maintenanceFormat';
import { MaintenanceDocumentKindBadge } from './MaintenanceBadges';

interface MaintenanceDocumentSectionProps {
  order: MaintenanceOrderDetailRecord;
  isUploading: boolean;
  onUpload: (payload: {
    file: File;
    documentKind: MaintenanceDocumentKind;
    remarks?: string | null;
  }) => Promise<void>;
}

export function MaintenanceDocumentSection({
  order,
  isUploading,
  onUpload,
}: MaintenanceDocumentSectionProps) {
  const user = useAuthStore((s) => s.user);
  const permittedKinds = getPermittedUploadDocumentKinds(user, order);

  const [documentKind, setDocumentKind] = useState<MaintenanceDocumentKind | ''>(
    permittedKinds[0] ?? '',
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [remarks, setRemarks] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const activeKind: MaintenanceDocumentKind | '' =
    documentKind && permittedKinds.includes(documentKind)
      ? documentKind
      : (permittedKinds[0] ?? '');

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isUploading) return;
    if (!activeKind) {
      setUploadError('You do not have permission to upload documents at this order stage.');
      return;
    }
    if (!selectedFile) {
      setUploadError('Select a PDF, image, or report file before uploading.');
      return;
    }

    setUploadError(null);
    try {
      await onUpload({
        file: selectedFile,
        documentKind: activeKind,
        remarks: remarks.trim() || null,
      });
      setSelectedFile(null);
      setRemarks('');
    } catch (error) {
      setUploadError(getSafeMachineErrorMessage(error, 'Failed uploading maintenance document.'));
    }
  };

  const handleDownload = async (documentId: string, fileName: string) => {
    setDownloadError(null);
    setDownloadingId(documentId);
    try {
      await maintenanceService.downloadOrderDocument(order.id, documentId, fileName);
    } catch (error) {
      setDownloadError(getSafeMachineErrorMessage(error, 'Failed downloading maintenance document.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {permittedKinds.length > 0 ? (
        <Card
          title="Upload Maintenance Evidence"
          subtitle="Files are stored in the private Document Vault and streamed only to authorized ERP sessions"
        >
          <form onSubmit={handleUploadSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Select
                name="documentKind"
                label="Evidence Category *"
                value={activeKind}
                onChange={(e) => setDocumentKind(e.target.value as MaintenanceDocumentKind)}
                options={permittedKinds.map((kind) => ({
                  value: kind,
                  label: formatMaintenanceDocKindLabel(kind),
                }))}
              />

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="maint-doc-file"
                  className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Document File <span className="text-rose-600">*</span>
                </label>
                <input
                  id="maint-doc-file"
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1.5 text-xs text-[#1E1F22]"
                />
              </div>

              <Input
                name="documentRemarks"
                label="Remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Gauge pressure log, teardown photo..."
              />
            </div>

            {uploadError && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {uploadError}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                isLoading={isUploading}
              >
                Upload to Document Vault
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <div className="rounded-lg border border-[#E5E2DA] bg-white px-4 py-3 text-xs text-[#5C5F66]">
          {order.status === 'RELEASED' || order.status === 'CLOSED' || order.status === 'CANCELLED'
            ? `Document uploads are locked while maintenance order status is ${order.status}.`
            : order.completedByUserId === user?.id && order.status === 'WORK_COMPLETED'
              ? 'Verification evidence must be uploaded by an independent verifier (not the user who completed the repair).'
              : 'Your active role does not permit uploading additional evidence categories at this lifecycle stage.'}
        </div>
      )}

      <Card
        title={`Attached Evidence (${order.documents.length})`}
        subtitle="Controlled private vault attachments verified via SHA-256 checksum on download"
      >
        {downloadError && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {downloadError}
          </div>
        )}

        {order.documents.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No maintenance documents have been uploaded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {order.documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#5C5F66]" />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#1E1F22]">
                        {doc.fileName}
                      </span>
                      <MaintenanceDocumentKindBadge kind={doc.documentKind} />
                    </div>
                    <p className="text-xs text-[#5C5F66]">
                      {formatFileSizeBytes(doc.fileSizeBytes)} • Uploaded{' '}
                      {formatMachineTimestamp(doc.uploadedAt)}
                      {doc.uploadedByUserId ? ` • Actor: ${doc.uploadedByUserId.slice(0, 8)}…` : ''}
                    </p>
                    {doc.remarks && (
                      <p className="text-xs text-[#1E1F22]">{doc.remarks}</p>
                    )}
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  isLoading={downloadingId === doc.documentId}
                  onClick={() => {
                    void handleDownload(doc.documentId, doc.fileName);
                  }}
                >
                  Download
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
