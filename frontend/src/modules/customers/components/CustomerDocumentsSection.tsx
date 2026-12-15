import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Modal } from '@/components/ui';
import {
  useCustomerDocumentMutations,
  useCustomerDocumentsQuery,
} from '../hooks/useCustomers';
import { customersService } from '../services/customers.service';
import type { CustomerDocumentRecord } from '../types/customers.types';
import { getSafeCustomerErrorMessage } from '../utils/customerApiError';
import { formatCustomerFileSize, formatCustomerTimestamp } from '../utils/customerFormat';

interface CustomerDocumentsSectionProps {
  customerId: string;
  canReadDocuments: boolean;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
}

export function CustomerDocumentsSection({
  customerId,
  canReadDocuments,
  canUploadDocuments,
  canDeleteDocuments,
}: CustomerDocumentsSectionProps) {
  const [page, setPage] = useState(1);
  const [docToDelete, setDocToDelete] = useState<CustomerDocumentRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data, isLoading, isError, error, refetch } = useCustomerDocumentsQuery(customerId, {
    page,
    limit: 10,
    enabled: canReadDocuments,
  });
  const { uploadDocument, deleteDocument } = useCustomerDocumentMutations(customerId);

  if (!canReadDocuments) {
    return (
      <Card title="Customer Documents">
        <EmptyState
          title="Document access restricted"
          description="Both crm.customers.read and documents.files.read permissions are required to view customer attachments."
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
      setActionError(getSafeCustomerErrorMessage(err));
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDownload = async (doc: CustomerDocumentRecord) => {
    setActionError(null);
    setDownloadingId(doc.id);
    try {
      await customersService.downloadDocument(customerId, doc.id, doc.originalFilename);
    } catch (err) {
      setActionError(getSafeCustomerErrorMessage(err));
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
      setActionError(getSafeCustomerErrorMessage(err));
    }
  };

  const docs = data?.data ?? [];
  const meta = data?.meta;

  return (
    <Card
      title="Customer Documents"
      subtitle="Commercial compliance certificates, NDAs, and customer registration files"
      actions={
        canUploadDocuments && (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Upload customer document"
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
        )
      }
    >
      {actionError && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Loading customer documents..." />
      ) : isError ? (
        <ErrorState
          message={getSafeCustomerErrorMessage(error, 'Failed to load customer documents')}
          onRetry={() => void refetch()}
        />
      ) : docs.length === 0 ? (
        <EmptyState
          title="No documents uploaded"
          description="Upload NDAs, tax certificates, or vendor-registration packets linked to this customer."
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
                      {formatCustomerTimestamp(doc.uploadedAt)}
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
        title="Remove Customer Document"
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
          customer record?
        </p>
      </Modal>
    </Card>
  );
}
