import type { EmploymentStatus } from '../types/people.types';

const STATUS_LABELS: Record<EmploymentStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  ON_LEAVE: 'On Leave',
  TERMINATED: 'Terminated',
};

export function formatEmploymentStatusLabel(status: EmploymentStatus): string {
  return STATUS_LABELS[status] ?? status;
}
