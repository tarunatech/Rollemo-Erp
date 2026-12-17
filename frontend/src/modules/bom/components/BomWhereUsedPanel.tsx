import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Table, type TableColumn } from '@/components/ui';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useWhereUsedMaterialSize, useWhereUsedPart } from '../hooks/useBoms';
import type { WhereUsedEntry } from '../types/bom.types';
import {
  BomActiveBadge,
  BomMakeBuyBadge,
  BomRevisionStatusBadge,
} from './BomStatusBadge';

interface BomWhereUsedPanelProps {
  targetType: 'part' | 'size';
  targetId: string | undefined;
  includeHistorical: boolean;
}

export function BomWhereUsedPanel({
  targetType,
  targetId,
  includeHistorical,
}: BomWhereUsedPanelProps) {
  const partQuery = useWhereUsedPart(
    targetType === 'part' ? targetId : undefined,
    includeHistorical,
  );
  const sizeQuery = useWhereUsedMaterialSize(
    targetType === 'size' ? targetId : undefined,
    includeHistorical,
  );

  const activeQuery = targetType === 'part' ? partQuery : sizeQuery;

  const columns: TableColumn<WhereUsedEntry>[] = [
    {
      key: 'level',
      header: 'Depth',
      render: (row) => <Badge tone="neutral">L{row.level}</Badge>,
    },
    {
      key: 'bom',
      header: 'Parent BOM',
      render: (row) => (
        <div className="flex items-center gap-2">
          <Link
            to={ROUTES.bomDetail(row.bomId)}
            className="font-mono text-xs font-semibold text-[#004B57] hover:underline"
          >
            {row.bomNumber}
          </Link>
          <BomActiveBadge isActive={row.bomIsActive} />
        </div>
      ),
    },
    {
      key: 'parentPart',
      header: 'Parent Part',
      render: (row) => (
        <div>
          <div className="font-mono text-xs font-medium text-[#1E1F22]">
            {row.parentPart.partNumber}
          </div>
          <div className="text-xs text-[#5C5F66]">{row.parentPart.partDescription}</div>
        </div>
      ),
    },
    {
      key: 'revision',
      header: 'Revision',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs">Rev {row.revisionNumber}</span>
          <BomRevisionStatusBadge status={row.revisionStatus} />
        </div>
      ),
    },
    {
      key: 'line',
      header: 'Line / Qty',
      render: (row) => (
        <span className="font-mono text-xs">
          #{row.lineNumber} · {row.quantityPerParent} {row.uom} ({row.scrapPct}% scrap)
        </span>
      ),
    },
    {
      key: 'makeBuy',
      header: 'Sourcing',
      render: (row) => <BomMakeBuyBadge makeBuy={row.makeBuy} />,
    },
  ];

  if (!targetId) {
    return (
      <EmptyState
        title="Select an item to check where-used"
        description="Choose a Part or Raw Material Size above to trace all parent BOMs."
      />
    );
  }

  if (activeQuery.isLoading) {
    return <LoadingState label="Tracing parent BOM references..." />;
  }

  if (activeQuery.isError) {
    return (
      <ErrorState
        title="Failed to load where-used references"
        message={extractApiErrorMessage(activeQuery.error, 'Unable to query where-used.')}
        onRetry={() => {
          void activeQuery.refetch();
        }}
      />
    );
  }

  const rows = activeQuery.data ?? [];
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No parent BOM references found"
        description={
          includeHistorical
            ? 'This item is not referenced in any active, draft, or historical BOM revision.'
            : 'This item is not referenced in any currently ACTIVE BOM revision.'
        }
      />
    );
  }

  return (
    <Table
      columns={columns}
      data={rows}
      rowKey={(r) => `${r.bomId}-${r.revisionId}-${r.lineId}-${r.level}`}
    />
  );
}
