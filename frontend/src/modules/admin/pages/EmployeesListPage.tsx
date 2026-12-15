import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Search, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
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
  useCreateEmployeeMutation,
  useEmployeesListQuery,
  useUpdateEmployeeMutation,
  useUsersListQuery,
} from '@/modules/admin/hooks/useAdmin';
import type { EmployeeProfile, EmploymentStatus } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

const employeeFormSchema = z.object({
  employeeCode: z.string().trim().min(2, 'Employee code is required').max(50),
  firstName: z.string().trim().min(1, 'First name is required').max(100),
  lastName: z.string().trim().min(1, 'Last name is required').max(100),
  designation: z.string().trim().max(120).optional().or(z.literal('')),
  department: z.string().trim().max(120).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email('Invalid email').max(255).optional().or(z.literal('')),
  employmentStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED']),
  joinedAt: z.string().optional().or(z.literal('')),
  userId: z.string().optional().or(z.literal('')),
});

type EmployeeFormValues = z.infer<typeof employeeFormSchema>;

function employmentTone(status: EmploymentStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'ON_LEAVE') return 'warning';
  if (status === 'TERMINATED') return 'danger';
  return 'neutral';
}

export function EmployeesListPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, [
    'admin.employees.manage',
    'employees.profiles.create',
    'employees.profiles.update',
  ]);

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1');
  const statusFilter = (searchParams.get('employmentStatus') || '') as EmploymentStatus | '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput, 300);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeProfile | null>(null);

  const { data, isLoading, isError, error, refetch } = useEmployeesListQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    employmentStatus: statusFilter || undefined,
  });

  const { data: usersData } = useUsersListQuery({ page: 1, limit: 100 });
  const createMutation = useCreateEmployeeMutation();
  const updateMutation = useUpdateEmployeeMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      employeeCode: '',
      firstName: '',
      lastName: '',
      designation: '',
      department: '',
      phone: '',
      email: '',
      employmentStatus: 'ACTIVE',
      joinedAt: '',
      userId: '',
    },
  });

  const openCreate = () => {
    setEditingEmployee(null);
    reset({
      employeeCode: '',
      firstName: '',
      lastName: '',
      designation: '',
      department: '',
      phone: '',
      email: '',
      employmentStatus: 'ACTIVE',
      joinedAt: '',
      userId: '',
    });
    setModalOpen(true);
  };

  const openEdit = (emp: EmployeeProfile) => {
    setEditingEmployee(emp);
    reset({
      employeeCode: emp.employeeCode,
      firstName: emp.firstName,
      lastName: emp.lastName,
      designation: emp.designation ?? '',
      department: emp.department ?? '',
      phone: emp.phone ?? '',
      email: emp.email ?? '',
      employmentStatus: emp.employmentStatus,
      joinedAt: emp.joinedAt ? emp.joinedAt.slice(0, 10) : '',
      userId: emp.userId ?? '',
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: EmployeeFormValues) => {
    const payload = {
      employeeCode: values.employeeCode,
      firstName: values.firstName,
      lastName: values.lastName,
      designation: values.designation || null,
      department: values.department || null,
      phone: values.phone || null,
      email: values.email || null,
      employmentStatus: values.employmentStatus,
      joinedAt: values.joinedAt ? new Date(values.joinedAt).toISOString() : null,
      userId: values.userId || null,
    };

    if (editingEmployee) {
      await updateMutation.mutateAsync({ employeeId: editingEmployee.id, payload });
    } else {
      await createMutation.mutateAsync(payload);
    }
    setModalOpen(false);
  };

  const columns: TableColumn<EmployeeProfile>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-semibold text-[#1E1F22]">
            {row.firstName} {row.lastName}
          </div>
          <div className="text-xs text-[#5C5F66]">{row.employeeCode}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Department & Designation',
      render: (row) => (
        <div>
          <div className="text-sm text-[#1E1F22]">{row.designation || '—'}</div>
          <div className="text-xs text-[#5C5F66]">{row.department || 'Unassigned'}</div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (row) => (
        <div className="text-xs text-[#5C5F66]">
          <div>{row.phone || '—'}</div>
          <div>{row.email || '—'}</div>
        </div>
      ),
    },
    {
      key: 'linkedUser',
      header: 'System Account',
      render: (row) =>
        row.linkedUser ? (
          <Badge tone="gold">{row.linkedUser.email}</Badge>
        ) : (
          <span className="text-xs text-[#8E929B]">No login account</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge tone={employmentTone(row.employmentStatus)}>{row.employmentStatus}</Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) =>
        canManage && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Edit2 className="h-3.5 w-3.5" />}
            onClick={() => openEdit(row)}
          >
            Edit
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Profiles"
        description="Manage workforce profiles and optionally link them to system user accounts."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Employees' },
        ]}
        actions={
          canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreate}
            >
              Add Employee
            </Button>
          )
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              placeholder="Search by employee code, name, department, or designation..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>
          <Select
            aria-label="Filter by employment status"
            value={statusFilter}
            onChange={(e) => {
              const next = new URLSearchParams(searchParams);
              if (e.target.value) next.set('employmentStatus', e.target.value);
              else next.delete('employmentStatus');
              next.set('page', '1');
              setSearchParams(next);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
              { value: 'ON_LEAVE', label: 'On Leave' },
              { value: 'TERMINATED', label: 'Terminated' },
            ]}
          />
        </div>

        {isLoading ? (
          <LoadingState label="Loading employees..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load employees'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No employee profiles found"
            description="Add an employee profile to establish workforce records."
          />
        ) : (
          <Table columns={columns} data={data.data} rowKey={(r) => r.id} />
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingEmployee ? `Edit ${editingEmployee.employeeCode}` : 'Add Employee Profile'}
      >
        <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Employee Code *"
              error={errors.employeeCode?.message}
              {...register('employeeCode')}
            />
            <Select
              label="Employment Status"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'ON_LEAVE', label: 'On Leave' },
                { value: 'TERMINATED', label: 'Terminated' },
              ]}
              {...register('employmentStatus')}
            />
            <Input
              label="First Name *"
              error={errors.firstName?.message}
              {...register('firstName')}
            />
            <Input
              label="Last Name *"
              error={errors.lastName?.message}
              {...register('lastName')}
            />
            <Input
              label="Department"
              error={errors.department?.message}
              {...register('department')}
            />
            <Input
              label="Designation"
              error={errors.designation?.message}
              {...register('designation')}
            />
            <Input label="Phone" error={errors.phone?.message} {...register('phone')} />
            <Input
              label="Email (Optional)"
              type="email"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input label="Joining Date" type="date" {...register('joinedAt')} />
            <Select
              label="Linked User Account"
              options={[
                { value: '', label: 'Unlinked (No login)' },
                ...(usersData?.data ?? []).map((u) => ({ value: u.id, label: u.email })),
              ]}
              {...register('userId')}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              leftIcon={<UserCheck className="h-4 w-4" />}
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              {editingEmployee ? 'Save Changes' : 'Create Employee'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
