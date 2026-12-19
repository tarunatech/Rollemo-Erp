import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import {
  useExecuteRbacSyncMutation,
  useRbacSyncPreviewQuery,
} from '@/modules/admin/hooks/useAdmin';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { SettingsSubNav } from '../components/SettingsSubNav';

export function RbacSyncPage() {
  const user = useAuthStore((s) => s.user);
  const canExecuteSync = hasAnyPermission(user, ['settings.rbac.sync']);

  const { data: preview, isLoading, isError, error, refetch } = useRbacSyncPreviewQuery();
  const syncMutation = useExecuteRbacSyncMutation();
  const [reason, setReason] = useState('');

  const handleSync = async () => {
    await syncMutation.mutateAsync(reason.trim() || undefined);
    setReason('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="RBAC Catalog Synchronization"
        description="Idempotently synchronize canonical codebase permissions and system baseline without overwriting customized non-system roles."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'System Settings', to: ROUTES.SETTINGS },
          { label: 'RBAC Catalog Sync' },
        ]}
        actions={
          canExecuteSync && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={syncMutation.isPending}
              disabled={!preview}
              onClick={() => void handleSync()}
            >
              Synchronize RBAC Catalog
            </Button>
          )
        }
      />

      <SettingsSubNav />

      {isLoading ? (
        <LoadingState label="Inspecting canonical RBAC catalog..." />
      ) : isError || !preview ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'Failed to load RBAC sync preview'}
          onRetry={() => void refetch()}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <div className="text-xs text-[#5C5F66]">Sync Status</div>
              <div className="mt-1 flex items-center gap-2 text-base font-bold text-[#1E1F22]">
                {preview.isInSync ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>Up to Date</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    <span>Drift Detected</span>
                  </>
                )}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-[#5C5F66]">Permissions (DB / Catalog)</div>
              <div className="mt-1 text-base font-bold text-[#1E1F22]">
                {preview.databasePermissionCount} / {preview.catalogPermissionCount}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-[#5C5F66]">Missing Permissions</div>
              <div className="mt-1 text-base font-bold text-[#1E1F22]">
                {preview.missingPermissions.length}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-[#5C5F66]">SUPER_ADMIN Grants Pending</div>
              <div className="mt-1 text-base font-bold text-[#1E1F22]">
                {preview.superAdminMissingPermissionKeys.length}
              </div>
            </Card>
          </div>

          {canExecuteSync && (
            <Card title="Synchronization Execution Note">
              <Input
                label="Audit Reason (Optional)"
                placeholder="e.g. Sync Module 25 reports and Module 26 settings permissions"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Card>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card
              title={`Missing Catalog Permissions (${preview.missingPermissions.length})`}
              subtitle="Canonical permissions present in code catalog and missing from PostgreSQL"
            >
              {preview.missingPermissions.length === 0 ? (
                <p className="text-sm text-[#5C5F66]">All canonical permissions are present in DB.</p>
              ) : (
                <div className="space-y-2">
                  {preview.missingPermissions.map((perm) => (
                    <div
                      key={perm.key}
                      className="rounded-md border border-[#E5E2DA] px-3 py-2 text-xs"
                    >
                      <div className="font-mono font-semibold text-[#1E1F22]">{perm.key}</div>
                      <div className="text-[#5C5F66]">{perm.description}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title={`Preserved Custom & Operational Roles (${preview.preservedCustomRoleCodes.length})`}
              subtitle="Existing non-SUPER_ADMIN role assignments remain untouched during catalog sync"
            >
              <div className="flex flex-wrap gap-2">
                {preview.preservedCustomRoleCodes.map((code) => (
                  <Badge key={code} tone="neutral">
                    {code}
                  </Badge>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
