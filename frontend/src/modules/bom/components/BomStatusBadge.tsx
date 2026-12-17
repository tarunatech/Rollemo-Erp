import { Badge } from '@/components/ui';
import type { BomMakeBuy, BomRevisionStatus, PartItemType } from '../types/bom.types';

export function BomActiveBadge({ isActive }: { isActive: boolean }) {
  return (
    <Badge tone={isActive ? 'success' : 'neutral'}>
      {isActive ? 'Active' : 'Inactive'}
    </Badge>
  );
}

export function BomRevisionStatusBadge({ status }: { status: BomRevisionStatus }) {
  const tone =
    status === 'ACTIVE'
      ? 'success'
      : status === 'DRAFT'
        ? 'warning'
        : 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

export function BomMakeBuyBadge({ makeBuy }: { makeBuy: BomMakeBuy }) {
  return (
    <Badge tone={makeBuy === 'MAKE' ? 'info' : 'gold'}>
      {makeBuy}
    </Badge>
  );
}

export function PartItemTypeBadge({ itemType }: { itemType: PartItemType }) {
  return <Badge tone="neutral">{itemType.replace('_', ' ')}</Badge>;
}
