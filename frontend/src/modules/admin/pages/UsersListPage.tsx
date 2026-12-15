import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, Plus, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Table,
  type TableColumn,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import {
  useCreateUserMutation,
  useRolesListQuery,
  useUsersListQuery,
} from '@/modules/admin/hooks/useAdmin';
import type { AdminUserSummary } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import type { UserStatus } from '@/types/api.types';

const createUserSchema = z.object({
  email: z.string().trim().email('Valid email required'),
  password: z.string().min(12, 'Minimum 12 characters required').max(128),
  status: z.enum(['ACTIVE', 'DISABLED', 'LOCKED']),
  roleId: z.string().optional(),
});

type CreateUserFormValues = z.infer<typeof createUserSchema>;

function statusTone(status: UserStatus): 'success' | 'danger' | 'warning' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'LOCKED') return 'warning';
  return 'danger';
}

export function UsersListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasAnyPermission(user, ['admin.users.create', 'settings.users.create']);

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1');
  const statusFilter = (searchParams.get('status') || '') as UserStatus | '';
  const roleFilter = searchParams.get('roleId') || '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput, 300);

  const [createOpen, setCreateOpen] = useState(false);

  const { data: rolesData } = useRolesListQuery();
  const { data, isLoading, isError, error, refetch } = useUsersListQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
    roleId: roleFilter || undefined,
  });

  const createMutation = useCreateUserMutation();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
      status: 'ACTIVE',
      roleId: '',
    },
  });

  const handleCreateSubmit = async (values: CreateUserFormValues) => {
    await createMutation.mutateAsync({
      email: values.email,
      password: values.password,
      status: values.status,
      roleIds: values.roleId ? [values.roleId] : [],
    });
    reset();
    setCreateOpen(false);
  };

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const columns: TableColumn<AdminUserSummary>[] = [
    {
      key: 'email',
      header: 'User Account',
      render: (row) => (
        <div>
          <div className="font-semibold text-[#1E1F22]">{row.email}</div>
          {row.employeeProfile && (
            <div className="text-xs text-[#5C5F66]">
              {row.employeeProfile.employeeCode} · {row.employeeProfile.firstName}{' '}
              {row.employeeProfile.lastName}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Assigned Roles',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.roles.length > 0 ? (
            row.roles.map((r) => (
              <Badge key={r.id} tone="neutral">
                {r.name}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-[#8E929B]">No roles</span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge>,
    },
    {
      key: 'lastLoginAt',
      header: 'Last Login',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {row.lastLoginAt ? new Date(row.lastLoginAt).toLocaleString() : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) => (
        <Link to={ROUTES.adminUserDetail(row.id)}>
          <Button variant="outline" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />}>
            Details
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management"
        description="Manage ERP user accounts, status, role assignments, and active sessions."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Users' },
        ]}
        actions={
          canCreate && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => setCreateOpen(true)}
            >
              Create User
            </Button>
          )
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              placeholder="Search by email, name, or employee code..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>

          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => updateFilter('status', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'DISABLED', label: 'Disabled' },
              { value: 'LOCKED', label: 'Locked' },
            ]}
          />

          <Select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => updateFilter('roleId', e.target.value)}
            options={[
              { value: '', label: 'All Roles' },
              ...(rolesData ?? []).map((r) => ({ value: r.id, label: r.name })),
            ]}
          />
        </div>

        {isLoading ? (
          <LoadingState label="Loading users..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load users'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No users found"
            description="Try adjusting your search or filter criteria."
          />
        ) : (
          <>
            <Table columns={columns} data={data.data} rowKey={(r) => r.id} />
            {data.meta && data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => updateFilter('page', String(page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= data.meta.totalPages}
                    onClick={() => updateFilter('page', String(page + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create User Account"
      >
        <form onSubmit={(e) => void handleSubmit(handleCreateSubmit)(e)} className="space-y-4" noValidate>
          <Input
            label="Email Address *"
            type="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label="Initial Password (min 12 chars) *"
            type="password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Select
            label="Account Status"
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'DISABLED', label: 'Disabled' },
            ]}
            {...register('status')}
          />
          <Select
            label="Initial Role (Optional)"
            options={[
              { value: '', label: 'None' },
              ...(rolesData ?? []).filter((r) => r.isActive).map((r) => ({ value: r.id, label: r.name })),
            ]}
            {...register('roleId')}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              leftIcon={<Plus className="h-4 w-4" />}
              isLoading={createMutation.isPending}
            >
              Create User
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
