import { ArrowLeft, CalendarClock, Edit2, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { EmployeeFormModal } from '../components/EmployeeFormModal';
import { EmploymentStatusBadge } from '../components/EmploymentStatusBadge';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import {
  useEmployeeSkillsListQuery,
  usePeopleEmployeeDetailQuery,
  usePeopleEmployeeMutations,
  useShiftAssignmentsListQuery,
} from '../hooks/usePeople';
import type { CreatePeopleEmployeeInput } from '../types/people.types';

function DetailField({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">{label}</dt>
      <dd className="break-words text-sm text-[#1E1F22]">{value?.trim() ? value : '—'}</dd>
    </div>
  );
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function EmployeeProfileDetailPage() {
  const { employeeId = '' } = useParams<{ employeeId: string }>();
  const user = useAuthStore((s) => s.user);

  const canRead = hasAnyPermission(user, ['admin.employees.view', 'employees.profiles.read']);
  const canUpdate = hasAnyPermission(user, ['admin.employees.manage', 'employees.profiles.update']);
  const canReadAssignments = hasPermission(user, 'people.shift_assignments.read');
  const canReadSkills = hasAnyPermission(user, ['people.skills.read', 'people.skills.verify']);

  const [editOpen, setEditOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const detailQuery = usePeopleEmployeeDetailQuery(employeeId, { enabled: canRead });
  const assignmentsQuery = useShiftAssignmentsListQuery(
    { employeeId, limit: 10 },
    { enabled: canRead && canReadAssignments && Boolean(employeeId) },
  );
  const skillsQuery = useEmployeeSkillsListQuery(
    { employeeId, limit: 20 },
    { enabled: canRead && canReadSkills && Boolean(employeeId) },
  );
  const { updateEmployee } = usePeopleEmployeeMutations(employeeId);

  if (!canRead) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader
          title="Employee Profile"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'People', to: ROUTES.PEOPLE },
            { label: 'Detail' },
          ]}
        />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold text-[#1E1F22]">Access Denied</p>
              <p className="mt-1">
                Viewing employee details requires <code>employees.profiles.read</code> or{' '}
                <code>admin.employees.view</code> permission.
              </p>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading employee profile..." />;
  }

  const employee = detailQuery.data;
  if (detailQuery.isError || !employee) {
    return (
      <div className="min-w-0 space-y-4">
        <PageHeader
          title="Employee Profile"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'People', to: ROUTES.PEOPLE },
            { label: 'Detail' },
          ]}
          actions={
            <Link to={ROUTES.PEOPLE}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Directory
              </Button>
            </Link>
          }
        />
        <ErrorState
          title="Unable to load employee profile"
          message={
            detailQuery.error instanceof Error
              ? detailQuery.error.message
              : 'The requested employee profile could not be loaded.'
          }
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  const handleEditSubmit = async (payload: CreatePeopleEmployeeInput) => {
    setModalError(null);
    try {
      await updateEmployee.mutateAsync({ targetEmployeeId: employee.id, payload });
      setEditOpen(false);
    } catch (error) {
      setModalError(error instanceof Error ? error.message : 'Failed updating employee profile.');
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title={`${employee.firstName} ${employee.lastName}`}
        description={`${employee.employeeCode}${employee.designation ? ` • ${employee.designation}` : ''}${employee.department ? ` • ${employee.department}` : ''}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: employee.employeeCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <EmploymentStatusBadge status={employee.employmentStatus} />
            <Link to={ROUTES.PEOPLE}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Directory
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void detailQuery.refetch()}
            >
              Refresh
            </Button>
            {canUpdate && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setEditOpen(true);
                }}
              >
                Edit Profile
              </Button>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Workforce Identity & Role" subtitle="Canonical employee_profiles record">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DetailField label="Employee Code" value={employee.employeeCode} />
            <DetailField label="Full Name" value={`${employee.firstName} ${employee.lastName}`} />
            <DetailField label="Department" value={employee.department} />
            <DetailField label="Designation" value={employee.designation} />
            <DetailField label="Phone" value={employee.phone} />
            <DetailField label="Work Email" value={employee.email} />
            <DetailField label="Joining Date" value={formatDate(employee.joinedAt)} />
            <DetailField label="Active Flag" value={employee.isActive ? 'Active' : 'Inactive'} />
          </dl>
        </Card>

        <Card title="ERP System Account & Audit" subtitle="Optional user identity linkage">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3 text-sm">
              <span className="font-medium text-[#5C5F66]">Linked Login Account</span>
              {employee.linkedUser ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="gold">{employee.linkedUser.email}</Badge>
                  <Badge tone={employee.linkedUser.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {employee.linkedUser.status}
                  </Badge>
                </div>
              ) : (
                <span className="text-xs text-[#8E929B]">Unlinked (No ERP login access)</span>
              )}
            </div>

            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <DetailField label="Employee ID" value={employee.id} />
              <DetailField label="Created" value={formatDate(employee.createdAt)} />
              <DetailField label="Last Updated" value={formatDate(employee.updatedAt)} />
            </dl>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Shift Assignments"
          subtitle="Effective-dated shift schedules assigned to this employee"
          actions={
            canReadAssignments ? (
              <Link to={ROUTES.PEOPLE_ASSIGNMENTS}>
                <Button variant="secondary" size="sm">
                  Open Roster
                </Button>
              </Link>
            ) : undefined
          }
        >
          {!canReadAssignments ? (
            <div className="flex items-start gap-3 text-xs text-[#5C5F66]">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-[#8E929B]" />
              <p>
                Your role has HR profile visibility without shift-assignment permissions (
                <code>people.shift_assignments.read</code>).
              </p>
            </div>
          ) : assignmentsQuery.isLoading ? (
            <p className="text-xs text-[#5C5F66]">Loading shift assignments...</p>
          ) : assignmentsQuery.isError ? (
            <p className="text-xs text-[#B91C1C]">Unable to load shift assignments.</p>
          ) : (assignmentsQuery.data?.data ?? []).length === 0 ? (
            <div className="flex items-start gap-3 text-xs text-[#5C5F66]">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-[#8E929B]" />
              <p>No shift assignments recorded for this employee yet.</p>
            </div>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {(assignmentsQuery.data?.data ?? []).map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E6E8] px-3 py-2"
                >
                  <div>
                    <div className="font-semibold text-[#1E1F22]">
                      {item.shift.shiftCode} — {item.shift.shiftName}
                    </div>
                    <div className="text-[#5C5F66]">
                      {item.calendar.calendarCode} · {item.effectiveFrom} to{' '}
                      {item.effectiveTo ?? 'Ongoing'}
                    </div>
                  </div>
                  <Badge
                    tone={
                      item.status === 'ACTIVE'
                        ? 'success'
                        : item.status === 'CANCELLED'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {item.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Skill Matrix & Certifications"
          subtitle="Verified competencies, pending reviews, and certificate expiry"
          actions={
            canReadSkills ? (
              <Link to={ROUTES.PEOPLE_SKILLS}>
                <Button variant="secondary" size="sm">
                  Open Skill Matrix
                </Button>
              </Link>
            ) : undefined
          }
        >
          {!canReadSkills ? (
            <div className="flex items-start gap-3 text-xs text-[#5C5F66]">
              <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-[#8E929B]" />
              <p>
                Your role does not include competency-matrix access (<code>people.skills.read</code>
                ).
              </p>
            </div>
          ) : skillsQuery.isLoading ? (
            <p className="text-xs text-[#5C5F66]">Loading skill assessments...</p>
          ) : skillsQuery.isError ? (
            <p className="text-xs text-[#B91C1C]">Unable to load skill records.</p>
          ) : (skillsQuery.data?.data ?? []).length === 0 ? (
            <div className="flex items-start gap-3 text-xs text-[#5C5F66]">
              <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-[#8E929B]" />
              <p>No skill assessments or certificates recorded for this employee yet.</p>
            </div>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {(skillsQuery.data?.data ?? []).map((record) => (
                <li
                  key={record.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E6E8] px-3 py-2"
                >
                  <div>
                    <div className="font-semibold text-[#1E1F22]">
                      {record.skill.skillCode} — {record.skill.skillName}
                    </div>
                    <div className="text-[#5C5F66]">
                      Level: {record.proficiencyLevel.levelCode} ({record.proficiencyLevel.levelName})
                      {record.expiryDate ? ` · Expires ${record.expiryDate}` : ''}
                    </div>
                  </div>
                  <Badge
                    tone={
                      record.effectiveStatus === 'VERIFIED'
                        ? 'success'
                        : record.effectiveStatus === 'EXPIRED' ||
                            record.effectiveStatus === 'REJECTED' ||
                            record.effectiveStatus === 'REVOKED'
                          ? 'danger'
                          : record.effectiveStatus === 'PENDING_VERIFICATION'
                            ? 'warning'
                            : 'neutral'
                    }
                  >
                    {record.effectiveStatus}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <EmployeeFormModal
        open={editOpen}
        onClose={() => {
          setModalError(null);
          setEditOpen(false);
        }}
        employee={employee}
        isPending={updateEmployee.isPending}
        errorMessage={modalError}
        onSubmitPayload={handleEditSubmit}
      />
    </div>
  );
}
