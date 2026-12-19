import { Save, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import {
  useAssignRolePermissionsMutation,
  usePermissionsListQuery,
  useRoleDetailQuery,
} from '@/modules/admin/hooks/useAdmin';
import type { PermissionItem } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function RolePermissionsPage() {
  const { roleId = '' } = useParams<{ roleId: string }>();
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, [
    'admin.roles.manage',
    'settings.roles.assign_permissions',
    'settings.roles.update',
  ]);
  const isSuperAdmin = Boolean(
    user?.permissions.includes('*') || user?.roles.some((r) => r.code === 'SUPER_ADMIN'),
  );

  const {
    data: roleDetail,
    isLoading: roleLoading,
    isError: roleError,
    error,
    refetch,
  } = useRoleDetailQuery(roleId);
  const { data: allPermissions, isLoading: permsLoading } = usePermissionsListQuery();
  const assignMutation = useAssignRolePermissionsMutation(roleId);

  const [draftSelectedIds, setDraftSelectedIds] = useState<string[] | null>(null);
  const [auditReason, setAuditReason] = useState('');

  const serverIds = useMemo(
    () => (roleDetail ? roleDetail.permissions.map((p) => p.id) : []),
    [roleDetail],
  );
  const selectedIds = draftSelectedIds ?? serverIds;

  const groupedByModule = useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const p of allPermissions ?? []) {
      const list = groups.get(p.module) ?? [];
      list.push(p);
      groups.set(p.module, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [allPermissions]);

  const togglePermission = (id: string) => {
    setDraftSelectedIds((prev) => {
      const current = prev ?? serverIds;
      return current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
    });
  };

  if (roleLoading || permsLoading) return <LoadingState label="Loading role permissions..." />;
  if (roleError || !roleDetail) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Role not found'}
        onRetry={() => void refetch()}
      />
    );
  }

  const isActorAssignedThisRole = Boolean(user?.roles.some((r) => r.id === roleDetail.id));
  const systemLockedForNonSuperAdmin =
    !isSuperAdmin && (roleDetail.isSystem || roleDetail.code === 'SUPER_ADMIN' || isActorAssignedThisRole);
  const effectiveCanManage = canManage && !systemLockedForNonSuperAdmin;

  const actorHeldSet = new Set(user?.permissions ?? []);

  const handleSave = async () => {
    const trimmed = auditReason.trim();
    if (trimmed) {
      await assignMutation.mutateAsync({ permissionIds: selectedIds, reason: trimmed });
    } else {
      await assignMutation.mutateAsync(selectedIds);
    }
    setDraftSelectedIds(null);
    setAuditReason('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${roleDetail.name} (${roleDetail.code})`}
        description="Assign or revoke module.resource.action permissions for this role."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Settings', to: ROUTES.SETTINGS },
          { label: 'Roles', to: ROUTES.SETTINGS_ROLES },
          { label: 'Permissions' },
        ]}
        actions={
          effectiveCanManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              isLoading={assignMutation.isPending}
              onClick={() => void handleSave()}
            >
              Save Permissions ({selectedIds.length})
            </Button>
          )
        }
      />

      {systemLockedForNonSuperAdmin && (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Privilege protection active: only a Super Admin can alter system roles or roles
            assigned to your own account.
          </span>
        </div>
      )}

      {effectiveCanManage && (
        <Card title="Audit Metadata (Optional)">
          <Input
            label="Permission Change Reason"
            placeholder="Optional audit justification for role permission change"
            value={auditReason}
            onChange={(e) => setAuditReason(e.target.value)}
          />
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {groupedByModule.map(([moduleName, perms]) => (
          <Card
            key={moduleName}
            title={moduleName.toUpperCase()}
            actions={<Badge tone="neutral">{perms.length}</Badge>}
          >
            <div className="space-y-2">
              {perms.map((perm) => {
                const actorLacksPermission = !isSuperAdmin && !actorHeldSet.has(perm.key);
                const disabled = !effectiveCanManage || actorLacksPermission || !perm.isActive;
                return (
                  <label
                    key={perm.id}
                    className={`flex items-start gap-2.5 rounded-md border border-[#E5E2DA] p-2.5 text-sm ${
                      disabled ? 'cursor-not-allowed bg-[#FAF9F5] opacity-70' : 'cursor-pointer hover:bg-[#FAF9F5]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(perm.id)}
                      disabled={disabled}
                      onChange={() => togglePermission(perm.id)}
                      className="mt-0.5 h-4 w-4 accent-[#F5B800]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-semibold text-[#1E1F22]">
                        <span>{perm.key}</span>
                        {actorLacksPermission && (
                          <Badge tone="neutral">Outside your scope</Badge>
                        )}
                      </div>
                      {perm.description && (
                        <div className="text-xs text-[#5C5F66]">{perm.description}</div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
