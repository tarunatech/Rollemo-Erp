import { Lock, Save, Sliders } from 'lucide-react';
import { useState } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal } from '@/components/ui';
import {
  useSettingsQuery,
  useUpdateSettingsMutation,
} from '@/modules/admin/hooks/useAdmin';
import type { SettingCategory, SystemSettingItem } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

const ALL_CATEGORIES: Array<{ id: SettingCategory; label: string }> = [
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
  if (typeof original === 'boolean') {
    return rawInput === 'true';
  }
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
  const canManageGeneral = hasAnyPermission(user, [
    'admin.settings.manage',
    'settings.system.update',
  ]);
  const canReadSecurity = hasAnyPermission(user, ['settings.security.read']);
  const canManageSecurity = hasAnyPermission(user, ['settings.security.update']);

  const visibleCategories = canReadSecurity
    ? ALL_CATEGORIES
    : ALL_CATEGORIES.filter((cat) => cat.id !== 'SECURITY');

  const [activeCategory, setActiveCategory] = useState<SettingCategory>('ORGANIZATION');
  const { data, isLoading, isError, error, refetch } = useSettingsQuery(activeCategory);
  const updateMutation = useUpdateSettingsMutation();

  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>({});
  const [reasonModalOpen, setReasonModalOpen] = useState(false);
  const [changeReason, setChangeReason] = useState('');

  const canManageCurrentCategory =
    activeCategory === 'SECURITY' ? canManageSecurity : canManageGeneral;

  const getCurrentValueString = (setting: SystemSettingItem) =>
    Object.prototype.hasOwnProperty.call(draftOverrides, setting.key)
      ? draftOverrides[setting.key]
      : serializeValue(setting.value);

  const commitSave = async (reason?: string) => {
    if (!data) return;
    const payload = data.map((item: SystemSettingItem) => ({
      key: item.key,
      value: parseSettingValue(item.value, getCurrentValueString(item)),
    }));
    await updateMutation.mutateAsync(reason ? { settings: payload, reason } : payload);
    setDraftOverrides((prev) => {
      const next = { ...prev };
      for (const item of data) {
        delete next[item.key];
      }
      return next;
    });
    setChangeReason('');
    setReasonModalOpen(false);
  };

  const handleSave = async () => {
    if (!data) return;
    if (activeCategory === 'SECURITY') {
      setReasonModalOpen(true);
      return;
    }
    await commitSave();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings"
        description="Configure organization, operational, security, and financial defaults."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'System Settings', to: ROUTES.SETTINGS },
          { label: 'Parameters' },
        ]}
        actions={
          canManageCurrentCategory && (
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
        {visibleCategories.map((cat) => (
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
          actions={
            activeCategory === 'SECURITY' ? (
              <Lock className="h-4 w-4 text-amber-600" />
            ) : (
              <Sliders className="h-4 w-4 text-[#5C5F66]" />
            )
          }
        >
          <div className="space-y-4">
            {(data ?? []).map((setting) => {
              const currentStr = getCurrentValueString(setting);
              return (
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
                      {setting.isSensitive && <Badge tone="danger">Sensitive</Badge>}
                    </div>
                    {setting.description && (
                      <p className="mt-0.5 text-xs text-[#5C5F66]">{setting.description}</p>
                    )}
                  </div>

                  {typeof setting.value === 'boolean' ? (
                    <label className="flex items-center gap-2 text-sm text-[#1E1F22]">
                      <input
                        type="checkbox"
                        aria-label={setting.key}
                        disabled={!canManageCurrentCategory}
                        checked={currentStr === 'true'}
                        onChange={(e) =>
                          setDraftOverrides((prev) => ({
                            ...prev,
                            [setting.key]: e.target.checked ? 'true' : 'false',
                          }))
                        }
                        className="h-4 w-4 accent-[#F5B800]"
                      />
                      <span>{currentStr === 'true' ? 'Enabled' : 'Disabled'}</span>
                    </label>
                  ) : (
                    <Input
                      aria-label={setting.key}
                      disabled={!canManageCurrentCategory}
                      value={currentStr}
                      onChange={(e) =>
                        setDraftOverrides((prev) => ({ ...prev, [setting.key]: e.target.value }))
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Modal
        open={reasonModalOpen}
        onClose={() => setReasonModalOpen(false)}
        title="Confirm Security Policy Update"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#5C5F66]">
            Modifying security policy parameters requires an audit reason (minimum 3 characters) and
            will be recorded permanently in the audit ledger.
          </p>
          <Input
            label="Audit Reason"
            placeholder="e.g. Align password policy with ISO 27001 review"
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReasonModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={changeReason.trim().length < 3}
              isLoading={updateMutation.isPending}
              onClick={() => void commitSave(changeReason.trim())}
            >
              Confirm & Save Security Policy
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
