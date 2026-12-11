import { Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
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
  const canManage = hasAnyPermission(user, ['admin.roles.manage', 'settings.roles.update']);

  const {
    data: roleDetail,
    isLoading: roleLoading,
    isError: roleError,
    error,
    refetch,
  } = useRoleDetailQuery(roleId);
  const { data: allPermissions, isLoading: permsLoading } = usePermissionsListQuery();
  const assignMutation = useAssignRolePermissionsMutation(roleId);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (roleDetail) {
      setSelectedIds(roleDetail.permissions.map((p) => p.id));
    }
  }, [roleDetail]);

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
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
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

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${roleDetail.name} (${roleDetail.code})`}
        description="Assign or revoke module.resource.action permissions for this role."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Roles', to: ROUTES.ADMIN_ROLES },
          { label: 'Permissions' },
        ]}
        actions={
          canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              isLoading={assignMutation.isPending}
              onClick={() => void assignMutation.mutateAsync(selectedIds)}
            >
              Save Permissions ({selectedIds.length})
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {groupedByModule.map(([moduleName, perms]) => (
          <Card
            key={moduleName}
            title={moduleName.toUpperCase()}
            actions={<Badge tone="neutral">{perms.length}</Badge>}
          >
            <div className="space-y-2">
              {perms.map((perm) => (
                <label
                  key={perm.id}
                  className="flex cursor-pointer items-start gap-2.5 rounded-md border border-[#E5E2DA] p-2.5 text-sm hover:bg-[#FAF9F5]"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(perm.id)}
                    disabled={!canManage}
                    onChange={() => togglePermission(perm.id)}
                    className="mt-0.5 h-4 w-4 accent-[#F5B800]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                      {perm.key}
                    </div>
                    {perm.description && (
                      <div className="text-xs text-[#5C5F66]">{perm.description}</div>
                    )}
                  </div>
                </label>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
