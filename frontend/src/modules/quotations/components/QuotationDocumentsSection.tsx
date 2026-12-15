import { useState } from 'react';
import { Download, Eye, FilePlus2, FileText } from 'lucide-react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import type { QuotationDetailRecord, QuotationDocumentRecord } from '../types/quotations.types';
import { quotationsService } from '../services/quotations.service';
import { formatDocumentSize, formatQuotationLabel, formatQuotationTimestamp } from '../utils/quotationFormat';
import { getSafeQuotationErrorMessage } from '../utils/quotationApiError';

interface QuotationDocumentsSectionProps {
  detail: QuotationDetailRecord;
  canGenerateAnnexure: boolean;
  isGeneratingAnnexure: boolean;
  onGenerateAnnexure: () => Promise<void>;
}

export function QuotationDocumentsSection({
  detail,
  canGenerateAnnexure,
  isGeneratingAnnexure,
  onGenerateAnnexure,
}: QuotationDocumentsSectionProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  const handlePreview = async () => {
    setDocError(null);
    setPreviewing(true);
    try {
      const safeNum = (detail.header.displayNumber || detail.header.quotationNumber).replaceAll(
        ' ',
        '_',
      );
      await quotationsService.previewPdf(detail.header.id, `${safeNum}_preview.pdf`);
    } catch (err) {
      setDocError(getSafeQuotationErrorMessage(err, 'Failed to download quotation PDF preview.'));
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownload = async (doc: QuotationDocumentRecord) => {
    setDocError(null);
    setDownloadingId(doc.documentId);
    try {
      const fallback = `${detail.header.quotationNumber}_R${String(doc.revisionNumber).padStart(2, '0')}_${doc.documentKind}.pdf`;
      await quotationsService.downloadDocument(
        detail.header.id,
        doc.documentId,
        doc.fileName || fallback,
      );
    } catch (err) {
      setDocError(getSafeQuotationErrorMessage(err, 'Failed to download stored document.'));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <Card
      title={`Quotation PDFs & Commercial Annexures (${detail.documents.length})`}
      subtitle="Official issued quotation PDFs are frozen on issuance. Previews reflect the current server state without sending customer email."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            isLoading={previewing}
            onClick={() => void handlePreview()}
          >
            Preview PDF
          </Button>
          {canGenerateAnnexure && (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
              isLoading={isGeneratingAnnexure}
              onClick={() => void onGenerateAnnexure()}
            >
              Generate Annexure
            </Button>
          )}
        </div>
      }
    >
      {docError && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {docError}
        </div>
      )}

      {detail.documents.length === 0 ? (
        <EmptyState
          title="No persisted quotation documents yet"
          description="Use Preview PDF to inspect the draft PDF layout. Issuing an approved quotation stores the official frozen PDF copy automatically."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2">Document</th>
                <th className="px-3 py-2">Kind</th>
                <th className="px-3 py-2">Copy Status</th>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2">SHA-256</th>
                <th className="px-3 py-2">Generated</th>
                <th className="px-3 py-2 text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {detail.documents.map((doc) => (
                <tr key={doc.id}>
                  <td className="px-3 py-2 text-xs font-medium text-[#1E1F22]">
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-[#5C5F66]" />
                      {doc.fileName ?? `${doc.documentKind} (R${doc.revisionNumber})`}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-[#5C5F66]">
                    {formatQuotationLabel(doc.documentKind)}
                  </td>
                  <td className="px-3 py-2">
                    {doc.isOfficialIssuedCopy ? (
                      <Badge tone="success">Official Issued Copy</Badge>
                    ) : (
                      <Badge tone="neutral">Supporting Document</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-[#5C5F66]">
                    {formatDocumentSize(doc.fileSizeBytes)}
                  </td>
                  <td
                    className="px-3 py-2 font-mono text-xs text-[#5C5F66]"
                    title={doc.sha256Checksum ?? undefined}
                  >
                    {doc.sha256Checksum ? `${doc.sha256Checksum.slice(0, 12)}…` : '—'}
                  </td>
                  <td className="px-3 py-2 text-xs text-[#5C5F66]">
                    {formatQuotationTimestamp(doc.generatedAt)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      isLoading={downloadingId === doc.documentId}
                      onClick={() => void handleDownload(doc)}
                    >
                      Download
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
