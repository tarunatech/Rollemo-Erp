import { Save, Sliders } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import {
  useSettingsQuery,
  useUpdateSettingsMutation,
} from '@/modules/admin/hooks/useAdmin';
import type { SettingCategory, SystemSettingItem } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

const CATEGORIES: Array<{ id: SettingCategory; label: string }> = [
  { id: 'ORGANIZATION', label: 'Organization' },
  { id: 'OPERATIONAL', label: 'Operational' },
  { id: 'SECURITY', label: 'Security' },
  { id: 'FINANCIAL', label: 'Financial' },
];

function serializeValue(val: unknown): string {
  if (Array.isArray(val)) return val.join(', ');
  if (val === null || val === undefined) return '';
  return String(val);
}

function parseSettingValue(original: unknown, rawInput: string): unknown {
  if (typeof original === 'number') {
    const parsed = Number(rawInput);
    return Number.isNaN(parsed) ? rawInput : parsed;
  }
  if (Array.isArray(original)) {
    return rawInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return rawInput;
}

export function SystemSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, ['admin.settings.manage', 'settings.system.update']);

  const [activeCategory, setActiveCategory] = useState<SettingCategory>('ORGANIZATION');
  const { data, isLoading, isError, error, refetch } = useSettingsQuery(activeCategory);
  const updateMutation = useUpdateSettingsMutation();

  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (data) {
      const next: Record<string, string> = {};
      for (const item of data) {
        next[item.key] = serializeValue(item.value);
      }
      setDraftValues(next);
    }
  }, [data]);

  const handleSave = async () => {
    if (!data) return;
    const payload = data.map((item: SystemSettingItem) => ({
      key: item.key,
      value: parseSettingValue(item.value, draftValues[item.key] ?? ''),
    }));
    await updateMutation.mutateAsync(payload);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings"
        description="Configure organization, operational, security, and financial defaults."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'System Settings' },
        ]}
        actions={
          canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              isLoading={updateMutation.isPending}
              onClick={() => void handleSave()}
            >
              Save {activeCategory.toLowerCase()} Settings
            </Button>
          )
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setActiveCategory(cat.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeCategory === cat.id
                ? 'bg-[#1E1F22] text-white'
                : 'bg-white text-[#5C5F66] hover:bg-[#F5F4F0]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <LoadingState label="Loading settings..." />
      ) : isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'Failed to load settings'}
          onRetry={() => void refetch()}
        />
      ) : (
        <Card
          title={`${activeCategory} Configuration`}
          actions={<Sliders className="h-4 w-4 text-[#5C5F66]" />}
        >
          <div className="space-y-4">
            {(data ?? []).map((setting) => (
              <div
                key={setting.key}
                className="grid grid-cols-1 gap-2 border-b border-[#F0EEE8] pb-4 last:border-none last:pb-0 md:grid-cols-2 md:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                      {setting.key}
                    </span>
                    <Badge tone={setting.isPublic ? 'neutral' : 'gold'}>
                      {setting.isPublic ? 'Public' : 'Restricted'}
                    </Badge>
                  </div>
                  {setting.description && (
                    <p className="mt-0.5 text-xs text-[#5C5F66]">{setting.description}</p>
                  )}
                </div>

                <Input
                  aria-label={setting.key}
                  disabled={!canManage}
                  value={draftValues[setting.key] ?? ''}
                  onChange={(e) =>
                    setDraftValues((prev) => ({ ...prev, [setting.key]: e.target.value }))
                  }
                />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
