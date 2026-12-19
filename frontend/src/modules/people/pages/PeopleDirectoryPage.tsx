import { Edit2, Plus, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
  type TableColumn,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { EmployeeFormModal } from '../components/EmployeeFormModal';
import { EmploymentStatusBadge } from '../components/EmploymentStatusBadge';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import { formatEmploymentStatusLabel } from '../utils/peopleFormat';
import {
  usePeopleEmployeeMutations,
  usePeopleEmployeesListQuery,
} from '../hooks/usePeople';
import {
  EMPLOYMENT_STATUS_VALUES,
  type CreatePeopleEmployeeInput,
  type EmployeeProfile,
  type EmploymentStatus,
} from '../types/people.types';

function getPeopleErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export function PeopleDirectoryPage() {
  const user = useAuthStore((s) => s.user);
  const canRead = hasAnyPermission(user, ['admin.employees.view', 'employees.profiles.read']);
  const canCreate = hasAnyPermission(user, ['admin.employees.manage', 'employees.profiles.create']);
  const canUpdate = hasAnyPermission(user, ['admin.employees.manage', 'employees.profiles.update']);

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1);
  const statusFilter = (searchParams.get('employmentStatus') || '') as EmploymentStatus | '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [departmentInput, setDepartmentInput] = useState(searchParams.get('department') || '');

  const debouncedSearch = useDebounce(searchInput, 250);
  const debouncedDepartment = useDebounce(departmentInput, 250);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeProfile | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const listQuery = usePeopleEmployeesListQuery(
    {
      page,
      limit: 20,
      search: debouncedSearch || undefined,
      department: debouncedDepartment || undefined,
      employmentStatus: statusFilter || undefined,
    },
    { enabled: canRead },
  );

  const { createEmployee, updateEmployee } = usePeopleEmployeeMutations();

  if (!canRead) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader
          title="People & Employee Directory"
          description="Canonical workforce profiles, departments, and optional ERP user account linkages."
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'People' },
          ]}
        />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold text-[#1E1F22]">Access Denied</p>
              <p className="mt-1">
                Viewing the employee directory requires <code>employees.profiles.read</code> or{' '}
                <code>admin.employees.view</code> permission.
              </p>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const updateUrlParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next, { replace: true });
  };

  const openCreateModal = () => {
    setModalError(null);
    setEditingEmployee(null);
    setModalOpen(true);
  };

  const openEditModal = (employee: EmployeeProfile) => {
    setModalError(null);
    setEditingEmployee(employee);
    setModalOpen(true);
  };

  const handleSubmitPayload = async (payload: CreatePeopleEmployeeInput) => {
    setModalError(null);
    try {
      if (editingEmployee) {
        await updateEmployee.mutateAsync({
          targetEmployeeId: editingEmployee.id,
          payload,
        });
      } else {
        await createEmployee.mutateAsync(payload);
      }
      setModalOpen(false);
    } catch (error) {
      setModalError(
        getPeopleErrorMessage(error, 'Failed saving employee profile. Check duplicate code or user link.'),
      );
    }
  };

  const employees = listQuery.data?.data ?? [];
  const totalEmployees = listQuery.data?.meta?.total ?? employees.length;

  const columns: readonly TableColumn<EmployeeProfile>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div className="min-w-0">
          <Link
            to={ROUTES.peopleDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:text-[#B45309] hover:underline"
          >
            {row.firstName} {row.lastName}
          </Link>
          <div className="font-mono text-xs text-[#5C5F66]">{row.employeeCode}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Department & Designation',
      render: (row) => (
        <div className="min-w-0">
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
          <div className="truncate">{row.email || '—'}</div>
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
      render: (row) => <EmploymentStatusBadge status={row.employmentStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link to={ROUTES.peopleDetail(row.id)}>
            <Button variant="outline" size="sm">
              Open
            </Button>
          </Link>
          {canUpdate && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Edit2 className="h-3.5 w-3.5" />}
              onClick={() => openEditModal(row)}
            >
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="People & Employee Directory"
        description={`Canonical workforce profiles and system account linkages (${totalEmployees} record${totalEmployees === 1 ? '' : 's'})`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void listQuery.refetch()}
            >
              Refresh
            </Button>
            {canCreate && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateModal}
              >
                Add Employee
              </Button>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      <Card title="Filter Workforce Directory">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label htmlFor="people-search" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Search
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
              <input
                id="people-search"
                type="text"
                placeholder="Employee code, name, department, designation, email..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  updateUrlParam('search', e.target.value);
                }}
                className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
              />
            </div>
          </div>

          <Input
            name="departmentFilter"
            label="Department"
            placeholder="Exact department..."
            value={departmentInput}
            onChange={(e) => {
              setDepartmentInput(e.target.value);
              updateUrlParam('department', e.target.value);
            }}
          />

          <Select
            aria-label="Filter by employment status"
            label="Employment Status"
            value={statusFilter}
            onChange={(e) => updateUrlParam('employmentStatus', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              ...EMPLOYMENT_STATUS_VALUES.map((status) => ({
                value: status,
                label: formatEmploymentStatusLabel(status),
              })),
            ]}
          />
        </div>
      </Card>

      {listQuery.isLoading ? (
        <LoadingState label="Loading employee directory..." />
      ) : listQuery.isError ? (
        <ErrorState
          title="Unable to load employee directory"
          message={getPeopleErrorMessage(listQuery.error, 'Failed to load employee directory.')}
          onRetry={() => void listQuery.refetch()}
        />
      ) : employees.length === 0 ? (
        <EmptyState
          title="No employee profiles found"
          description="Adjust search/department filters or create an employee profile."
        />
      ) : (
        <Table
          columns={columns}
          data={employees}
          rowKey={(row) => row.id}
          pagination={listQuery.data?.meta}
          onPageChange={(nextPage) => updateUrlParam('page', String(nextPage))}
        />
      )}

      <EmployeeFormModal
        open={modalOpen}
        onClose={() => {
          setModalError(null);
          setModalOpen(false);
        }}
        employee={editingEmployee}
        isPending={createEmployee.isPending || updateEmployee.isPending}
        errorMessage={modalError}
        onSubmitPayload={handleSubmitPayload}
      />
    </div>
  );
}
