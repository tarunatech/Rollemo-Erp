import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Table, type TableColumn } from '@/components/ui';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useBomExplosion } from '../hooks/useBoms';
import { isPositiveDecimal } from '../schemas/bom.schema';
import type { BomConsolidatedItem } from '../types/bom.types';
import { BomMakeBuyBadge } from './BomStatusBadge';

interface BomExplosionViewProps {
  bomId: string;
  revisionId: string;
}

export function BomExplosionView({ bomId, revisionId }: BomExplosionViewProps) {
  const [qtyInput, setQtyInput] = useState('1.0000');
  const [appliedQty, setAppliedQty] = useState('1.0000');
  const [qtyError, setQtyError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useBomExplosion(
    bomId,
    revisionId,
    appliedQty,
    20,
  );

  const handleCalculate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = qtyInput.trim();
    if (!isPositiveDecimal(trimmed)) {
      setQtyError('Root quantity must be a positive decimal (up to 4 decimal places).');
      return;
    }
    setQtyError(null);
    setAppliedQty(trimmed);
  };

  const columns: TableColumn<BomConsolidatedItem>[] = [
    {
      key: 'component',
      header: 'Component',
      render: (item) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[#1E1F22]">
            {item.componentCode}
          </div>
          <div className="text-xs text-[#5C5F66]">{item.componentName}</div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (item) => (
        <Badge tone={item.componentType === 'PART' ? 'info' : 'neutral'}>
          {item.componentType === 'PART' ? (item.itemType ?? 'PART') : 'RAW MATERIAL'}
        </Badge>
      ),
    },
    {
      key: 'makeBuy',
      header: 'Sourcing',
      render: (item) => <BomMakeBuyBadge makeBuy={item.makeBuy} />,
    },
    {
      key: 'net',
      header: 'Net Qty',
      className: 'text-right',
      render: (item) => <span className="font-mono text-xs">{item.totalNetQuantity}</span>,
    },
    {
      key: 'scrap',
      header: 'Scrap Qty',
      className: 'text-right',
      render: (item) => <span className="font-mono text-xs">{item.totalScrapQuantity}</span>,
    },
    {
      key: 'gross',
      header: 'Gross Qty',
      className: 'text-right',
      render: (item) => (
        <span className="font-mono text-xs font-semibold text-[#004B57]">
          {item.totalGrossQuantity}
        </span>
      ),
    },
    {
      key: 'uom',
      header: 'UOM',
      render: (item) => <span className="font-mono text-xs">{item.uom}</span>,
    },
    {
      key: 'sources',
      header: 'Source BOM References',
      render: (item) => (
        <div className="flex flex-wrap gap-1.5">
          {item.sourceBomReferences.map((ref, idx) => (
            <Link
              key={`${ref.bomId}-${ref.revisionNumber}-${ref.lineNumber}-${idx}`}
              to={ROUTES.bomDetail(ref.bomId)}
              className="rounded border border-[#E5E2DA] bg-[#FAF9F5] px-1.5 py-0.5 font-mono text-[11px] text-[#004B57] hover:underline"
            >
              {ref.bomNumber} R{ref.revisionNumber} #{ref.lineNumber} (L{ref.level})
            </Link>
          ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={handleCalculate} className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Input
              label="Root Production Quantity"
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              error={qtyError ?? undefined}
            />
          </div>
          <Button type="submit" variant="primary" size="md">
            Explode Material Requirements
          </Button>
          {data && (
            <span className="ml-auto text-xs text-[#5C5F66]">
              Calculated by backend for root quantity{' '}
              <strong className="font-mono text-[#1E1F22]">{data.rootQuantity}</strong>
            </span>
          )}
        </form>
      </Card>

      {isLoading ? (
        <LoadingState label="Calculating consolidated material explosion..." />
      ) : isError ? (
        <ErrorState
          title="Unable to compute consolidated explosion"
          message={extractApiErrorMessage(error, 'Failed to compute BOM explosion.')}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : !data || data.consolidatedItems.length === 0 ? (
        <EmptyState
          title="No explosion requirements"
          description="Add component lines to this revision to compute consolidated requirements."
        />
      ) : (
        <div className="space-y-3">
          {data.warnings.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Explosion Warnings
              </div>
              <ul className="list-disc space-y-0.5 pl-5">
                {data.warnings.map((w, idx) => (
                  <li key={`${idx}-${w}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <Table
            columns={columns}
            data={data.consolidatedItems}
            rowKey={(item) => `${item.componentType}:${item.componentId}:${item.makeBuy}:${item.uom}`}
          />
        </div>
      )}
    </div>
  );
}
