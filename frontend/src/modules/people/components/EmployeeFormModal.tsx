import { zodResolver } from '@hookform/resolvers/zod';
import { UserCheck } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal, Select } from '@/components/ui';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { adminService } from '@/modules/admin/services/admin.service';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import {
  peopleEmployeeFormSchema,
  type PeopleEmployeeFormValues,
} from '../schemas/people.schema';
import {
  EMPLOYMENT_STATUS_VALUES,
  type CreatePeopleEmployeeInput,
  type EmployeeProfile,
} from '../types/people.types';
import { formatEmploymentStatusLabel } from '../utils/peopleFormat';

interface EmployeeFormModalProps {
  open: boolean;
  onClose: () => void;
  employee: EmployeeProfile | null;
  isPending: boolean;
  errorMessage: string | null;
  onSubmitPayload: (payload: CreatePeopleEmployeeInput) => Promise<void>;
}

function getDefaultValues(employee: EmployeeProfile | null): PeopleEmployeeFormValues {
  if (!employee) {
    return {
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
    };
  }
  return {
    employeeCode: employee.employeeCode,
    firstName: employee.firstName,
    lastName: employee.lastName,
    designation: employee.designation ?? '',
    department: employee.department ?? '',
    phone: employee.phone ?? '',
    email: employee.email ?? '',
    employmentStatus: employee.employmentStatus,
    joinedAt: employee.joinedAt ? employee.joinedAt.slice(0, 10) : '',
    userId: employee.userId ?? '',
  };
}

export function EmployeeFormModal({
  open,
  onClose,
  employee,
  isPending,
  errorMessage,
  onSubmitPayload,
}: EmployeeFormModalProps) {
  const user = useAuthStore((s) => s.user);
  const canViewUsers = hasAnyPermission(user, ['admin.users.view', 'settings.users.read']);

  const { data: usersData } = useQuery({
    queryKey: QUERY_KEYS.admin.users.list({ page: 1, limit: 100 }),
    queryFn: () => adminService.listUsers({ page: 1, limit: 100 }),
    enabled: open && canViewUsers,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PeopleEmployeeFormValues>({
    resolver: zodResolver(peopleEmployeeFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: getDefaultValues(employee),
  });

  useEffect(() => {
    if (open) {
      reset(getDefaultValues(employee));
    }
  }, [open, employee, reset]);

  const handleFormSubmit = async (values: PeopleEmployeeFormValues) => {
    if (isPending) return;
    await onSubmitPayload({
      employeeCode: values.employeeCode.trim().toUpperCase(),
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      designation: values.designation?.trim() || null,
      department: values.department?.trim() || null,
      phone: values.phone?.trim() || null,
      email: values.email?.trim() || null,
      employmentStatus: values.employmentStatus,
      joinedAt: values.joinedAt ? new Date(values.joinedAt).toISOString() : null,
      userId: values.userId?.trim() || null,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={employee ? `Edit ${employee.employeeCode}` : 'Add Employee Profile'}
    >
      <form onSubmit={(e) => void handleSubmit(handleFormSubmit)(e)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Employee Code *"
            required
            placeholder="EMP-001"
            error={errors.employeeCode?.message}
            {...register('employeeCode')}
          />
          <Select
            label="Employment Status *"
            required
            error={errors.employmentStatus?.message}
            options={EMPLOYMENT_STATUS_VALUES.map((status) => ({
              value: status,
              label: formatEmploymentStatusLabel(status),
            }))}
            {...register('employmentStatus')}
          />
          <Input
            label="First Name *"
            required
            placeholder="Ramesh"
            error={errors.firstName?.message}
            {...register('firstName')}
          />
          <Input
            label="Last Name *"
            required
            placeholder="Nair"
            error={errors.lastName?.message}
            {...register('lastName')}
          />
          <Input
            label="Department"
            placeholder="Production / CNC / Tool Room"
            error={errors.department?.message}
            {...register('department')}
          />
          <Input
            label="Designation"
            placeholder="Senior CNC Setter"
            error={errors.designation?.message}
            {...register('designation')}
          />
          <Input
            label="Phone"
            placeholder="+91 98765 43210"
            error={errors.phone?.message}
            {...register('phone')}
          />
          <Input
            label="Email (Optional)"
            type="email"
            placeholder="employee@rollamo.in"
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label="Joining Date"
            type="date"
            error={errors.joinedAt?.message}
            {...register('joinedAt')}
          />
          {canViewUsers ? (
            <Select
              label="Linked User Account"
              error={errors.userId?.message}
              options={[
                { value: '', label: 'Unlinked (No login account)' },
                ...(usersData?.data ?? []).map((u) => ({ value: u.id, label: u.email })),
              ]}
              {...register('userId')}
            />
          ) : (
            <Input
              label="Linked User ID (UUID)"
              placeholder="Optional ERP user UUID"
              error={errors.userId?.message}
              hint="Directory lookup requires admin.users.view; leave blank if unlinked."
              {...register('userId')}
            />
          )}
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errorMessage}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            leftIcon={<UserCheck className="h-4 w-4" />}
            isLoading={isPending}
          >
            {employee ? 'Save Changes' : 'Create Employee'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
