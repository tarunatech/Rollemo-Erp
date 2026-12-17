import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useBomTree } from '../hooks/useBoms';
import { isPositiveDecimal } from '../schemas/bom.schema';
import type { BomTreeNode } from '../types/bom.types';
import { BomMakeBuyBadge } from './BomStatusBadge';

interface BomTreeViewProps {
  bomId: string;
  revisionId: string;
}

function collectExpandableIds(nodes: readonly BomTreeNode[], acc: Set<string>) {
  for (const n of nodes) {
    if (n.children.length > 0) {
      acc.add(`${n.level}:${n.lineId}`);
      collectExpandableIds(n.children, acc);
    }
  }
}

export function BomTreeView({ bomId, revisionId }: BomTreeViewProps) {
  const [qtyInput, setQtyInput] = useState('1.0000');
  const [appliedQty, setAppliedQty] = useState('1.0000');
  const [qtyError, setQtyError] = useState<string | null>(null);
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(new Set());

  const { data, isLoading, isError, error, refetch } = useBomTree(
    bomId,
    revisionId,
    appliedQty,
    20,
  );

  const handleApplyQty = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = qtyInput.trim();
    if (!isPositiveDecimal(trimmed)) {
      setQtyError('Root quantity must be a positive decimal (up to 4 decimal places).');
      return;
    }
    setQtyError(null);
    setAppliedQty(trimmed);
  };

  const toggleNode = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => {
    setCollapsedKeys(new Set());
  };

  const collapseAll = () => {
    if (!data?.nodes) return;
    const all = new Set<string>();
    collectExpandableIds(data.nodes, all);
    setCollapsedKeys(all);
  };

  const renderNode = (node: BomTreeNode) => {
    const key = `${node.level}:${node.lineId}`;
    const hasChildren = node.children.length > 0;
    const isExpanded = !collapsedKeys.has(key);

    return (
      <div key={key} className="border-b border-[#E5E2DA] last:border-b-0">
        <div
          className="flex flex-wrap items-center justify-between gap-3 py-2.5 pr-3 text-sm hover:bg-[#FAF9F5]"
          style={{ paddingLeft: `${Math.max(12, (node.level - 1) * 24 + 12)}px` }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleNode(key)}
                aria-label={isExpanded ? 'Collapse branch' : 'Expand branch'}
                className="rounded p-0.5 text-[#5C5F66] hover:bg-[#E5E2DA]/60"
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <span className="inline-block w-5" />
            )}

            <Badge tone="neutral">L{node.level}</Badge>
            <span className="font-mono text-xs text-[#5C5F66]">#{node.lineNumber}</span>
            <span className="font-mono font-semibold text-[#1E1F22]">
              {node.componentCode}
            </span>
            <span className="truncate text-[#5C5F66]">{node.componentName}</span>

            <Badge tone={node.componentType === 'PART' ? 'info' : 'neutral'}>
              {node.componentType === 'PART' ? (node.itemType ?? 'PART') : 'RAW MATERIAL'}
            </Badge>
            <BomMakeBuyBadge makeBuy={node.makeBuy} />

            {node.childBomId && node.childBomNumber && (
              <Link
                to={ROUTES.bomDetail(node.childBomId)}
                className="text-xs font-medium text-[#004B57] hover:underline"
              >
                {node.childBomNumber} (Rev {node.childRevisionNumber})
              </Link>
            )}

            {node.missingActiveBom && (
              <Badge tone="warning">No Active Child BOM</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-[#1E1F22]">
            <span>Qty/Parent: {node.quantityPerParent}</span>
            <span>Scrap: {node.scrapPct}%</span>
            <span>Net: {node.netQuantity}</span>
            <span className="font-semibold text-[#004B57]">
              Gross: {node.grossQuantity} {node.uom}
            </span>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div>{node.children.map((child) => renderNode(child))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <form
          onSubmit={handleApplyQty}
          className="flex flex-wrap items-end justify-between gap-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <Input
                label="Root Quantity"
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                error={qtyError ?? undefined}
              />
            </div>
            <Button type="submit" variant="primary" size="md">
              Recalculate Tree
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={expandAll}>
              Expand All
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={collapseAll}>
              Collapse All
            </Button>
          </div>
        </form>
      </Card>

      {isLoading ? (
        <LoadingState label="Building multi-level BOM tree..." />
      ) : isError ? (
        <ErrorState
          title="Unable to build BOM tree"
          message={extractApiErrorMessage(error, 'Failed to load BOM tree.')}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : !data || data.nodes.length === 0 ? (
        <EmptyState
          title="No component lines in this revision"
          description="Add component lines to this DRAFT revision to view the multi-level BOM tree."
        />
      ) : (
        <div className="space-y-3">
          {data.warnings.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                BOM Tree Warnings
              </div>
              <ul className="list-disc space-y-0.5 pl-5">
                {data.warnings.map((w, idx) => (
                  <li key={`${idx}-${w}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <Card className="overflow-hidden p-0">
            {data.nodes.map((node) => renderNode(node))}
          </Card>
        </div>
      )}
    </div>
  );
}
