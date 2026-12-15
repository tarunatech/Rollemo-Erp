import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  FilePlus2,
  GitBranch,
  RefreshCw,
  Send,
  UserPlus,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useEngineeringItemContextQuery } from '@/modules/engineering/hooks/useEngineering';
import { RfqItemStatusBadge } from '@/modules/rfqs/components/RfqBadges';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import { CostingCalculationSummaryCard } from '../components/CostingCalculationSummaryCard';
import { CostingChargesSection } from '../components/CostingChargesSection';
import { CostingHeaderFormCard } from '../components/CostingHeaderFormCard';
import {
  AssignCostingSheetModal,
  CostingTransitionModal,
  CreateCostingSheetModal,
  ReviseCostingSheetModal,
  type CostingTransitionActionType,
} from '../components/CostingLifecycleModals';
import { CostingMaterialsSection } from '../components/CostingMaterialsSection';
import { CostingOperationsSection } from '../components/CostingOperationsSection';
import { CostingQuantityBreaksSection } from '../components/CostingQuantityBreaksSection';
import { CostingSnapshotHistorySection } from '../components/CostingSnapshotHistorySection';
import { CostingStatusBadge, CostingValidityBadge } from '../components/CostingBadges';
import {
  useCostingSheetDetailQuery,
  useCostingSheetMutations,
  useRfqItemCostingSheetsQuery,
} from '../hooks/useCosting';
import { REVISABLE_COSTING_STATUSES } from '../schemas/costing.schema';
import { getSafeCostingErrorMessage } from '../utils/costingApiError';
import { formatCostingLabel, formatCostingTimestamp } from '../utils/costingFormat';

type WorkspaceTab =
  | 'overview'
  | 'parameters'
  | 'materials'
  | 'operations'
  | 'charges'
  | 'breaks'
  | 'history';

const BLOCKED_RFQ_STATUSES = new Set(['QUOTED', 'CLOSED', 'CANCELLED']);

