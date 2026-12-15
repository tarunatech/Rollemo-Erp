import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Modal } from '@/components/ui';
import { formatCustomerFileSize } from '@/modules/customers/utils/customerFormat';
import { useRfqDocumentMutations, useRfqDocumentsQuery } from '../hooks/useRfqs';
import { isEditableRfqStatus } from '../schemas/rfq.schema';
import { rfqsService } from '../services/rfqs.service';
import type { RfqDocumentRecord, RfqStatus } from '../types/rfqs.types';
import { getSafeRfqErrorMessage } from '../utils/rfqApiError';
import { formatRfqTimestamp } from '../utils/rfqFormat';

interface RfqDocumentsSectionProps {
  rfqId: string;
  rfqStatus: RfqStatus;
  canReadDocuments: boolean;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
}

export function RfqDocumentsSection({
  rfqId,
  rfqStatus,
  canReadDocuments,
  canUploadDocuments,
  canDeleteDocuments,
}: RfqDocumentsSectionProps) {
  const [page, setPage] = useState(1);
  const [docToDelete, setDocToDelete] = useState<RfqDocumentRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const uploadsAllowed = isEditableRfqStatus(rfqStatus);

  const { data, isLoading, isError, error, refetch } = useRfqDocumentsQuery(rfqId, {
    page,
    limit: 10,
    enabled: canReadDocuments,
  });
  const { uploadDocument, deleteDocument } = useRfqDocumentMutations(rfqId);

  if (!canReadDocuments) {
    return (
      <Card title="RFQ Documents & Attachments">
        <EmptyState
          title="Document access restricted"
          description="Both rfqs.records.read and documents.files.read permissions are required to view RFQ documents."
        />
      </Card>
    );
  }

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setActionError(null);
    try {
      await uploadDocument.mutateAsync(file);
    } catch (err) {
      setActionError(getSafeRfqErrorMessage(err));
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDownload = async (doc: RfqDocumentRecord) => {
    setActionError(null);
    setDownloadingId(doc.id);
    try {
      await rfqsService.downloadDocument(rfqId, doc.id, doc.originalFilename);
    } catch (err) {
      setActionError(getSafeRfqErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!docToDelete) return;
    setActionError(null);
    try {
      await deleteDocument.mutateAsync(docToDelete.id);
      setDocToDelete(null);
    } catch (err) {
      setActionError(getSafeRfqErrorMessage(err));
    }
  };

  const docs = data?.data ?? [];
  const meta = data?.meta;

  return (
    <Card
      title="RFQ Documents & Commercial Packages"
      subtitle="Customer RFQ specifications, BOM sheets, NDA packets, and commercial attachments"
      actions={
        canUploadDocuments && uploadsAllowed ? (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Upload RFQ document"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
            <Button
              variant="primary"
              size="sm"
              isLoading={uploadDocument.isPending}
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Document
            </Button>
          </div>
        ) : undefined
      }
    >
      {!uploadsAllowed && (
        <div className="mb-4 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          Ordinary RFQ document uploads are locked in status{' '}
          <span className="font-semibold text-[#1E1F22]">{rfqStatus}</span>.
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Loading RFQ documents..." />
      ) : isError ? (
        <ErrorState
          message={getSafeRfqErrorMessage(error, 'Failed to load RFQ documents')}
          onRetry={() => void refetch()}
        />
      ) : docs.length === 0 ? (
        <EmptyState
          title="No RFQ documents uploaded"
          description="Attach customer RFQ letters, part schedules, or commercial terms documents."
        />
      ) : (
        <div className="space-y-3">
          <div className="divide-y divide-[#E5E2DA] rounded-md border border-[#E5E2DA]">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#5C5F66]" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[#1E1F22]">{doc.originalFilename}</p>
                    <p className="text-xs text-[#5C5F66]">
                      {doc.mimeType} • {formatCustomerFileSize(doc.fileSizeBytes)} • Uploaded{' '}
                      {formatRfqTimestamp(doc.uploadedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    isLoading={downloadingId === doc.id}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownload(doc)}
                  >
                    Download
                  </Button>
                  {canDeleteDocuments && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setDocToDelete(doc)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C5F66]">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} files)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(docToDelete)}
        onClose={() => setDocToDelete(null)}
        title="Remove RFQ Document"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDocToDelete(null)}
              disabled={deleteDocument.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              isLoading={deleteDocument.isPending}
              onClick={() => void handleConfirmDelete()}
            >
              Remove Document
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#1E1F22]">
          Remove <span className="font-semibold">{docToDelete?.originalFilename}</span> from this
          RFQ record?
        </p>
      </Modal>
    </Card>
  );
}
