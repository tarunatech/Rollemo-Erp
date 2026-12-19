import {
  CheckCircle2,
  History,
  Lock,
  Save,
  Server,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Table, type TableColumn } from '@/components/ui';
import {
  useSettingsHistoryQuery,
  useSettingsOverviewQuery,
  useSettingsQuery,
  useSettingsSystemInfoQuery,
  useUpdateSettingsMutation,
} from '@/modules/admin/hooks/useAdmin';
import type {
  SettingCategory,
  SettingsHistoryItem,
  SystemSettingItem,
} from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { SystemStatusCard } from '@/modules/dashboard/components/SystemStatusCard';
import { SettingsSubNav } from '../components/SettingsSubNav';

type HubTab =
  | SettingCategory
  | 'SYSTEM_INFO'
  | 'HISTORY';

function serializeSettingValue(val: unknown): string {
  if (Array.isArray(val)) return val.join(', ');
  if (val === null || val === undefined) return '';
  return String(val);
}

function parseSettingValue(original: unknown, rawInput: string): unknown {
  if (typeof original === 'boolean') return rawInput === 'true';
  if (typeof original === 'number') {
    const num = Number(rawInput);
    return Number.isNaN(num) ? rawInput : num;
  }
  if (Array.isArray(original)) {
    return rawInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return rawInput;
}

export function SettingsHubPage() {
  const user = useAuthStore((s) => s.user);
  const canReadSettings = hasAnyPermission(user, [
    'admin.settings.view',
    'settings.system.read',
    'settings.security.read',
  ]);
  const canManageGeneral = hasAnyPermission(user, [
    'admin.settings.manage',
    'settings.system.update',
  ]);
  const canReadSecurity = hasAnyPermission(user, ['settings.security.read']);
  const canManageSecurity = hasAnyPermission(user, ['settings.security.update']);

  const [activeTab, setActiveTab] = useState<HubTab>(
    canReadSettings ? 'ORGANIZATION' : 'SYSTEM_INFO',
  );
  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>({});
  const [reasonModalOpen, setReasonModalOpen] = useState(false);
  const [securityReason, setSecurityReason] = useState('');
  const [generalReason, setGeneralReason] = useState('');
  const [historyPage, setHistoryPage] = useState(1);

  const selectedCategory: SettingCategory | undefined =
    activeTab === 'ORGANIZATION' ||
    activeTab === 'OPERATIONAL' ||
    activeTab === 'SECURITY' ||
    activeTab === 'FINANCIAL'
      ? activeTab
      : undefined;

  const overviewQuery = useSettingsOverviewQuery();
  const settingsQuery = useSettingsQuery(selectedCategory);
  const systemInfoQuery = useSettingsSystemInfoQuery();
  const historyQuery = useSettingsHistoryQuery({ page: historyPage, limit: 15 });
  const updateMutation = useUpdateSettingsMutation();

  const availableTabs: Array<{ id: HubTab; label: string }> = [
    { id: 'ORGANIZATION', label: 'Regional & Org' },
    { id: 'OPERATIONAL', label: 'Operational' },
    { id: 'FINANCIAL', label: 'Financial' },
    ...(canReadSecurity ? [{ id: 'SECURITY' as const, label: 'Security Policy' }] : []),
    { id: 'SYSTEM_INFO', label: 'System Posture' },
    { id: 'HISTORY', label: 'Change History' },
  ];

  const getDraftValue = (item: SystemSettingItem) =>
    Object.prototype.hasOwnProperty.call(draftOverrides, item.key)
      ? draftOverrides[item.key]
      : serializeSettingValue(item.value);

  const canSaveCategory =
    activeTab === 'SECURITY' ? canManageSecurity : Boolean(selectedCategory && canManageGeneral);

  const commitSettingsSave = async (reason?: string) => {
    if (!settingsQuery.data) return;
    const payload = settingsQuery.data.map((item) => ({
      key: item.key,
      value: parseSettingValue(item.value, getDraftValue(item)),
    }));
    await updateMutation.mutateAsync(reason ? { settings: payload, reason } : payload);
    setDraftOverrides((prev) => {
      const next = { ...prev };
      for (const item of settingsQuery.data) {
        delete next[item.key];
      }
      return next;
    });
    setSecurityReason('');
    setGeneralReason('');
    setReasonModalOpen(false);
  };

  const handleSaveClick = async () => {
    if (!settingsQuery.data) return;
    if (activeTab === 'SECURITY') {
      setReasonModalOpen(true);
      return;
    }
    const trimmed = generalReason.trim();
    await commitSettingsSave(trimmed.length >= 3 ? trimmed : undefined);
  };

  const historyColumns: TableColumn<SettingsHistoryItem>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">{new Date(row.createdAt).toLocaleString()}</span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <span className="text-xs font-medium text-[#1E1F22]">
          {row.actorEmail || row.actorUserId || 'System'}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={row.action === 'SECURITY_SETTINGS_UPDATED' ? 'danger' : 'gold'}>
            {row.action}
          </Badge>
          {row.isSensitiveRedacted && <Badge tone="neutral">Masked</Badge>}
        </div>
      ),
    },
    {
      key: 'keys',
      header: 'Affected Settings',
      render: (row) => (
        <span className="font-mono text-xs text-[#1E1F22]">{row.entityId || '—'}</span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {typeof row.metadata?.reason === 'string' ? row.metadata.reason : '—'}
        </span>
      ),
    },
  ];

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings, Roles & Audit Ledger"
        description="Central administrative governance for configuration parameters, RBAC security, and immutable audit trails."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'System Settings' },
        ]}
        actions={
          canSaveCategory && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              isLoading={updateMutation.isPending}
              onClick={() => void handleSaveClick()}
            >
              Save {activeTab.toLowerCase()} Settings
            </Button>
          )
        }
      />

      <SettingsSubNav />

      {overview && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <div className="text-xs font-medium text-[#5C5F66]">Organization & Timezone</div>
            <div className="mt-1 text-base font-bold text-[#1E1F22]">
              {overview.organization?.name ?? overview.systemInfo?.organizationName ?? 'Rollamo ERP'}
            </div>
            <div className="mt-1 text-xs text-[#5C5F66]">
              {overview.systemInfo?.timezone ?? 'Asia/Kolkata'} ·{' '}
              {overview.systemInfo?.defaultCurrency ?? 'INR'}
            </div>
          </Card>

          <Card>
            <div className="text-xs font-medium text-[#5C5F66]">Users & Roles</div>
            <div className="mt-1 text-base font-bold text-[#1E1F22]">
              {overview.counts.totalUsers ?? '—'} Users · {overview.counts.activeRoles ?? '—'}/
              {overview.counts.totalRoles ?? '—'} Active Roles
            </div>
            <div className="mt-1 flex gap-3 text-xs">
              <Link to={ROUTES.SETTINGS_USERS} className="font-medium text-[#B7791F] hover:underline">
                Manage Users
              </Link>
              <Link to={ROUTES.SETTINGS_ROLES} className="font-medium text-[#B7791F] hover:underline">
                Manage Roles
              </Link>
            </div>
          </Card>

          <Card>
            <div className="text-xs font-medium text-[#5C5F66]">RBAC Catalog Sync</div>
            <div className="mt-1 flex items-center gap-2 text-base font-bold text-[#1E1F22]">
              {overview.rbacSync ? (
                <>
                  <span>
                    {overview.rbacSync.isInSync ? 'Synchronized' : 'Sync Recommended'}
                  </span>
                  <Badge tone={overview.rbacSync.isInSync ? 'success' : 'gold'}>
                    {overview.rbacSync.databasePermissionCount}/
                    {overview.rbacSync.catalogPermissionCount} perms
                  </Badge>
                </>
              ) : (
                'Restricted'
              )}
            </div>
            <div className="mt-1 text-xs">
              <Link
                to={ROUTES.SETTINGS_RBAC_SYNC}
                className="font-medium text-[#B7791F] hover:underline"
              >
                Inspect RBAC Sync Preview
              </Link>
            </div>
          </Card>

          <Card>
            <div className="text-xs font-medium text-[#5C5F66]">Audit & Security Ledger</div>
            <div className="mt-1 text-base font-bold text-[#1E1F22]">
              {overview.counts.totalAuditEntries ?? '—'} Recorded Events
            </div>
            <div className="mt-1 text-xs">
              <Link
                to={ROUTES.SETTINGS_AUDIT_LEDGER}
                className="font-medium text-[#B7791F] hover:underline"
              >
                Open Audit Ledger
              </Link>
            </div>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3">
        {availableTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-[#1E1F22] text-[#F5B800]'
                : 'bg-white text-[#5C5F66] hover:bg-[#F5F4F0]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {selectedCategory && (
        <>
          {settingsQuery.isLoading ? (
            <LoadingState label="Loading settings..." />
          ) : settingsQuery.isError ? (
            <ErrorState
              message={
                settingsQuery.error instanceof Error
                  ? settingsQuery.error.message
                  : 'Failed to load settings'
              }
              onRetry={() => void settingsQuery.refetch()}
            />
          ) : (
            <Card
              title={`${selectedCategory} Configuration`}
              subtitle={
                selectedCategory === 'SECURITY'
                  ? 'Sensitive policy parameters — isolated behind security governance permissions'
                  : 'Validated organizational defaults saved atomically with audit trail'
              }
              actions={
                selectedCategory === 'SECURITY' ? (
                  <Lock className="h-4 w-4 text-amber-600" />
                ) : (
                  <Sliders className="h-4 w-4 text-[#5C5F66]" />
                )
              }
            >
              {canSaveCategory && selectedCategory !== 'SECURITY' && (
                <div className="mb-4">
                  <Input
                    label="Change Reason (Optional Audit Note)"
                    placeholder="Optional note recorded in change history"
                    value={generalReason}
                    onChange={(e) => setGeneralReason(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-4">
                {(settingsQuery.data ?? []).map((setting) => {
                  const valStr = getDraftValue(setting);
                  return (
                    <div
                      key={setting.key}
                      className="grid grid-cols-1 gap-2 border-b border-[#F0EEE8] pb-4 last:border-none last:pb-0 md:grid-cols-2 md:items-center"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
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
                            disabled={!canSaveCategory}
                            checked={valStr === 'true'}
                            onChange={(e) =>
                              setDraftOverrides((prev) => ({
                                ...prev,
                                [setting.key]: e.target.checked ? 'true' : 'false',
                              }))
                            }
                            className="h-4 w-4 accent-[#F5B800]"
                          />
                          <span>{valStr === 'true' ? 'Enabled' : 'Disabled'}</span>
                        </label>
                      ) : (
                        <Input
                          aria-label={setting.key}
                          disabled={!canSaveCategory}
                          value={valStr}
                          onChange={(e) =>
                            setDraftOverrides((prev) => ({
                              ...prev,
                              [setting.key]: e.target.value,
                            }))
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}

      {activeTab === 'SYSTEM_INFO' && (
        <div className="space-y-6">
          <SystemStatusCard />
          <Card
            title="Runtime & Security Posture"
          subtitle="Non-secret operational configuration and platform hardening controls"
          actions={<Server className="h-4 w-4 text-[#5C5F66]" />}
        >
          {systemInfoQuery.isLoading ? (
            <LoadingState label="Loading system posture..." />
          ) : systemInfoQuery.isError || !systemInfoQuery.data ? (
            <ErrorState
              message="Unable to load system posture summary"
              onRetry={() => void systemInfoQuery.refetch()}
            />
          ) : (
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs text-[#5C5F66]">Application</dt>
                <dd className="mt-1 font-semibold text-[#1E1F22]">
                  {systemInfoQuery.data.application} ({systemInfoQuery.data.architectureVersion})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Organization Code</dt>
                <dd className="mt-1 font-semibold text-[#1E1F22]">
                  {systemInfoQuery.data.organizationCode}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Timezone & Locale</dt>
                <dd className="mt-1 font-semibold text-[#1E1F22]">
                  {systemInfoQuery.data.timezone} · {systemInfoQuery.data.locale}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">CSRF & Cookie Policy</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#1E1F22]">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>
                    CSRF + HttpOnly ({systemInfoQuery.data.securityPosture.cookieSameSitePolicy})
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Audit Database Enforcement</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium text-[#1E1F22]">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Append-Only DB Triggers Active</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Environment Mode</dt>
                <dd className="mt-1 font-mono text-xs font-semibold text-[#1E1F22]">
                  {systemInfoQuery.data.environment}
                </dd>
              </div>
            </dl>
          )}
          </Card>
        </div>
      )}

      {activeTab === 'HISTORY' && (
        <Card
          title="Settings Change History"
          subtitle="Immutable settings change audit trail with automatic redaction of restricted security parameters"
          actions={<History className="h-4 w-4 text-[#5C5F66]" />}
        >
          {historyQuery.isLoading ? (
            <LoadingState label="Loading settings history..." />
          ) : historyQuery.isError ? (
            <ErrorState
              message="Failed to load settings change history"
              onRetry={() => void historyQuery.refetch()}
            />
          ) : !historyQuery.data || historyQuery.data.data.length === 0 ? (
            <EmptyState
              title="No settings history yet"
              description="System setting updates will appear here once modified."
            />
          ) : (
            <>
              <Table
                columns={historyColumns}
                data={historyQuery.data.data}
                rowKey={(r) => r.id}
              />
              {historyQuery.data.meta && historyQuery.data.meta.totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                  <span>
                    Page {historyQuery.data.meta.page} of {historyQuery.data.meta.totalPages} (
                    {historyQuery.data.meta.total} entries)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={historyPage <= 1}
                      onClick={() => setHistoryPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={historyPage >= historyQuery.data.meta.totalPages}
                      onClick={() => setHistoryPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      )}

      <Modal
        open={reasonModalOpen}
        onClose={() => setReasonModalOpen(false)}
        title="Confirm Security Policy Change"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#5C5F66]">
            Updating security policy thresholds requires an explicit audit reason (minimum 3
            characters). This change will be permanently logged.
          </p>
          <Input
            label="Audit Reason"
            placeholder="e.g. Enforce stricter session lifetime"
            value={securityReason}
            onChange={(e) => setSecurityReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReasonModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={securityReason.trim().length < 3}
              isLoading={updateMutation.isPending}
              onClick={() => void commitSettingsSave(securityReason.trim())}
            >
              Confirm Security Update
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
