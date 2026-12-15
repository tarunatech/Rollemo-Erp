import { FileSpreadsheet, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Card } from '@/components/ui';

const MAX_XLSX_SIZE_BYTES = 10 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface ImportUploadSectionProps {
  onUpload: (file: File) => void;
  isUploading: boolean;
  uploadProgress: number;
  errorMessage?: string | null;
}

export function ImportUploadSection({
  onUpload,
  isUploading,
  uploadProgress,
  errorMessage,
}: ImportUploadSectionProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleFileChange = (file: File | undefined) => {
    setValidationError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setSelectedFile(null);
      setValidationError('Only .xlsx Excel workbooks are supported.');
      return;
    }

    if (file.size === 0) {
      setSelectedFile(null);
      setValidationError('The selected Excel file is empty.');
      return;
    }

    if (file.size > MAX_XLSX_SIZE_BYTES) {
      setSelectedFile(null);
      setValidationError('File size exceeds the 10 MB upload limit.');
      return;
    }

    setSelectedFile(file);
  };

  const handleUploadClick = () => {
    if (!selectedFile || isUploading) {
      return;
    }
    onUpload(selectedFile);
  };

  const displayError = validationError ?? errorMessage ?? null;

  return (
    <Card>
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#1E1F22]">Upload Excel Workbook</h2>
          <p className="text-sm text-[#5C5F66]">
            Select a client `.xlsx` workbook containing <code>RAW MATERIAL DATA</code> and{' '}
            <code>LIST OF PARTS</code> worksheets to generate an import preview.
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-dashed border-[#E5E2DA] bg-[#F7F6F2]/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="h-8 w-8 shrink-0 text-[#004B57]" />
            <div className="space-y-0.5">
              {selectedFile ? (
                <>
                  <p className="text-sm font-medium text-[#1E1F22]">{selectedFile.name}</p>
                  <p className="text-xs text-[#5C5F66]">{formatFileSize(selectedFile.size)}</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-[#1E1F22]">No workbook selected</p>
                  <p className="text-xs text-[#5C5F66]">Accepted format: .xlsx (max 10 MB)</p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              aria-label="Select Excel workbook"
              className="sr-only"
              disabled={isUploading}
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={isUploading}
              onClick={() => inputRef.current?.click()}
            >
              Choose File
            </Button>
            <Button
              type="button"
              disabled={!selectedFile || isUploading}
              isLoading={isUploading}
              onClick={handleUploadClick}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              {isUploading ? 'Uploading & Parsing...' : 'Preview Import'}
            </Button>
          </div>
        </div>

        {isUploading && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-[#5C5F66]">
              <span>Uploading workbook...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5E2DA]">
              <div
                className="h-full bg-[#004B57] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {displayError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {displayError}
          </div>
        )}
      </div>
    </Card>
  );
}