export function CostingWorkspacePage() {
  const { rfqItemId: routeItemId = '', costingSheetId: routeSheetId = '' } = useParams<{
    rfqItemId?: string;
    costingSheetId?: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);

  const canCreate = hasPermission(user, 'costing.sheets.create');
  const canUpdate = hasPermission(user, 'costing.sheets.update');
  const canAssign = hasPermission(user, 'costing.sheets.assign');
  const canApprove = hasPermission(user, 'costing.sheets.approve');
  const canReadDfm = hasPermission(user, 'engineering.dfm.read');
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canCreateQuotation = hasPermission(user, 'quotations.records.create');
  const canReadQuotations = hasPermission(user, 'quotations.records.read');

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedSheetId, setSelectedSheetId] = useState<string>(
    routeSheetId || searchParams.get('sheetId') || '',
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [transitionAction, setTransitionAction] = useState<CostingTransitionActionType | null>(
    null,
  );
  const [calcError, setCalcError] = useState<string | null>(null);

  // If routed via /costing/sheets/:costingSheetId directly, inspect sheet first to obtain rfqItemId.
  const directSheetQuery = useCostingSheetDetailQuery(routeSheetId);
  const resolvedRfqItemId = routeItemId || directSheetQuery.data?.rfqItemId || '';

  const versionsQuery = useRfqItemCostingSheetsQuery(resolvedRfqItemId);
  const versions = versionsQuery.data ?? [];

  const engineeringQuery = useEngineeringItemContextQuery(canReadDfm ? resolvedRfqItemId : '');

  const preferredVersionId =
    selectedSheetId ||
    routeSheetId ||
    versions.find((v) => v.status === 'DRAFT' || v.status === 'SUBMITTED_FOR_APPROVAL')?.id ||
    versions.find((v) => v.status === 'APPROVED')?.id ||
    versions[0]?.id ||
    '';

  const sheetQuery = useCostingSheetDetailQuery(preferredVersionId);
  const sheet = sheetQuery.data ?? (preferredVersionId === routeSheetId ? directSheetQuery.data : undefined);

  const resolvedRfqId = sheet?.rfqId ?? engineeringQuery.data?.rfq.id;
  const lifecycle = useCostingSheetMutations(resolvedRfqItemId, resolvedRfqId);

  const isLoadingInitial =
    (Boolean(routeSheetId) && directSheetQuery.isLoading) ||
    (Boolean(resolvedRfqItemId) && versionsQuery.isLoading) ||
    (Boolean(preferredVersionId) && sheetQuery.isLoading && !sheet);

  if (isLoadingInitial) {
    return <LoadingState label="Loading Costing workspace..." />;
  }

  const primaryError = directSheetQuery.error ?? versionsQuery.error ?? sheetQuery.error;
  if (primaryError && !sheet) {
    return (
      <ErrorState
        message={getSafeCostingErrorMessage(primaryError, 'Failed to load Costing workspace')}
        onRetry={() => {
          void versionsQuery.refetch();
          if (preferredVersionId) void sheetQuery.refetch();
        }}
      />
    );
  }

  const engContext = engineeringQuery.data;
  const rfqInfo = sheet?.rfq ??
    (engContext
      ? {
          id: engContext.rfq.id,
          rfqNumber: engContext.rfq.rfqNumber,
          status: engContext.rfq.status,
          customerId: engContext.rfq.customerId,
          customerName: engContext.rfq.customerName,
        }
      : null);

  const itemInfo = sheet?.rfqItem ??
    (engContext
      ? {
          id: engContext.item.id,
          lineNumber: engContext.item.lineNumber,
          customerPartNumber: engContext.item.customerPartNumber,
          partName: engContext.item.partName,
          description: engContext.item.description,
          quantity: engContext.item.quantity,
          uom: engContext.item.uom,
          status: engContext.item.status,
        }
      : null);

  const hasActiveWorkingSheet = versions.some(
    (v) => v.status === 'DRAFT' || v.status === 'SUBMITTED_FOR_APPROVAL',
  );
  const isParentBlocked = Boolean(
    (rfqInfo && BLOCKED_RFQ_STATUSES.has(rfqInfo.status)) ||
      (itemInfo && (itemInfo.status === 'CANCELLED' || itemInfo.status === 'QUOTED')),
  );

  const isEngineeringReadyForCosting = Boolean(
    itemInfo && (itemInfo.status === 'DFM_APPROVED' || itemInfo.status === 'COSTED'),
  );

  const canCreateInitialSheet =
    canCreate &&
    !hasActiveWorkingSheet &&
    versions.length === 0 &&
    !isParentBlocked &&
    (!itemInfo || isEngineeringReadyForCosting);

  const canReviseSelectedSheet =
    canCreate &&
    Boolean(sheet) &&
    REVISABLE_COSTING_STATUSES.has(sheet!.status) &&
    !hasActiveWorkingSheet &&
    !isParentBlocked &&
    (!itemInfo || isEngineeringReadyForCosting);

  const handleSelectVersion = (id: string) => {
    setSelectedSheetId(id);
    setCalcError(null);
    if (routeItemId) {
      setSearchParams({ sheetId: id });
    }
  };

  const handleCalculate = async () => {
    if (!sheet) return;
    setCalcError(null);
    try {
      await lifecycle.calculateSheet.mutateAsync(sheet.id);
    } catch (err) {
      setCalcError(getSafeCostingErrorMessage(err));
    }
  };

  const handleTransitionConfirm = async (notesOrReason: string) => {
    if (!sheet || !transitionAction) return;
    switch (transitionAction) {
      case 'submit':
        await lifecycle.submitSheet.mutateAsync({
          costingSheetId: sheet.id,
          notes: notesOrReason || null,
        });
        break;
      case 'approve':
        await lifecycle.approveSheet.mutateAsync({
          costingSheetId: sheet.id,
          notes: notesOrReason || null,
        });
        break;
      case 'reject':
        await lifecycle.rejectSheet.mutateAsync({
          costingSheetId: sheet.id,
          reason: notesOrReason,
        });
        break;
      case 'cancel':
        await lifecycle.cancelSheet.mutateAsync({
          costingSheetId: sheet.id,
          reason: notesOrReason,
        });
        break;
    }
  };

  const transitionPending =
    lifecycle.submitSheet.isPending ||
    lifecycle.approveSheet.isPending ||
    lifecycle.rejectSheet.isPending ||
    lifecycle.cancelSheet.isPending;

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'overview', label: 'Summary & Baseline' },
    { id: 'parameters', label: 'Parameters' },
    { id: 'materials', label: `Materials (${sheet?.materialItems.length ?? 0})` },
    { id: 'operations', label: `Operations (${sheet?.processOperations.length ?? 0})` },
    { id: 'charges', label: `Tooling & Charges (${sheet?.toolingAndCharges.length ?? 0})` },
    { id: 'breaks', label: `Qty Breaks (${sheet?.quantityBreaks.length ?? 0})` },
    { id: 'history', label: `Snapshots & History (${versions.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          itemInfo
            ? `Costing — Line #${itemInfo.lineNumber}: ${itemInfo.customerPartNumber}`
            : sheet
              ? `Costing Sheet ${sheet.costingNumber}`
              : 'Costing Workspace'
        }
        description={
          rfqInfo && itemInfo
            ? `${itemInfo.partName} • RFQ ${rfqInfo.rfqNumber} (${rfqInfo.customerName})`
            : 'Manufacturing cost sheet calculation, line items, and approval workflow'
        }
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Costing Queue', to: ROUTES.COSTING_QUEUE },
          { label: sheet ? `${sheet.costingNumber} (v${sheet.versionNumber})` : 'Item Workspace' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {itemInfo && <RfqItemStatusBadge status={itemInfo.status} />}
            {sheet && <CostingStatusBadge status={sheet.status} />}
            {sheet && (
              <CostingValidityBadge
                isEngineeringValid={sheet.isEngineeringValid}
                hasUnacknowledgedInvalidation={sheet.hasUnacknowledgedInvalidation}
              />
            )}

            <Link to={ROUTES.COSTING_QUEUE}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Queue
              </Button>
            </Link>

            {canReadDfm && resolvedRfqItemId && (
              <Link to={ROUTES.engineeringItemDetail(resolvedRfqItemId)}>
                <Button variant="outline" size="sm" leftIcon={<Wrench className="h-3.5 w-3.5" />}>
                  Engineering / DFM
                </Button>
              </Link>
            )}

            {canReadRfqs && rfqInfo && (
              <Link to={ROUTES.rfqDetail(rfqInfo.id)}>
                <Button variant="outline" size="sm">
                  View RFQ
                </Button>
              </Link>
            )}

            {canReadQuotations && rfqInfo && (
              <Link to={`${ROUTES.QUOTATIONS}?primaryRfqId=${encodeURIComponent(rfqInfo.id)}`}>
                <Button variant="outline" size="sm">
                  View Quotations
                </Button>
              </Link>
            )}

            {canCreateQuotation &&
              sheet &&
              sheet.status === 'APPROVED' &&
              sheet.isEngineeringValid &&
              !isParentBlocked && (
                <Link
                  to={ROUTES.quotationCreate({
                    customerId: sheet.rfq.customerId,
                    rfqId: sheet.rfqId,
                    costingSheetId: sheet.id,
                  })}
                >
                  <Button variant="primary" size="sm">
                    Create Quotation
                  </Button>
                </Link>
              )}

            <Button
              variant="outline"
              size="sm"
              isLoading={versionsQuery.isFetching || sheetQuery.isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void versionsQuery.refetch();
                if (preferredVersionId) void sheetQuery.refetch();
              }}
            >
              Refresh
            </Button>

            {canCreateInitialSheet && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
                onClick={() => setCreateOpen(true)}
              >
                Create Costing Sheet
              </Button>
            )}

            {sheet &&
              sheet.status === 'DRAFT' &&
              canUpdate &&
              !isParentBlocked && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={lifecycle.calculateSheet.isPending}
                    leftIcon={<Calculator className="h-3.5 w-3.5" />}
                    onClick={() => void handleCalculate()}
                  >
                    Calculate
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!sheet.isEngineeringValid}
                    leftIcon={<Send className="h-3.5 w-3.5" />}
                    onClick={() => setTransitionAction('submit')}
                  >
                    Submit for Approval
                  </Button>
                </>
              )}

            {sheet &&
              canAssign &&
              (sheet.status === 'DRAFT' || sheet.status === 'SUBMITTED_FOR_APPROVAL') &&
              !isParentBlocked && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                  onClick={() => setAssignOpen(true)}
                >
                  {sheet.assignedToUser ? 'Reassign' : 'Assign'}
                </Button>
              )}

            {sheet &&
              sheet.status === 'SUBMITTED_FOR_APPROVAL' &&
              canApprove &&
              !isParentBlocked && (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!sheet.isEngineeringValid}
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    onClick={() => setTransitionAction('approve')}
                  >
                    Approve Costing
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    leftIcon={<XCircle className="h-3.5 w-3.5" />}
                    onClick={() => setTransitionAction('reject')}
                  >
                    Reject
                  </Button>
                </>
              )}

            {sheet &&
              (sheet.status === 'DRAFT' || sheet.status === 'SUBMITTED_FOR_APPROVAL') &&
              canUpdate &&
              !isParentBlocked && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                  onClick={() => setTransitionAction('cancel')}
                >
                  Cancel Sheet
                </Button>
              )}

            {canReviseSelectedSheet && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<GitBranch className="h-3.5 w-3.5" />}
                onClick={() => setReviseOpen(true)}
              >
                Revise Sheet
              </Button>
            )}
          </div>
        }
      />

      {itemInfo && !isEngineeringReadyForCosting && !sheet && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            RFQ item status is <strong>{formatCostingLabel(itemInfo.status)}</strong>. Costing
            requires an approved DFM review (<code className="font-mono">DFM_APPROVED</code>) before
            an initial costing sheet can be created.
          </div>
        </div>
      )}

      {sheet && !sheet.isEngineeringValid && (
        <div className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div>
            <strong>Engineering Baseline Invalidated:</strong> The linked DFM review or drawing
            revision for <span className="font-mono">{sheet.costingNumber}</span> was reopened or
            superseded. Historical data remains preserved immutably; submission and approval of this
            stale baseline are blocked. Review the <strong>Snapshots & History</strong> tab and
            re-establish an approved DFM baseline before creating a new revision.
          </div>
        </div>
      )}

      {!sheet ? (
        <Card title="RFQ Item Costing Status">
          <EmptyState
            title="No costing sheets exist for this RFQ line item yet"
            description={
              canCreateInitialSheet
                ? 'This line item has an approved DFM baseline. Create an initial draft costing sheet to start estimating material, operation, and tooling costs.'
                : 'Complete and approve the Engineering DFM review before creating an initial costing sheet.'
            }
            action={
              canCreateInitialSheet ? (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
                  onClick={() => setCreateOpen(true)}
                >
                  Create Costing Sheet
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Costing workspace sections"
            className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B800]',
                    selected
                      ? 'bg-[#1E1F22] text-white'
                      : 'bg-[#F5F4F0] text-[#5C5F66] hover:text-[#1E1F22]',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card title="RFQ & Line Item Context">
                  <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">RFQ</dt>
                      <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                        {canReadRfqs ? (
                          <Link
                            to={ROUTES.rfqDetail(sheet.rfq.id)}
                            className="font-semibold hover:text-[#B58300] hover:underline"
                          >
                            {sheet.rfq.rfqNumber}
                          </Link>
                        ) : (
                          <span>{sheet.rfq.rfqNumber}</span>
                        )}
                        <Badge tone="neutral">{formatCostingLabel(sheet.rfq.status)}</Badge>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Customer</dt>
                      <dd className="mt-0.5">
                        {canReadCustomers ? (
                          <Link
                            to={ROUTES.customerDetail(sheet.rfq.customerId)}
                            className="hover:underline"
                          >
                            {sheet.rfq.customerName}
                          </Link>
                        ) : (
                          sheet.rfq.customerName
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Part Number & Name
                      </dt>
                      <dd className="mt-0.5">
                        <span className="font-mono font-semibold">
                          #{sheet.rfqItem.lineNumber} {sheet.rfqItem.customerPartNumber}
                        </span>
                        <div className="text-xs text-[#5C5F66]">{sheet.rfqItem.partName}</div>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        RFQ Required Qty / Base Qty
                      </dt>
                      <dd className="mt-0.5 font-mono">
                        {sheet.rfqItem.quantity} {sheet.rfqItem.uom} (Base: {sheet.baseQuantity}{' '}
                        {sheet.unitOfMeasure})
                      </dd>
                    </div>
                  </dl>
                </Card>

                <Card title="Sheet Version & Engineering Baseline">
                  <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Sheet Number & Version
                      </dt>
                      <dd className="mt-0.5 font-mono font-semibold">
                        {sheet.costingNumber} (v{sheet.versionNumber})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Pricing Basis
                      </dt>
                      <dd className="mt-0.5 text-xs">
                        {formatCostingLabel(sheet.pricingMethod)} ({sheet.targetMarginOrMarkupPct}%)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Linked DFM Review
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs">
                        {sheet.dfmReview.dfmNumber} (Cycle #{sheet.dfmReview.reviewCycleNumber} •{' '}
                        {formatCostingLabel(sheet.dfmReview.status)})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Assigned Engineer
                      </dt>
                      <dd className="mt-0.5 text-xs text-[#5C5F66]">
                        {sheet.assignedToUser?.email ?? 'Unassigned'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Submitted / Approved
                      </dt>
                      <dd className="mt-0.5 text-xs text-[#5C5F66]">
                        {sheet.approvedAt
                          ? `Approved ${formatCostingTimestamp(sheet.approvedAt)}`
                          : sheet.submittedAt
                            ? `Submitted ${formatCostingTimestamp(sheet.submittedAt)}`
                            : 'Not submitted'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-[#5C5F66]">
                        Total Versions
                      </dt>
                      <dd className="mt-0.5 text-xs">{versions.length} version(s)</dd>
                    </div>
                    {sheet.rejectionReason && (
                      <div className="sm:col-span-2 rounded border border-rose-300 bg-rose-50 p-2 text-xs text-rose-800">
                        <strong>Rejection Reason:</strong> {sheet.rejectionReason}
                      </div>
                    )}
                    {sheet.cancellationReason && (
                      <div className="sm:col-span-2 rounded border border-rose-300 bg-rose-50 p-2 text-xs text-rose-800">
                        <strong>Cancellation Reason:</strong> {sheet.cancellationReason}
                      </div>
                    )}
                  </dl>
                </Card>
              </div>

              <CostingCalculationSummaryCard
                sheet={sheet}
                canUpdate={canUpdate}
                isParentBlocked={isParentBlocked}
                isCalculating={lifecycle.calculateSheet.isPending}
                calcError={calcError}
                onCalculate={() => void handleCalculate()}
              />
            </div>
          )}

          {activeTab === 'parameters' && (
            <CostingHeaderFormCard
              sheet={sheet}
              canUpdate={canUpdate}
              isParentBlocked={isParentBlocked}
              isSaving={lifecycle.updateHeader.isPending}
              onSave={async (payload) => {
                await lifecycle.updateHeader.mutateAsync({
                  costingSheetId: sheet.id,
                  payload,
                });
              }}
            />
          )}

          {activeTab === 'materials' && (
            <CostingMaterialsSection
              sheet={sheet}
              canUpdate={canUpdate}
              isParentBlocked={isParentBlocked}
            />
          )}

          {activeTab === 'operations' && (
            <CostingOperationsSection
              sheet={sheet}
              canUpdate={canUpdate}
              isParentBlocked={isParentBlocked}
            />
          )}

          {activeTab === 'charges' && (
            <CostingChargesSection
              sheet={sheet}
              canUpdate={canUpdate}
              isParentBlocked={isParentBlocked}
            />
          )}

          {activeTab === 'breaks' && (
            <CostingQuantityBreaksSection
              sheet={sheet}
              canUpdate={canUpdate}
              isParentBlocked={isParentBlocked}
            />
          )}

          {activeTab === 'history' && (
            <CostingSnapshotHistorySection
              sheet={sheet}
              allVersions={versions}
              canUpdate={canUpdate}
              isAcknowledging={lifecycle.acknowledgeInvalidation.isPending}
              onAcknowledgeInvalidation={(invalidationId) => {
                void lifecycle.acknowledgeInvalidation.mutateAsync({
                  costingSheetId: sheet.id,
                  invalidationId,
                });
              }}
              onSelectVersion={(id) => {
                handleSelectVersion(id);
                setActiveTab('overview');
              }}
            />
          )}
        </>
      )}

      {createOpen && (
        <CreateCostingSheetModal
          key={`create-cs:${resolvedRfqItemId}`}
          open
          defaultQty={itemInfo?.quantity ?? '1.000'}
          defaultUom={itemInfo?.uom ?? 'NOS'}
          isPending={lifecycle.createSheet.isPending}
          onClose={() => setCreateOpen(false)}
          onConfirm={async (payload) => {
            const created = await lifecycle.createSheet.mutateAsync(payload);
            handleSelectVersion(created.id);
            setActiveTab('overview');
          }}
        />
      )}

      {reviseOpen && sheet && (
        <ReviseCostingSheetModal
          key={`revise-cs:${sheet.id}`}
          open
          sourceSheet={sheet}
          isPending={lifecycle.reviseSheet.isPending}
          onClose={() => setReviseOpen(false)}
          onConfirm={async (payload) => {
            const revised = await lifecycle.reviseSheet.mutateAsync({
              costingSheetId: sheet.id,
              payload,
            });
            handleSelectVersion(revised.id);
            setActiveTab('overview');
          }}
        />
      )}

      {assignOpen && sheet && (
        <AssignCostingSheetModal
          key={`assign-cs:${sheet.id}:${sheet.assignedToUserId ?? 'none'}`}
          open
          sheet={sheet}
          isPending={lifecycle.assignSheet.isPending}
          onClose={() => setAssignOpen(false)}
          onConfirm={async (assignedToUserId) => {
            await lifecycle.assignSheet.mutateAsync({
              costingSheetId: sheet.id,
              assignedToUserId,
            });
          }}
        />
      )}

      {transitionAction && sheet && (
        <CostingTransitionModal
          key={`transition-cs:${sheet.id}:${transitionAction}`}
          open
          action={transitionAction}
          sheet={sheet}
          isPending={transitionPending}
          onClose={() => setTransitionAction(null)}
          onConfirm={handleTransitionConfirm}
        />
      )}
    </div>
  );
}
