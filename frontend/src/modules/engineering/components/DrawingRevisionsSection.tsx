import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Link2, Lock, Upload, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import type { RfqStatus } from '@/modules/rfqs/types/rfqs.types';
import {
  useDrawingRevisionMutations,
  useRfqItemDocumentsQuery,
} from '../hooks/useEngineering';
import {
  DRAWING_TYPES,
  drawingRevisionMetadataSchema,
  type DrawingRevisionMetadataValues,
} from '../schemas/engineering.schema';
import { engineeringService } from '../services/engineering.service';
import type { DrawingRevisionRecord } from '../types/engineering.types';
import { getSafeEngineeringErrorMessage } from '../utils/engineeringApiError';
import {
  formatDrawingFileSize,
  formatEngineeringLabel,
  formatEngineeringTimestamp,
} from '../utils/engineeringFormat';
import { DrawingRevisionStatusBadge } from './EngineeringBadges';

const LOCKED_RFQ_FOR_REVISIONS = new Set<RfqStatus>(['QUOTED', 'CLOSED', 'CANCELLED']);

interface DrawingRevisionsSectionProps {
  rfqItemId: string;
  rfqId: string;
  rfqStatus: RfqStatus;
  revisions: DrawingRevisionRecord[];
  canUpdateDfm: boolean;
  canReadDocs: boolean;
  canUploadDocs: boolean;
}

