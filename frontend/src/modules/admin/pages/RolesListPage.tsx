import { zodResolver } from '@hookform/resolvers/zod';
import { Key, Plus, Power, Shield } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Table, type TableColumn } from '@/components/ui';
import {
  useCreateRoleMutation,
  useRolesListQuery,
  useUpdateRoleMutation,
} from '@/modules/admin/hooks/useAdmin';
import type { RoleSummary } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Role code is required')
    .max(64)
    .regex(/^[A-Za-z0-9_]+$/, 'Letters, numbers, and underscores only'),
  name: z.string().trim().min(2, 'Role name is required').max(120),
  description: z.string().trim().max(500).optional(),
});

type CreateRoleFormValues = z.infer<typeof createRoleSchema>;

export function RolesListPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, [
    'admin.roles.manage',
    'settings.roles.create',
    'settings.roles.update',
  ]);

  const { data, isLoading, isError, error, refetch } = useRolesListQuery();
  const createMutation = useCreateRoleMutation();
  const updateMutation = useUpdateRoleMutation();

  const [createOpen, setCreateOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateRoleFormValues>({
    resolver: zodResolver(createRoleSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: { code: '', name: '', description: '' },
  });

  const handleCreate = async (values: CreateRoleFormValues) => {
    await createMutation.mutateAsync({
      code: values.code.toUpperCase(),
      name: values.name,
      description: values.description || null,
      isActive: true,
    });
    reset();
    setCreateOpen(false);
  };

  const columns: TableColumn<RoleSummary>[] = [
    {
      key: 'name',
      header: 'Role',
      render: (row) => (
        <div>
          <div className="flex items-center gap-2 font-semibold text-[#1E1F22]">
            <span>{row.name}</span>
            {row.isSystem && <Badge tone="gold">System</Badge>}
          </div>
          <div className="text-xs text-[#5C5F66]">{row.code}</div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">{row.description || '—'}</span>
      ),
    },
    {
      key: 'counts',
      header: 'Scope',
      render: (row) => (
        <span className="text-xs font-medium text-[#1E1F22]">
          {row.permissionCount} permissions · {row.userCount} users
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-2">
          <Link to={ROUTES.adminRolePermissions(row.id)}>
            <Button variant="outline" size="sm" leftIcon={<Key className="h-3.5 w-3.5" />}>
              Permissions
            </Button>
          </Link>
          {canManage && row.code !== 'SUPER_ADMIN' && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Power className="h-3.5 w-3.5" />}
              isLoading={updateMutation.isPending}
              onClick={() =>
                void updateMutation.mutateAsync({
                  roleId: row.id,
                  payload: { isActive: !row.isActive },
                })
              }
            >
              {row.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role Management"
        description="Configure RBAC roles and inspect permission assignments."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Roles' },
        ]}
        actions={
          canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setCreateOpen(true)}
            >
              Create Role
            </Button>
          )
        }
      />

      <Card>
        {isLoading ? (
          <LoadingState label="Loading roles..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load roles'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.length === 0 ? (
          <EmptyState title="No roles found" description="Create a role to get started." />
        ) : (
          <Table columns={columns} data={data} rowKey={(r) => r.id} />
        )}
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Custom Role"
      >
        <form onSubmit={(e) => void handleSubmit(handleCreate)(e)} className="space-y-4" noValidate>
          <Input
            label="Role Code *"
            placeholder="e.g. PLANT_SUPERVISOR"
            error={errors.code?.message}
            {...register('code')}
          />
          <Input
            label="Role Name *"
            placeholder="e.g. Shop Floor Supervisor"
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label="Description"
            error={errors.description?.message}
            {...register('description')}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              leftIcon={<Shield className="h-4 w-4" />}
              isLoading={createMutation.isPending}
            >
              Create Role
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
