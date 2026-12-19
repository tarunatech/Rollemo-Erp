import { CheckCircle2, Download, FileUp, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { OperationalEmployeeSelector } from '../components/OperationalEmployeeSelector';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import {
  useEmployeeSkillsListQuery,
  useExpiringSkillsReportQuery,
  useMissingSkillsReportQuery,
  useMySkillsQuery,
  useProficiencyScalesQuery,
  useSkillCategoriesQuery,
  useSkillDefinitionsQuery,
  useSkillMatrixQuery,
  useSkillMutations,
} from '../hooks/usePeople';
import { peopleService } from '../services/people.service';
import {
  EMPLOYEE_SKILL_DOCUMENT_KINDS,
  type EmployeeSkillDocumentKind,
  type EmployeeSkillRecord,
  type SkillDefinition,
} from '../types/people.types';

type SkillTab = 'matrix' | 'records' | 'catalog' | 'reports';

export function SkillMatrixPage() {
  const user = useAuthStore((s) => s.user);
  const canRead = hasAnyPermission(user, ['people.skills.read', 'people.skills.verify']);
  const canReadSelf = hasAnyPermission(user, ['people.skills.read', 'people.skills.verify', 'people.skills.read_self']);
  const canManage = hasPermission(user, 'people.skills.manage');
  const canVerify = hasPermission(user, 'people.skills.verify');
  const canReadOpsEmployees = hasPermission(user, 'people.operational_directory.read');

  const [tab, setTab] = useState<SkillTab>(canRead ? 'matrix' : 'records');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [withinDays, setWithinDays] = useState('30');

  const matrixQuery = useSkillMatrixQuery({ department: deptFilter || undefined }, { enabled: canRead && tab === 'matrix' });
  const recordsQuery = useEmployeeSkillsListQuery(
    { department: deptFilter || undefined, status: statusFilter || undefined, limit: 50 },
    { enabled: canRead },
  );
  const mySkillsQuery = useMySkillsQuery({ enabled: !canRead && canReadSelf });
  const catsQuery = useSkillCategoriesQuery({ limit: 100 }, { enabled: canRead });
  const scalesQuery = useProficiencyScalesQuery({ enabled: canRead });
  const defsQuery = useSkillDefinitionsQuery({ limit: 100 }, { enabled: canRead });
  const expQuery = useExpiringSkillsReportQuery(
    { withinDays: Number(withinDays) || 30, includeExpired: true, department: deptFilter || undefined },
    { enabled: canRead && tab === 'reports' },
  );
  const missingQuery = useMissingSkillsReportQuery(
    { department: deptFilter || undefined, requireVerified: true },
    { enabled: canRead && tab === 'reports' },
  );

  const muts = useSkillMutations();

  // Add Employee Skill Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addEmpId, setAddEmpId] = useState('');
  const [addSkillId, setAddSkillId] = useState('');
  const [addLevelId, setAddLevelId] = useState('');
  const [addAssessDate, setAddAssessDate] = useState(new Date().toISOString().slice(0, 10));
  const [addExpDate, setAddExpDate] = useState('');
  const [addNotes, setAddNotes] = useState('');
  const [addErr, setAddErr] = useState<string | null>(null);

  // Verify Modal
  const [verifying, setVerifying] = useState<EmployeeSkillRecord | null>(null);
  const [verifyDecision, setVerifyDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [verifyReason, setVerifyReason] = useState('');
  const [verifyErr, setVerifyErr] = useState<string | null>(null);

  // Category / Scale / Skill Definition modals
  const [catOpen, setCatOpen] = useState(false);
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');

  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleCode, setScaleCode] = useState('');
  const [scaleName, setScaleName] = useState('');

  const [defOpen, setDefOpen] = useState(false);
  const [defCatId, setDefCatId] = useState('');
  const [defScaleId, setDefScaleId] = useState('');
  const [defCode, setDefCode] = useState('');
  const [defName, setDefName] = useState('');
  const [defReqVer, setDefReqVer] = useState(true);
  const [defReqExp, setDefReqExp] = useState(false);
  const [defReqEv, setDefReqEv] = useState(false);

  const allowedDocKinds = EMPLOYEE_SKILL_DOCUMENT_KINDS.filter((kind) =>
    kind === 'VERIFICATION_EVIDENCE' ? canVerify : canManage,
  );

  // Evidence Upload Modal
  const [docRecord, setDocRecord] = useState<EmployeeSkillRecord | null>(null);
  const [docKind, setDocKind] = useState<EmployeeSkillDocumentKind>(
    allowedDocKinds[0] ?? 'CERTIFICATE',
  );
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docErr, setDocErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  if (!canReadSelf) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader title="Employee Skill Matrix" breadcrumbs={[{ label: 'People', to: ROUTES.PEOPLE }]} />
        <PeopleWorkspaceNav />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600" />
            <span>
              Viewing the skill matrix requires <code>people.skills.read</code> or{' '}
              <code>people.skills.verify</code> permission.
            </span>
          </div>
        </Card>
      </div>
    );
  }

  const activeSkills = (defsQuery.data?.data ?? []).filter((d) => d.isActive);
  const selectedSkillDef = activeSkills.find((d) => d.id === addSkillId);
  const selectedSkillLevels = selectedSkillDef?.proficiencyScale.levels ?? [];
  const categories = catsQuery.data?.data ?? [];
  const scales = scalesQuery.data ?? [];
  const records = canRead ? (recordsQuery.data?.data ?? []) : (mySkillsQuery.data?.data.items ?? []);

  const handleAddSkill = async (e: FormEvent) => {
    e.preventDefault();
    if (!addEmpId || !addSkillId || !addLevelId) {
      setAddErr('Select employee, skill definition, and proficiency level.');
      return;
    }
    setAddErr(null);
    try {
      await muts.addEmployeeSkill.mutateAsync({
        employeeId: addEmpId,
        skillId: addSkillId,
        proficiencyLevelId: addLevelId,
        assessmentDate: addAssessDate,
        expiryDate: addExpDate || null,
        competencyNotes: addNotes || null,
      });
      setAddOpen(false);
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : 'Failed adding skill.');
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifying) return;
    if (verifyReason.trim().length < 3) {
      setVerifyErr('Verification decision reason must be at least 3 characters.');
      return;
    }
    setVerifyErr(null);
    try {
      await muts.verifyEmployeeSkill.mutateAsync({
        recordId: verifying.id,
        decision: verifyDecision,
        reason: verifyReason.trim(),
      });
      setVerifying(null);
      setVerifyReason('');
    } catch (err) {
      setVerifyErr(err instanceof Error ? err.message : 'Failed verifying skill record.');
    }
  };

  const handleUploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!docRecord || !docFile) {
      setDocErr('Select a document file to upload.');
      return;
    }
    setDocErr(null);
    try {
      await muts.uploadSkillDocument.mutateAsync({
        recordId: docRecord.id,
        file: docFile,
        documentKind: docKind,
      });
      setDocRecord(null);
      setDocFile(null);
    } catch (err) {
      setDocErr(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const recColumns: TableColumn<EmployeeSkillRecord>[] = [
    {
      key: 'emp',
      header: 'Employee',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-bold text-[#1E1F22]">
            {r.employee.employeeCode} — {r.employee.firstName} {r.employee.lastName}
          </p>
          <p className="text-[11px] text-[#5C5F66]">{r.employee.department || '—'}</p>
        </div>
      ),
    },
    {
      key: 'skill',
      header: 'Skill & Proficiency',
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-[#1E1F22]">
            {r.skill.skillCode} — {r.skill.skillName}
          </p>
          <p className="text-[11px] text-[#5C5F66]">
            {r.proficiencyLevel.levelCode} ({r.proficiencyLevel.levelName})
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Verification / Expiry',
      render: (r) => (
        <div className="space-y-1">
          <Badge
            tone={
              r.isCurrentlyVerified
                ? 'success'
                : r.effectiveStatus === 'PENDING_VERIFICATION'
                  ? 'warning'
                  : r.effectiveStatus === 'EXPIRED' || r.effectiveStatus === 'REJECTED' || r.effectiveStatus === 'REVOKED'
                    ? 'danger'
                    : 'neutral'
            }
          >
            {r.effectiveStatus}
          </Badge>
          {r.expiryDate && (
            <p className="font-mono text-[10px] text-[#5C5F66]">
              Exp: {r.expiryDate}
              {r.isExpired ? ' (Expired)' : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'docs',
      header: 'Evidence',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.documents.map((d) => (
            <button
              key={d.documentId}
              type="button"
              onClick={() => void peopleService.downloadSkillDocument(r.id, d.documentId, d.fileName)}
              className="inline-flex items-center gap-1 rounded border border-[#E5E2DA] bg-white px-2 py-0.5 text-[11px] text-[#1E1F22] hover:bg-[#FAF9F5]"
            >
              <Download className="h-3 w-3" />
              {d.fileName}
            </button>
          ))}
          {(canManage || canVerify) &&
            r.status !== 'REVOKED' &&
            r.status !== 'SUPERSEDED' &&
            r.status !== 'REJECTED' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<FileUp className="h-3 w-3" />}
                onClick={() => {
                  setDocErr(null);
                  setDocKind(allowedDocKinds[0] ?? 'CERTIFICATE');
                  setDocRecord(r);
                }}
              >
                Upload
              </Button>
            )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const isSelfSoD = Boolean(
          (user?.id && (r.createdBy === user.id || r.submittedBy === user.id)) ||
            (user?.employeeProfileId && r.employeeId === user.employeeProfileId),
        );
        return (
          <div className="flex flex-wrap gap-1.5">
            {canManage && r.status === 'DRAFT' && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setActionErr(null);
                  void muts.submitEmployeeSkill
                    .mutateAsync({ recordId: r.id })
                    .catch((err) =>
                      setActionErr(
                        err instanceof Error ? err.message : 'Failed submitting skill record.',
                      ),
                    );
                }}
              >
                Submit
              </Button>
            )}
            {canVerify &&
              r.status === 'PENDING_VERIFICATION' &&
              (isSelfSoD ? (
                <Badge tone="warning">SoD Locked</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<CheckCircle2 className="h-3 w-3" />}
                  onClick={() => {
                    setActionErr(null);
                    setVerifyErr(null);
                    setVerifying(r);
                  }}
                >
                  Verify
                </Button>
              ))}
            {canManage &&
              (r.effectiveStatus === 'VERIFIED' ||
                r.effectiveStatus === 'EXPIRED' ||
                r.effectiveStatus === 'REJECTED') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActionErr(null);
                    void muts.renewEmployeeSkill
                      .mutateAsync({
                        recordId: r.id,
                        payload: {
                          proficiencyLevelId: r.proficiencyLevelId,
                          assessmentDate: new Date().toISOString().slice(0, 10),
                          expiryDate: r.expiryDate,
                          renewalReason: 'Scheduled re-assessment / renewal',
                        },
                      })
                      .catch((err) =>
                        setActionErr(
                          err instanceof Error ? err.message : 'Failed renewing skill record.',
                        ),
                      );
                  }}
                >
                  Renew
                </Button>
              )}
            {canManage &&
              r.status !== 'REVOKED' &&
              r.status !== 'SUPERSEDED' &&
              r.status !== 'REJECTED' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActionErr(null);
                    void muts.revokeEmployeeSkill
                      .mutateAsync({
                        recordId: r.id,
                        reason: 'Revoked via skill register',
                      })
                      .catch((err) =>
                        setActionErr(
                          err instanceof Error ? err.message : 'Failed revoking skill record.',
                        ),
                      );
                  }}
                >
                  Revoke
                </Button>
              )}
          </div>
        );
      },
    },
  ];

  const defCols: TableColumn<SkillDefinition>[] = [
    { key: 'code', header: 'Code', render: (d) => <span className="font-mono font-bold">{d.skillCode}</span> },
    { key: 'name', header: 'Skill Name', render: (d) => d.skillName },
    { key: 'cat', header: 'Category', render: (d) => d.category.categoryName },
    { key: 'scale', header: 'Scale', render: (d) => `${d.proficiencyScale.scaleName} (${d.proficiencyScale.levels.length} levels)` },
    {
      key: 'flags',
      header: 'Governance',
      render: (d) => (
        <div className="flex flex-wrap gap-1">
          {d.requiresVerification && <Badge tone="info">Verify Req</Badge>}
          {d.requiresExpiry && <Badge tone="warning">Expiry Req</Badge>}
          {d.requiresEvidence && <Badge tone="neutral">Evidence Req</Badge>}
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (d) => <Badge tone={d.isActive ? 'success' : 'neutral'}>{d.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Employee Skill Matrix & Verification"
        description="Configurable skill catalog, proficiency scales, private evidence vault, independent verification, and expiry tracking."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: 'Skill Matrix' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void (canRead ? recordsQuery.refetch() : mySkillsQuery.refetch())}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setAddErr(null);
                  setAddOpen(true);
                }}
              >
                Add Employee Skill
              </Button>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      {actionErr && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {actionErr}
        </div>
      )}

      {canRead && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DA] pb-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['matrix', 'Matrix & Distribution'],
                ['records', `Verification & Records (${records.length})`],
                ['catalog', `Catalog & Scales (${activeSkills.length})`],
                ['reports', 'Expiring & Missing'],
              ] as Array<[SkillTab, string]>
            ).map(([k, lbl]) => (
              <Button key={k} size="sm" variant={tab === k ? 'primary' : 'outline'} onClick={() => setTab(k)}>
                {lbl}
              </Button>
            ))}
          </div>
          <Input
            placeholder="Filter department..."
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="w-52"
          />
        </div>
      )}

      {tab === 'matrix' && canRead && (
        <div className="space-y-4">
          {matrixQuery.isLoading ? (
            <LoadingState label="Computing skill matrix..." />
          ) : matrixQuery.isError ? (
            <ErrorState
              title="Unable to load skill matrix"
              message={
                matrixQuery.error instanceof Error
                  ? matrixQuery.error.message
                  : 'Failed loading matrix analytics.'
              }
              onRetry={() => void matrixQuery.refetch()}
            />
          ) : matrixQuery.data ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ['Employees', matrixQuery.data.data.summary.totalEmployeesEvaluated],
                  ['Verified Skills', matrixQuery.data.data.summary.verifiedCount],
                  ['Pending Verify', matrixQuery.data.data.summary.pendingVerificationCount],
                  ['Expired', matrixQuery.data.data.summary.expiredCount],
                  ['Expiring <=30d', matrixQuery.data.data.summary.expiringWithin30DaysCount],
                ].map(([label, val]) => (
                  <Card key={String(label)} className="p-3">
                    <p className="text-[11px] font-semibold uppercase text-[#5C5F66]">{label}</p>
                    <p className="mt-1 text-xl font-bold text-[#1E1F22]">{val}</p>
                  </Card>
                ))}
              </div>

              <Card className="overflow-x-auto">
                <h2 className="mb-3 text-sm font-semibold text-[#1E1F22]">
                  Department &amp; Employee Competency Grid (Ref: {matrixQuery.data.data.referenceDate})
                </h2>
                {matrixQuery.data.data.columns.length === 0 ? (
                  <EmptyState
                    title="No active skill definitions"
                    description="Configure skill categories, proficiency scales, and skill definitions in the Catalog tab."
                  />
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-left">
                        <th className="p-2 font-semibold text-[#1E1F22]">Employee</th>
                        {matrixQuery.data.data.columns.map((col) => (
                          <th key={col.id} className="p-2 font-semibold text-[#1E1F22]">
                            {col.skillCode}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {matrixQuery.data.data.rows.map((row) => (
                        <tr key={row.employee.id} className="border-b border-[#E5E2DA]">
                          <td className="p-2 font-medium">
                            {row.employee.employeeCode} — {row.employee.firstName} {row.employee.lastName}
                          </td>
                          {matrixQuery.data.data.columns.map((col) => {
                            const cell = row.skills[col.id];
                            return (
                              <td key={col.id} className="p-2">
                                {cell ? (
                                  <Badge
                                    tone={
                                      cell.isCurrentlyVerified
                                        ? 'success'
                                        : cell.effectiveStatus === 'PENDING_VERIFICATION'
                                          ? 'warning'
                                          : cell.effectiveStatus === 'EXPIRED'
                                            ? 'danger'
                                            : 'neutral'
                                    }
                                  >
                                    {cell.proficiencyLevelCode} · {cell.effectiveStatus}
                                  </Badge>
                                ) : (
                                  <span className="text-[#8E929B]">—</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </>
          ) : null}
        </div>
      )}

      {(tab === 'records' || !canRead) && (
        <Card className="space-y-3">
          {canRead && (
            <div className="flex items-center gap-3">
              <Select
                label="Filter Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Records' },
                  { value: 'PENDING_VERIFICATION', label: 'Pending Verification Queue' },
                  { value: 'DRAFT', label: 'Draft' },
                  { value: 'VERIFIED', label: 'Verified' },
                  { value: 'REJECTED', label: 'Rejected' },
                  { value: 'REVOKED', label: 'Revoked' },
                ]}
              />
            </div>
          )}
          {recordsQuery.isLoading || mySkillsQuery.isLoading ? (
            <LoadingState label="Loading employee skills..." />
          ) : (canRead ? recordsQuery.isError : mySkillsQuery.isError) ? (
            <ErrorState
              title="Unable to load employee skill records"
              message={
                (canRead ? recordsQuery.error : mySkillsQuery.error) instanceof Error
                  ? ((canRead ? recordsQuery.error : mySkillsQuery.error) as Error).message
                  : 'Failed loading skill records.'
              }
              onRetry={() => void (canRead ? recordsQuery.refetch() : mySkillsQuery.refetch())}
            />
          ) : records.length === 0 ? (
            <EmptyState
              title="No skill records found"
              description="Record employee competency assessments and submit them for independent verification."
            />
          ) : (
            <Table columns={recColumns} data={records} rowKey={(r) => r.id} />
          )}
        </Card>
      )}

      {tab === 'catalog' && canRead && (
        <div className="space-y-4">
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setCatOpen(true)}>
                New Category ({categories.length})
              </Button>
              <Button size="sm" variant="outline" onClick={() => setScaleOpen(true)}>
                New Proficiency Scale ({scales.length})
              </Button>
              <Button size="sm" variant="primary" onClick={() => setDefOpen(true)}>
                New Skill Definition
              </Button>
            </div>
          )}
          <Card>
            <Table columns={defCols} data={defsQuery.data?.data ?? []} rowKey={(d) => d.id} />
          </Card>
        </div>
      )}

      {tab === 'reports' && canRead && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1E1F22]">Expiring &amp; Expired Skills</h2>
              <Input
                type="number"
                value={withinDays}
                onChange={(e) => setWithinDays(e.target.value)}
                className="w-24"
                aria-label="Expiring within days"
              />
            </div>
            {(expQuery.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-[#5C5F66]">No expiring or expired skills in window.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {expQuery.data!.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between rounded border border-[#E5E2DA] px-2.5 py-1.5">
                    <span>
                      <strong>{item.employee.employeeCode}</strong> — {item.skill.skillName}
                    </span>
                    <Badge tone={item.isExpired ? 'danger' : 'warning'}>
                      {item.expiryDate} ({item.isExpired ? 'EXPIRED' : `${item.daysUntilExpiry}d left`})
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-[#1E1F22]">Missing Verified Skills Report</h2>
            {(missingQuery.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-[#5C5F66]">All active employees hold verified records for active skills.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {missingQuery.data!.items.map((entry) => (
                  <li key={entry.employee.id} className="rounded border border-[#E5E2DA] px-2.5 py-1.5">
                    <p className="font-semibold text-[#1E1F22]">
                      {entry.employee.employeeCode} — {entry.employee.firstName} {entry.employee.lastName}
                    </p>
                    <p className="text-[11px] text-[#5C5F66]">
                      Missing/Unverified: {entry.missingSkills.map((m) => m.skillCode).join(', ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Employee Skill Record">
        <form onSubmit={handleAddSkill} className="space-y-4">
          <OperationalEmployeeSelector
            enabled={addOpen && canReadOpsEmployees}
            selectedEmployeeId={addEmpId}
            onSelect={(emp) => setAddEmpId(emp.id)}
          />
          <Select
            label="Skill Definition *"
            value={addSkillId}
            onChange={(e) => {
              setAddSkillId(e.target.value);
              setAddLevelId('');
            }}
            options={[
              { value: '', label: 'Select skill...' },
              ...activeSkills.map((s) => ({ value: s.id, label: `${s.skillCode} — ${s.skillName}` })),
            ]}
          />
          <Select
            label="Proficiency Level *"
            value={addLevelId}
            onChange={(e) => setAddLevelId(e.target.value)}
            options={[
              { value: '', label: 'Select level...' },
              ...selectedSkillLevels.map((l) => ({
                value: l.id,
                label: `L${l.levelRank} (${l.levelCode}) — ${l.levelName}`,
              })),
            ]}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Assessment Date *" type="date" value={addAssessDate} onChange={(e) => setAddAssessDate(e.target.value)} />
            <Input
              label={`Expiry Date ${selectedSkillDef?.requiresExpiry ? '*' : '(Optional)'}`}
              type="date"
              value={addExpDate}
              onChange={(e) => setAddExpDate(e.target.value)}
            />
          </div>
          <Input label="Competency Notes" value={addNotes} onChange={(e) => setAddNotes(e.target.value)} />
          {addErr && <div role="alert" className="rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">{addErr}</div>}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.addEmployeeSkill.isPending}>Save Draft</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(verifying)} onClose={() => setVerifying(null)} title="Independent Skill Verification">
        <form onSubmit={handleVerifySubmit} className="space-y-4">
          <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Independent verifier enforcement: you cannot verify a skill record you submitted/created or that belongs to your own user account.
          </div>
          <Select
            label="Decision *"
            value={verifyDecision}
            onChange={(e) => setVerifyDecision(e.target.value as 'APPROVE' | 'REJECT')}
            options={[
              { value: 'APPROVE', label: 'APPROVE (Certify Skill)' },
              { value: 'REJECT', label: 'REJECT' },
            ]}
          />
          <Input label="Mandatory Verification Reason *" value={verifyReason} onChange={(e) => setVerifyReason(e.target.value)} placeholder="Observed production qualification test..." error={verifyErr ?? undefined} />
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setVerifying(null)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.verifyEmployeeSkill.isPending}>Submit Decision</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(docRecord)} onClose={() => setDocRecord(null)} title="Upload Skill Evidence">
        <form onSubmit={handleUploadDoc} className="space-y-4">
          <Select
            label="Document Kind *"
            value={docKind}
            onChange={(e) => setDocKind(e.target.value as EmployeeSkillDocumentKind)}
            options={allowedDocKinds.map((k) => ({ value: k, label: k }))}
          />
          <input
            type="file"
            onChange={(e: ChangeEvent<HTMLInputElement>) => setDocFile(e.target.files?.[0] ?? null)}
            className="text-xs"
          />
          {docErr && <div role="alert" className="rounded bg-rose-50 px-3 py-2 text-xs text-rose-700">{docErr}</div>}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setDocRecord(null)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.uploadSkillDocument.isPending}>Upload to Vault</Button>
          </div>
        </form>
      </Modal>

      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="Create Skill Category">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await muts.createCategory.mutateAsync({ categoryCode: catCode.toUpperCase(), categoryName: catName, displayOrder: categories.length + 1 });
            setCatOpen(false);
          }}
          className="space-y-3"
        >
          <Input label="Category Code *" value={catCode} onChange={(e) => setCatCode(e.target.value.toUpperCase())} placeholder="MACHINING" />
          <Input label="Category Name *" value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="CNC & Tooling" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setCatOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={scaleOpen} onClose={() => setScaleOpen(false)} title="Create 4-Level Proficiency Scale">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await muts.createScale.mutateAsync({
              scaleCode: scaleCode.toUpperCase(),
              scaleName: scaleName,
              isDefault: scales.length === 0,
              levels: [
                { levelRank: 1, levelCode: 'L1', levelName: 'Beginner' },
                { levelRank: 2, levelCode: 'L2', levelName: 'Assisted' },
                { levelRank: 3, levelCode: 'L3', levelName: 'Independent' },
                { levelRank: 4, levelCode: 'L4', levelName: 'Trainer' },
              ],
            });
            setScaleOpen(false);
          }}
          className="space-y-3"
        >
          <Input label="Scale Code *" value={scaleCode} onChange={(e) => setScaleCode(e.target.value.toUpperCase())} placeholder="COMP-4" />
          <Input label="Scale Name *" value={scaleName} onChange={(e) => setScaleName(e.target.value)} placeholder="4-Level Competency Scale" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setScaleOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary">Create Scale</Button>
          </div>
        </form>
      </Modal>

      <Modal open={defOpen} onClose={() => setDefOpen(false)} title="Create Skill Definition">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await muts.createDefinition.mutateAsync({
              categoryId: defCatId || categories[0]?.id || '',
              proficiencyScaleId: defScaleId || scales[0]?.id || '',
              skillCode: defCode.toUpperCase(),
              skillName: defName,
              requiresVerification: defReqVer,
              requiresExpiry: defReqExp,
              requiresEvidence: defReqEv,
            });
            setDefOpen(false);
          }}
          className="space-y-3"
        >
          <Select label="Category *" value={defCatId || categories[0]?.id || ''} onChange={(e) => setDefCatId(e.target.value)} options={categories.map((c) => ({ value: c.id, label: c.categoryName }))} />
          <Select label="Proficiency Scale *" value={defScaleId || scales[0]?.id || ''} onChange={(e) => setDefScaleId(e.target.value)} options={scales.map((s) => ({ value: s.id, label: s.scaleName }))} />
          <Input label="Skill Code *" value={defCode} onChange={(e) => setDefCode(e.target.value.toUpperCase())} placeholder="CNC-LATHE" />
          <Input label="Skill Name *" value={defName} onChange={(e) => setDefName(e.target.value)} placeholder="CNC Turning Setter" />
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={defReqVer} onChange={(e) => setDefReqVer(e.target.checked)} /> Require Verification</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={defReqExp} onChange={(e) => setDefReqExp(e.target.checked)} /> Require Expiry</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={defReqEv} onChange={(e) => setDefReqEv(e.target.checked)} /> Require Evidence</label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDefOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" variant="primary">Create Skill</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
