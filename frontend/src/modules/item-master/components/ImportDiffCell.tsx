import type { AnyPreviewItem } from '../types/itemMaster.types';

export interface ImportDiffCellProps {
  item: AnyPreviewItem;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  return String(value);
}

export function ImportDiffCell({ item }: ImportDiffCellProps) {
  const isChangedExisting =
    item.existingValues !== null &&
    item.changedFields.length > 0 &&
    (item.status === 'UPDATE_PENDING' ||
      item.status === 'UPDATE_APPROVED' ||
      item.status === 'KEEP_EXISTING');

  return (
    <div className="space-y-1.5 text-xs">
      {isChangedExisting && item.existingValues ? (
        <div className="space-y-1 rounded border border-[#E5E2DA] bg-[#F7F6F2]/70 p-2">
          <div className="font-semibold text-[#1E1F22]">
            Changed: {item.changedFields.join(', ')}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <div>
              <span className="font-semibold text-[#5C5F66]">Existing:</span>
              <ul className="mt-0.5 space-y-0.5">
                {item.changedFields.map((field) => (
                  <li key={`old-${field}`} className="font-mono text-[#5C5F66]">
                    {field}: {formatValue(item.existingValues?.[field])}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <span className="font-semibold text-[#004B57]">Incoming Excel:</span>
              <ul className="mt-0.5 space-y-0.5">
                {item.changedFields.map((field) => (
                  <li key={`new-${field}`} className="font-mono text-[#1E1F22]">
                    {field}: {formatValue(item.incomingValues[field])}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : (
        <div className="text-[#5C5F66]">
          {Object.entries(item.incomingValues)
            .slice(0, 4)
            .map(([k, v]) => `${k}: ${formatValue(v)}`)
            .join(' · ')}
        </div>
      )}

      {item.warnings.length > 0 && (
        <div className="text-amber-700">{item.warnings.join('; ')}</div>
      )}

      {item.errors.length > 0 && (
        <div className="font-medium text-red-700">{item.errors.join('; ')}</div>
      )}
    </div>
  );
}
