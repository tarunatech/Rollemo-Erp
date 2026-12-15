import { Download, Eye, FileText, Lock, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import {
  ALLOWED_SO_DOCUMENT_MIME_TYPES,
  SALES_ORDER_UPLOAD_DOCUMENT_KINDS,
  TERMINAL_SALES_ORDER_STATUSES,
} from '../schemas/salesOrder.schema';
import { salesOrdersService } from '../services/salesOrders.service';
import type {
  SalesOrderDetailRecord,
  SalesOrderDocumentRecord,
  UploadableSalesOrderDocumentKind,
} from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import {
  formatSalesOrderDocumentSize,
  formatSalesOrderLabel,
  formatSalesOrderTimestamp,
} from '../utils/salesOrderFormat';
import { SalesOrderDocumentKindBadge } from './SalesOrderBadges';

interface SalesOrderDocumentsSectionProps {
  detail: SalesOrderDetailRecord;
  canUploadDocuments: boolean;
  canDeleteDocuments: boolean;
  isUploading: boolean;
  isDeleting: boolean;
  onUploadDocument: (payload: {
    file: File;
    documentKind: UploadableSalesOrderDocumentKind;
    remarks?: string | null;
  }) => Promise<unknown>;
  onDeleteDocument: (documentId: string) => Promise<unknown>;
}

export function SalesOrderDocumentsSection({
  detail,
  canUploadDocuments,
  canDeleteDocuments,
  isUploading,
  isDeleting,
  onUploadDocument,
  onDeleteDocument,
}: SalesOrderDocumentsSectionProps) {
  const [selectedKind, setSelectedKind] =
    useState<UploadableSalesOrderDocumentKind>('CUSTOMER_PO');
  const [remarks, setRemarks] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  const isTerminal = TERMINAL_SALES_ORDER_STATUSES.has(detail.header.status);
  const allowUpload = canUploadDocuments && !isTerminal;

  const handleOpenPreview = async () => {
    setDocError(null);
    setPreviewing(true);
    try {
      const blob = await salesOrdersService.fetchPdfPreviewBlob(detail.header.id);
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
      const nextUrl = URL.createObjectURL(blob);
      setPreviewBlobUrl(nextUrl);
    } catch (err) {
      setDocError(getSafeSalesOrderErrorMessage(err, 'Failed to render sales order PDF preview.'));
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownloadPreviewFile = async () => {
    setDocError(null);
    setPreviewing(true);
    try {
      const safeNum = (detail.header.displayNumber || detail.header.salesOrderNumber).replaceAll(
        ' ',
        '_',
      );
      await salesOrdersService.downloadPdfPreview(detail.header.id, `${safeNum}_preview.pdf`);
    } catch (err) {
      setDocError(getSafeSalesOrderErrorMessage(err, 'Failed to download sales order PDF preview.'));
    } finally {
      setPreviewing(false);
    }
  };

  const handleUploadSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setDocError(null);
    if (!selectedFile) {
      setDocError('Select a Customer PO or commercial document file to upload.');
      return;
    }
    if (selectedFile.type && !ALLOWED_SO_DOCUMENT_MIME_TYPES.has(selectedFile.type)) {
      setDocError('Unsupported file format. Upload PDF, PNG, JPEG, XLSX, or DOCX files.');
      return;
    }

    try {
      await onUploadDocument({
        file: selectedFile,
        documentKind: selectedKind,
        remarks: remarks.trim() || null,
      });
      setSelectedFile(null);
      setRemarks('');
    } catch (err) {
      setDocError(getSafeSalesOrderErrorMessage(err, 'Failed to upload document.'));
    }
  };

  const handleDownloadDocument = async (doc: SalesOrderDocumentRecord) => {
    setDocError(null);
    setDownloadingId(doc.documentId);
    try {
      const fallback = `${detail.header.salesOrderNumber}_R${String(doc.revisionNumber).padStart(2, '0')}_${doc.documentKind}.pdf`;
      await salesOrdersService.downloadDocument(
        detail.header.id,
        doc.documentId,
        doc.fileName || fallback,
      );
    } catch (err) {
      setDocError(getSafeSalesOrderErrorMessage(err, 'Failed to download document.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteDocument = async (doc: SalesOrderDocumentRecord) => {
    setDocError(null);
    setDeletingDocId(doc.documentId);
    try {
      await onDeleteDocument(doc.documentId);
    } catch (err) {
      setDocError(getSafeSalesOrderErrorMessage(err, 'Failed to remove document.'));
    } finally {
      setDeletingDocId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card
        title={`Customer PO & Confirmation Documents (${detail.documents.length})`}
        subtitle="Official confirmation PDFs are generated and frozen upon confirmation/amendment approval. Customer PO PDF/scans can be attached before confirmation."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Eye className="h-3.5 w-3.5" />}
              isLoading={previewing}
              onClick={() => void handleOpenPreview()}
            >
              Preview Official PDF
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              isLoading={previewing}
              onClick={() => void handleDownloadPreviewFile()}
            >
              Download PDF Preview
            </Button>
          </div>
        }
      >
        {docError && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {docError}
          </div>
        )}

        {allowUpload && (
          <form
            onSubmit={(e) => void handleUploadSubmit(e)}
            className="mb-5 grid gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 md:grid-cols-4 md:items-end"
          >
            <Select
              label="Document Kind"
              value={selectedKind}
              onChange={(e) => setSelectedKind(e.target.value as UploadableSalesOrderDocumentKind)}
              options={SALES_ORDER_UPLOAD_DOCUMENT_KINDS.map((kind) => ({
                value: kind,
                label: formatSalesOrderLabel(kind),
              }))}
            />
            <div className="flex flex-col gap-1">
              <label
                htmlFor="so-doc-upload-input"
                className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
              >
                File (PDF, Image, XLSX, DOCX)
              </label>
              <input
                id="so-doc-upload-input"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="h-9 rounded-md border border-[#E5E2DA] bg-white px-2 py-1.5 text-xs text-[#1E1F22]"
              />
            </div>
            <Input
              label="Remarks"
              placeholder="e.g. Signed Customer PO"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              isLoading={isUploading}
            >
              Upload Document
            </Button>
          </form>
        )}

        {detail.documents.length === 0 ? (
          <EmptyState
            title="No sales order documents uploaded yet"
            description="Attach a Customer PO document prior to confirmation or generate a PDF preview above."
          />
        ) : (
          <div className="space-y-2.5">
            {detail.documents.map((doc) => {
              const canDeleteThisDoc =
                canDeleteDocuments &&
                !isTerminal &&
                !doc.isOfficialConfirmation &&
                doc.documentKind !== 'SO_CONFIRMATION_PDF';
              return (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E2DA] px-3 py-2.5 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <FileText className="mt-0.5 h-4 w-4 text-[#9A7400]" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#1E1F22]">
                          {doc.fileName || `${doc.documentKind}_R${doc.revisionNumber}.pdf`}
                        </span>
                        <SalesOrderDocumentKindBadge kind={doc.documentKind} />
                        <Badge tone="neutral">R{String(doc.revisionNumber).padStart(2, '0')}</Badge>
                        {doc.isOfficialConfirmation && (
                          <Badge tone="success">
                            <Lock className="h-3 w-3" /> Official Confirmation Copy
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 text-[#5C5F66]">
                        {formatSalesOrderDocumentSize(doc.fileSizeBytes)} •{' '}
                        {doc.mimeType || 'application/pdf'} • Uploaded{' '}
                        {formatSalesOrderTimestamp(doc.uploadedAt)}
                      </div>
                      {doc.remarks && (
                        <div className="mt-0.5 text-[#5C5F66]">Remarks: {doc.remarks}</div>
                      )}
                      {doc.sha256Checksum && (
                        <div className="mt-0.5 font-mono text-[11px] text-[#5C5F66]">
                          SHA-256: {doc.sha256Checksum}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      isLoading={downloadingId === doc.documentId}
                      onClick={() => void handleDownloadDocument(doc)}
                    >
                      Download
                    </Button>
                    {canDeleteThisDoc && (
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        isLoading={isDeleting && deletingDocId === doc.documentId}
                        onClick={() => void handleDeleteDocument(doc)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(previewBlobUrl)}
        onClose={() => {
          if (previewBlobUrl) {
            URL.revokeObjectURL(previewBlobUrl);
          }
          setPreviewBlobUrl(null);
        }}
        title={`Official Sales Order PDF Preview — ${detail.header.displayNumber}`}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
                setPreviewBlobUrl(null);
              }}
            >
              Close
            </Button>
            <Button
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleDownloadPreviewFile()}
            >
              Download PDF
            </Button>
          </>
        }
      >
        {previewBlobUrl && (
          <iframe
            title="Sales Order PDF Preview"
            src={previewBlobUrl}
            className="h-[65vh] w-full rounded border border-[#E5E2DA]"
          />
        )}
      </Modal>
    </div>
  );
}
