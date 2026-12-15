import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Modal } from '@/components/ui';
import { formatCustomerFileSize } from '@/modules/customers/utils/customerFormat';
import {
  useEnquiryDocumentMutations,
  useEnquiryDocumentsQuery,
} from '../hooks/useEnquiries';
import { enquiriesService } from '../services/enquiries.service';
import type { EnquiryDocumentRecord } from '../types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '../utils/enquiryApiError';
import { formatEnquiryTimestamp } from '../utils/enquiryFormat';

interface EnquiryDocumentsSectionProps {
  enquiryId: string;
  isTerminalStatus: boolean;
  canReadDocuments: boolean;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
}

export function EnquiryDocumentsSection({
  enquiryId,
  isTerminalStatus,
  canReadDocuments,
  canUploadDocuments,
  canDeleteDocuments,
}: EnquiryDocumentsSectionProps) {
  const [page, setPage] = useState(1);
  const [docToDelete, setDocToDelete] = useState<EnquiryDocumentRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data, isLoading, isError, error, refetch } = useEnquiryDocumentsQuery(enquiryId, {
    page,
    limit: 10,
    enabled: canReadDocuments,
  });
  const { uploadDocument, deleteDocument } = useEnquiryDocumentMutations(enquiryId);

  if (!canReadDocuments) {
    return (
      <Card title="Enquiry Attachments & Documents">
        <EmptyState
          title="Document access restricted"
          description="Both enquiries.records.read and documents.files.read permissions are required to view enquiry attachments."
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
      setActionError(getSafeEnquiryErrorMessage(err));
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDownload = async (doc: EnquiryDocumentRecord) => {
    setActionError(null);
    setDownloadingId(doc.id);
    try {
      await enquiriesService.downloadDocument(enquiryId, doc.id, doc.originalFilename);
    } catch (err) {
      setActionError(getSafeEnquiryErrorMessage(err));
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
      setActionError(getSafeEnquiryErrorMessage(err));
    }
  };

  const docs = data?.data ?? [];
  const meta = data?.meta;

  return (
    <Card
      title="Enquiry Attachments & Documents"
      subtitle="Customer inquiry letters, initial CAD/PDF sketches, and requirement packages"
      actions={
        canUploadDocuments && !isTerminalStatus ? (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Upload enquiry document"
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
              Upload Attachment
            </Button>
          </div>
        ) : undefined
      }
    >
      {isTerminalStatus && (
        <div className="mb-4 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          Uploads are disabled because this enquiry is in a closed/terminal status.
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
        <LoadingState label="Loading enquiry documents..." />
      ) : isError ? (
        <ErrorState
          message={getSafeEnquiryErrorMessage(error, 'Failed to load enquiry documents')}
          onRetry={() => void refetch()}
        />
      ) : docs.length === 0 ? (
        <EmptyState
          title="No enquiry documents attached"
          description="Upload inquiry specifications, part prints, or supporting PDFs."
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
                      {formatEnquiryTimestamp(doc.uploadedAt)}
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
        title="Remove Enquiry Attachment"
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
              Remove Attachment
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#1E1F22]">
          Remove <span className="font-semibold">{docToDelete?.originalFilename}</span> from this
          enquiry?
        </p>
      </Modal>
    </Card>
  );
}
