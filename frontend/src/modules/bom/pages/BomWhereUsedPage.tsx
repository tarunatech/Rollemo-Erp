import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { Button, Card, Input, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useParts } from '@/modules/item-master/hooks/useParts';
import { useRawMaterials } from '@/modules/item-master/hooks/useRawMaterials';
import { useRawMaterialSizes } from '@/modules/item-master/hooks/useRawMaterialSizes';
import { BomWhereUsedPanel } from '../components/BomWhereUsedPanel';

export function BomWhereUsedPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialType = searchParams.get('type') === 'size' ? 'size' : 'part';
  const initialId = searchParams.get('id') ?? '';

  const [targetType, setTargetType] = useState<'part' | 'size'>(initialType);
  const [partId, setPartId] = useState(initialType === 'part' ? initialId : '');
  const [rmId, setRmId] = useState('');
  const [sizeId, setSizeId] = useState(initialType === 'size' ? initialId : '');
  const [includeHistorical, setIncludeHistorical] = useState(false);

  const [partSearch, setPartSearch] = useState('');
  const [rmSearch, setRmSearch] = useState('');
  const debouncedPartSearch = useDebounce(partSearch, 300);
  const debouncedRmSearch = useDebounce(rmSearch, 300);

  const { data: partsData } = useParts({
    page: 1,
    limit: 50,
    search: debouncedPartSearch.trim() || undefined,
    isActive: 'all',
    sortBy: 'partNumber',
    sortOrder: 'asc',
  });

  const { data: materialsData } = useRawMaterials({
    page: 1,
    limit: 50,
    search: debouncedRmSearch.trim() || undefined,
    sortBy: 'materialGrade',
    sortOrder: 'asc',
  });

  const { data: sizesData } = useRawMaterialSizes(
    rmId || undefined,
    {
      page: 1,
      limit: 100,
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    },
    Boolean(rmId && targetType === 'size'),
  );

  const partOptions = useMemo(
    () => [
      { value: '', label: 'Choose a part' },
      ...(partsData?.data ?? []).map((p) => ({
        value: p.id,
        label: `${p.partNumber} — ${p.partDescription}`,
      })),
    ],
    [partsData],
  );

  const materialOptions = useMemo(
    () => [
      { value: '', label: 'Choose material grade' },
      ...(materialsData?.data ?? []).map((m) => ({
        value: m.id,
        label: m.materialNumber ? `${m.materialGrade} (${m.materialNumber})` : m.materialGrade,
      })),
    ],
    [materialsData],
  );

  const sizeOptions = useMemo(
    () => [
      { value: '', label: rmId ? 'Choose size' : 'Select grade first' },
      ...(sizesData?.data ?? []).map((s) => ({
        value: s.id,
        label: s.sizeLabel,
      })),
    ],
    [sizesData, rmId],
  );

  const activeTargetId = targetType === 'part' ? partId || undefined : sizeId || undefined;

  const updateUrl = (nextType: 'part' | 'size', nextId: string) => {
    const next = new URLSearchParams();
    next.set('type', nextType);
    if (nextId) next.set('id', nextId);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="BOM Where-Used Lookup"
        description="Trace all direct and multi-level parent BOMs referencing a Part or Raw Material Size."
        actions={
          <Link to={ROUTES.BOMS}>
            <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to BOMs
            </Button>
          </Link>
        }
      />

      <Card>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={targetType === 'part' ? 'primary' : 'secondary'}
                onClick={() => {
                  setTargetType('part');
                  updateUrl('part', partId);
                }}
              >
                Part Lookup
              </Button>
              <Button
                type="button"
                size="sm"
                variant={targetType === 'size' ? 'primary' : 'secondary'}
                onClick={() => {
                  setTargetType('size');
                  updateUrl('size', sizeId);
                }}
              >
                Raw Material Size Lookup
              </Button>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
              <input
                type="checkbox"
                checked={includeHistorical}
                onChange={(e) => setIncludeHistorical(e.target.checked)}
                className="h-4 w-4 rounded border-[#E5E2DA] text-[#004B57]"
              />
              Include DRAFT and SUPERSEDED (historical) revisions
            </label>
          </div>

          {targetType === 'part' ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Input
                label="Search Part"
                placeholder="Search part number or description..."
                value={partSearch}
                onChange={(e) => setPartSearch(e.target.value)}
              />
              <Select
                label="Select Part"
                value={partId}
                options={partOptions}
                onChange={(e) => {
                  setPartId(e.target.value);
                  updateUrl('part', e.target.value);
                }}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Input
                label="Search Raw Material"
                placeholder="Search material grade..."
                value={rmSearch}
                onChange={(e) => setRmSearch(e.target.value)}
              />
              <Select
                label="Raw Material Grade"
                value={rmId}
                options={materialOptions}
                onChange={(e) => {
                  setRmId(e.target.value);
                  setSizeId('');
                }}
              />
              <Select
                label="Raw Material Size"
                disabled={!rmId}
                value={sizeId}
                options={sizeOptions}
                onChange={(e) => {
                  setSizeId(e.target.value);
                  updateUrl('size', e.target.value);
                }}
              />
            </div>
          )}
        </div>
      </Card>

      <BomWhereUsedPanel
        targetType={targetType}
        targetId={activeTargetId}
        includeHistorical={includeHistorical}
      />
    </div>
  );
}
