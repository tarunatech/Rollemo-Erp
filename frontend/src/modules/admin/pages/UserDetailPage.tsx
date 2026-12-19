import { KeyRound, ShieldAlert, Trash2, UserCheck, UserX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal } from '@/components/ui';
import {
  useAssignUserRolesMutation,
  useResetUserPasswordMutation,
  useRevokeUserSessionMutation,
  useRolesListQuery,
  useUpdateUserMutation,
  useUserDetailQuery,
} from '@/modules/admin/hooks/useAdmin';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function UserDetailPage() {
  const { userId = '' } = useParams<{ userId: string }>();
  const currentUser = useAuthStore((s) => s.user);
  const canUpdate = hasAnyPermission(currentUser, ['admin.users.update', 'settings.users.update']);
  const canManageRoles = hasAnyPermission(currentUser, [
    'admin.users.update',
    'admin.roles.manage',
    'settings.users.update',
  ]);
  const actorIsSuperAdmin = Boolean(
    currentUser?.permissions.includes('*') ||
      currentUser?.roles.some((r) => r.code === 'SUPER_ADMIN'),
  );

  const { data: userDetail, isLoading, isError, error, refetch } = useUserDetailQuery(userId);
  const { data: allRoles } = useRolesListQuery();

  const updateMutation = useUpdateUserMutation(userId);
  const assignRolesMutation = useAssignUserRolesMutation(userId);
  const revokeSessionMutation = useRevokeUserSessionMutation(userId);
  const resetPasswordMutation = useResetUserPasswordMutation(userId);

  const [draftRoleIds, setDraftRoleIds] = useState<string[] | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDeactivateOpen, setConfirmDeactivateOpen] = useState(false);

  const serverRoleIds = useMemo(
    () => (userDetail ? userDetail.roles.map((r) => r.id) : []),
    [userDetail],
  );
  const selectedRoleIds = draftRoleIds ?? serverRoleIds;

  if (isLoading) return <LoadingState label="Loading user details..." />;
  if (isError || !userDetail) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'User not found'}
        onRetry={() => void refetch()}
      />
    );
  }

  const selfRoleLock = userDetail.id === currentUser?.id && !actorIsSuperAdmin;
  const effectiveCanManageRoles = canManageRoles && !selfRoleLock;

  const toggleRole = (roleId: string) => {
    setDraftRoleIds((prev) => {
      const current = prev ?? serverRoleIds;
      return current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId];
    });
  };

  const handleSaveRoles = async () => {
    await assignRolesMutation.mutateAsync(selectedRoleIds);
    setDraftRoleIds(null);
  };

  const handleToggleStatus = async () => {
    const nextStatus = userDetail.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    await updateMutation.mutateAsync({ status: nextStatus });
    setConfirmDeactivateOpen(false);
  };

  const handleResetPassword = async () => {
    if (newPassword.length < 12) return;
    await resetPasswordMutation.mutateAsync(newPassword);
    setNewPassword('');
    setResetModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={userDetail.email}
        description="Account status, role assignments, effective permissions, and active sessions."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Users', to: ROUTES.ADMIN_USERS },
          { label: userDetail.email },
        ]}
        actions={
          canUpdate && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                onClick={() => setResetModalOpen(true)}
              >
                Reset Password
              </Button>
              {userDetail.status === 'ACTIVE' ? (
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<UserX className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmDeactivateOpen(true)}
                  disabled={userDetail.id === currentUser?.id}
                >
                  Deactivate
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                  isLoading={updateMutation.isPending}
                  onClick={() => void handleToggleStatus()}
                >
                  Activate
                </Button>
              )}
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Account Summary">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-[#5C5F66]">Status</dt>
              <dd className="mt-1">
                <Badge tone={userDetail.status === 'ACTIVE' ? 'success' : 'danger'}>
                  {userDetail.status}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Last Login</dt>
              <dd className="mt-1 font-medium text-[#1E1F22]">
                {userDetail.lastLoginAt
                  ? new Date(userDetail.lastLoginAt).toLocaleString()
                  : 'Never'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Password Changed</dt>
              <dd className="mt-1 font-medium text-[#1E1F22]">
                {userDetail.passwordChangedAt
                  ? new Date(userDetail.passwordChangedAt).toLocaleDateString()
                  : 'N/A'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Created</dt>
              <dd className="mt-1 font-medium text-[#1E1F22]">
                {new Date(userDetail.createdAt).toLocaleDateString()}
              </dd>
            </div>
          </dl>
        </Card>

        <Card
          title="Role Assignment"
          subtitle={
            selfRoleLock
              ? 'Only Super Admin can change their own assigned roles.'
              : 'Assign active RBAC roles to this user'
          }
          actions={
            effectiveCanManageRoles && (
              <Button
                variant="primary"
                size="sm"
                isLoading={assignRolesMutation.isPending}
                onClick={() => void handleSaveRoles()}
              >
                Save Roles
              </Button>
            )
          }
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(allRoles ?? []).map((role) => {
              const checked = selectedRoleIds.includes(role.id);
              const roleBlockedForNonSuperAdmin = !actorIsSuperAdmin && role.code === 'SUPER_ADMIN';
              return (
                <label
                  key={role.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E5E2DA] px-3 py-2 text-sm hover:bg-[#FAF9F5]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!effectiveCanManageRoles || !role.isActive || roleBlockedForNonSuperAdmin}
                    onChange={() => toggleRole(role.id)}
                    className="h-4 w-4 accent-[#F5B800]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[#1E1F22]">{role.name}</div>
                    <div className="text-[11px] text-[#5C5F66]">{role.code}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </Card>
      </div>

      <Card
        title={`Effective Permissions (${userDetail.effectivePermissions.length})`}
        subtitle="Resolved deduplicated union of active permissions across assigned active roles"
      >
        {userDetail.effectivePermissions.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No effective permissions.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {userDetail.effectivePermissions.map((perm) => (
              <Badge key={perm} tone="neutral">
                {perm}
              </Badge>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Active & Recent Sessions (${userDetail.activeSessions.length})`}>
        {userDetail.activeSessions.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No sessions found for this user.</p>
        ) : (
          <div className="divide-y divide-[#E5E2DA]">
            {userDetail.activeSessions.map((sess) => (
              <div
                key={sess.id}
                className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#1E1F22]">
                    <span>{sess.ipAddress || 'Unknown IP'}</span>
                    <Badge tone={sess.status === 'ACTIVE' ? 'success' : 'neutral'}>
                      {sess.status}
                    </Badge>
                  </div>
                  <div className="text-xs text-[#5C5F66]">
                    {sess.userAgent || 'Unknown User Agent'} · Last used{' '}
                    {new Date(sess.lastUsedAt).toLocaleString()}
                  </div>
                </div>
                {canUpdate && sess.status === 'ACTIVE' && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    isLoading={revokeSessionMutation.isPending}
                    onClick={() => void revokeSessionMutation.mutateAsync(sess.id)}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title="Reset User Password"
      >
        <div className="space-y-4">
          <Input
            label="New Password (minimum 12 characters)"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setResetModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={newPassword.length < 12}
              isLoading={resetPasswordMutation.isPending}
              onClick={() => void handleResetPassword()}
            >
              Confirm Reset
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={confirmDeactivateOpen}
        onClose={() => setConfirmDeactivateOpen(false)}
        title="Deactivate User Account"
      >
        <div className="flex items-start gap-3 rounded-md bg-amber-50 p-3 text-xs text-amber-800">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>Are you sure you want to deactivate {userDetail.email}?</span>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirmDeactivateOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isLoading={updateMutation.isPending}
            onClick={() => void handleToggleStatus()}
          >
            Deactivate User
          </Button>
        </div>
      </Modal>
    </div>
  );
}