function UploadRevisionModal({
  open,
  rfqItemId,
  mode,
  canReadDocs,
  isPending,
  serverError,
  onClose,
  onUploadFile,
  onRegisterExisting,
}: {
  open: boolean;
  rfqItemId: string;
  mode: 'upload' | 'register';
  canReadDocs: boolean;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onUploadFile: (file: File, meta: DrawingRevisionMetadataValues) => Promise<void>;
  onRegisterExisting: (documentId: string, meta: DrawingRevisionMetadataValues) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const { data: itemDocsPage, isLoading: docsLoading } = useRfqItemDocumentsQuery(
    rfqItemId,
    open && mode === 'register' && canReadDocs,
  );

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DrawingRevisionMetadataValues>({
    resolver: zodResolver(drawingRevisionMetadataSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      seriesKey: 'PRIMARY',
      drawingType: 'PART_2D_PDF',
      revisionCode: 'Rev A',
      changeSummary: '',
      isCustomerSupplied: true,
    },
  });

  const activeItemDocs = (itemDocsPage?.data ?? []).filter((doc) => doc.isActive);

  const onSubmit = async (values: DrawingRevisionMetadataValues) => {
    setLocalError(null);
    if (mode === 'upload') {
      if (!selectedFile) {
        setLocalError('Select a drawing or CAD specification file to upload.');
        return;
      }
      await onUploadFile(selectedFile, values);
      return;
    }

    if (!selectedDocId.trim()) {
      setLocalError('Select an existing RFQ item document or provide a valid Document UUID.');
      return;
    }
    await onRegisterExisting(selectedDocId.trim(), values);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === 'upload'
          ? 'Upload Controlled Drawing Revision'
          : 'Register Existing Document as Drawing Revision'
      }
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
        {(localError || serverError) && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {localError || serverError}
          </div>
        )}

        {mode === 'upload' ? (
          <div>
            <label
              htmlFor="drawing-file-upload"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Drawing / Technical File *
            </label>
            <input
              ref={fileInputRef}
              id="drawing-file-upload"
              type="file"
              onChange={(e) => {
                setLocalError(null);
                setSelectedFile(e.target.files?.[0] ?? null);
              }}
              className="block w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22]"
            />
            {selectedFile && (
              <p className="mt-1 text-xs text-[#5C5F66]">
                Selected: <span className="font-mono">{selectedFile.name}</span> (
                {formatDrawingFileSize(selectedFile.size)})
              </p>
            )}
          </div>
        ) : (
          <div>
            {activeItemDocs.length > 0 ? (
              <Select
                label="Existing RFQ Item Document *"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                options={[
                  { value: '', label: docsLoading ? 'Loading item documents...' : 'Select attached document...' },
                  ...activeItemDocs.map((doc) => ({
                    value: doc.id,
                    label: `${doc.originalFilename} (${formatDrawingFileSize(doc.fileSizeBytes)})`,
                  })),
                ]}
              />
            ) : (
              <Input
                label="Attached Document UUID *"
                placeholder="UUID of document attached to this RFQ item"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                hint={
                  docsLoading
                    ? 'Checking RFQ item attachments...'
                    : 'No uploaded RFQ-item documents found yet. You can upload directly or paste a linked document UUID.'
                }
              />
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Series Key *"
            placeholder="e.g. PRIMARY, TOOLING, 3D_MODEL"
            error={errors.seriesKey?.message}
            {...register('seriesKey')}
          />
          <Select
            label="Drawing Type *"
            error={errors.drawingType?.message}
            options={DRAWING_TYPES.map((type) => ({
              value: type,
              label: formatEngineeringLabel(type),
            }))}
            {...register('drawingType')}
          />
          <Input
            label="Revision Code *"
            placeholder="e.g. Rev A, R01"
            error={errors.revisionCode?.message}
            {...register('revisionCode')}
          />
          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                {...register('isCustomerSupplied')}
              />
              Customer-supplied drawing
            </label>
          </div>
        </div>

        <div>
          <label
            htmlFor="drawing-change-summary"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Change Summary
          </label>
          <textarea
            id="drawing-change-summary"
            rows={3}
            placeholder="Describe dimension changes, tolerance updates, or initial release details..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
            {...register('changeSummary')}
          />
          {errors.changeSummary?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.changeSummary.message}</p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            {mode === 'upload' ? 'Upload Revision' : 'Register Revision'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidRevisionModal({
  revision,
  isPending,
  serverError,
  onClose,
  onConfirm,
}: {
  revision: DrawingRevisionRecord;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleConfirm = async () => {
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setLocalError('Provide a reason (at least 3 characters) before voiding this revision.');
      return;
    }
    setLocalError(null);
    await onConfirm(trimmed);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Void Revision ${revision.seriesKey} ${revision.revisionCode} (#${revision.revisionNumber})`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            isLoading={isPending}
            onClick={() => void handleConfirm()}
          >
            Void Revision
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(localError || serverError) && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {localError || serverError}
          </div>
        )}
        <p className="text-xs text-[#5C5F66]">
          Voiding removes this active drawing revision from active selection while preserving history.
          Revisions already referenced by any DFM review or observation cannot be voided.
        </p>
        <div>
          <label
            htmlFor="void-revision-reason"
            className="mb-1 block text-xs font-semibold uppercase text-[#5C5F66]"
          >
            Void Reason *
          </label>
          <textarea
            id="void-revision-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong drawing uploaded against wrong series key"
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          />
        </div>
      </div>
    </Modal>
  );
}

export function DrawingRevisionsSection({
  rfqItemId,
  rfqId,
  rfqStatus,
  revisions,
  canUpdateDfm,
  canReadDocs,
  canUploadDocs,
}: DrawingRevisionsSectionProps) {
  const [modalMode, setModalMode] = useState<'upload' | 'register' | null>(null);
  const [voidingRevision, setVoidingRevision] = useState<DrawingRevisionRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { uploadRevision, registerExistingDoc, voidRevision } = useDrawingRevisionMutations(
    rfqItemId,
    rfqId,
  );

  const isLockedByRfq = LOCKED_RFQ_FOR_REVISIONS.has(rfqStatus);
  const canMutateRevisions = canUpdateDfm && !isLockedByRfq;

  const handleUploadFile = async (file: File, meta: DrawingRevisionMetadataValues) => {
    setActionError(null);
    try {
      await uploadRevision.mutateAsync({
        file,
        seriesKey: meta.seriesKey,
        drawingType: meta.drawingType,
        revisionCode: meta.revisionCode,
        changeSummary: meta.changeSummary,
        isCustomerSupplied: meta.isCustomerSupplied,
      });
      setModalMode(null);
    } catch (err) {
      setActionError(getSafeEngineeringErrorMessage(err));
    }
  };

  const handleRegisterExisting = async (
    documentId: string,
    meta: DrawingRevisionMetadataValues,
  ) => {
    setActionError(null);
    try {
      await registerExistingDoc.mutateAsync({
        documentId,
        seriesKey: meta.seriesKey,
        drawingType: meta.drawingType,
        revisionCode: meta.revisionCode,
        changeSummary: meta.changeSummary,
        isCustomerSupplied: meta.isCustomerSupplied,
      });
      setModalMode(null);
    } catch (err) {
      setActionError(getSafeEngineeringErrorMessage(err));
    }
  };

  const handleDownload = async (rev: DrawingRevisionRecord) => {
    setActionError(null);
    setDownloadingId(rev.id);
    try {
      await engineeringService.downloadDrawingRevision(
        rfqItemId,
        rev.id,
        rev.document.originalFilename,
      );
    } catch (err) {
      setActionError(getSafeEngineeringErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmVoid = async (reason: string) => {
    if (!voidingRevision) return;
    setActionError(null);
    try {
      await voidRevision.mutateAsync({ revisionId: voidingRevision.id, reason });
      setVoidingRevision(null);
    } catch (err) {
      setActionError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Controlled Drawing Revisions (${revisions.length})`}
      subtitle="Immutable revision history per series key. Uploading or registering a new revision in a series automatically supersedes the prior active revision."
      actions={
        canMutateRevisions ? (
          <div className="flex flex-wrap gap-2">
            {canUploadDocs && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => {
                  setActionError(null);
                  setModalMode('upload');
                }}
              >
                Upload Drawing Revision
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Link2 className="h-3.5 w-3.5" />}
              onClick={() => {
                setActionError(null);
                setModalMode('register');
              }}
            >
              Register Existing Document
            </Button>
          </div>
        ) : undefined
      }
    >
      {isLockedByRfq && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#5C5F66]" />
          Drawing revisions are locked because parent RFQ is in status{' '}
          <span className="font-semibold text-[#1E1F22]">{formatEngineeringLabel(rfqStatus)}</span>.
        </div>
      )}

      {actionError && !modalMode && !voidingRevision && (
        <div
          role="alert"
          className="mb-4 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {actionError}
        </div>
      )}

      {revisions.length === 0 ? (
        <EmptyState
          title="No controlled drawing revisions registered"
          description={
            canMutateRevisions
              ? 'Upload a part drawing / CAD file or register an existing RFQ item attachment to establish a baseline revision before DFM submission.'
              : 'No engineering drawing revisions have been linked to this RFQ line item yet.'
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">Series & Revision</th>
                <th className="px-3 py-2.5">Drawing Type</th>
                <th className="px-3 py-2.5">File & Source</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Uploaded</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {revisions.map((rev) => (
                <tr key={rev.id} className="hover:bg-[#FAF9F5]">
                  <td className="px-3 py-2.5">
                    <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                      {rev.seriesKey} — {rev.revisionCode} (#{rev.revisionNumber})
                    </div>
                    {rev.changeSummary && (
                      <div className="mt-0.5 text-xs text-[#5C5F66]">{rev.changeSummary}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[#1E1F22]">
                    {formatEngineeringLabel(rev.drawingType)}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono text-xs text-[#1E1F22]">
                      {rev.document.originalFilename}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#5C5F66]">
                      <span>{formatDrawingFileSize(rev.document.fileSizeBytes)}</span>
                      <Badge tone={rev.isCustomerSupplied ? 'info' : 'neutral'}>
                        {rev.isCustomerSupplied ? 'Customer Supplied' : 'Internal'}
                      </Badge>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <DrawingRevisionStatusBadge status={rev.status} />
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                    {formatEngineeringTimestamp(rev.createdAt)}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <div className="flex justify-end gap-1.5">
                      {canReadDocs && rev.document.isActive && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={downloadingId === rev.id}
                          leftIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => void handleDownload(rev)}
                        >
                          Download
                        </Button>
                      )}
                      {canMutateRevisions && rev.status === 'ACTIVE' && (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<XCircle className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setActionError(null);
                            setVoidingRevision(rev);
                          }}
                        >
                          Void
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalMode && (
        <UploadRevisionModal
          key={`${rfqItemId}:${modalMode}:${revisions.length}`}
          open
          rfqItemId={rfqItemId}
          mode={modalMode}
          canReadDocs={canReadDocs}
          isPending={uploadRevision.isPending || registerExistingDoc.isPending}
          serverError={actionError}
          onClose={() => setModalMode(null)}
          onUploadFile={handleUploadFile}
          onRegisterExisting={handleRegisterExisting}
        />
      )}

      {voidingRevision && (
        <VoidRevisionModal
          revision={voidingRevision}
          isPending={voidRevision.isPending}
          serverError={actionError}
          onClose={() => setVoidingRevision(null)}
          onConfirm={handleConfirmVoid}
        />
      )}
    </Card>
  );
}
