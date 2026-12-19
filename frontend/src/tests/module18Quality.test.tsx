import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { QualityDashboardPage } from '@/modules/quality/pages/QualityDashboardPage';
import { QualityHandoversPage } from '@/modules/quality/pages/QualityHandoversPage';
import { QualityInspectionWorkspacePage } from '@/modules/quality/pages/QualityInspectionWorkspacePage';
import { QualityNcrDetailPage } from '@/modules/quality/pages/QualityNcrDetailPage';
import { QualityReportsPage } from '@/modules/quality/pages/QualityReportsPage';
import { QualityReworkPage } from '@/modules/quality/pages/QualityReworkPage';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockApproveMutate = vi.fn().mockResolvedValue({});
const mockRecordMeasurementsMutate = vi.fn().mockResolvedValue({});
const mockCompleteReworkMutate = vi.fn().mockResolvedValue({});
const mockResolveHeldMutate = vi.fn().mockResolvedValue({});
const mockCloseNcrMutate = vi.fn().mockResolvedValue({});

vi.mock('@/modules/quality/hooks/useQuality', async () => {
  const actual = await vi.importActual<typeof import('@/modules/quality/hooks/useQuality')>(
    '@/modules/quality/hooks/useQuality',
  );
  return {
    ...actual,
    useQualityDashboardQuery: () => ({
      data: {
        generatedAt: '2026-12-18T12:00:00Z',
        kpis: {
          pendingHandoversCount: 2,
          openInspectionsCount: 3,
          passedInspectionsCount: 14,
          failedOrPartialInspectionsCount: 2,
          firstPassYieldPct: 87.5,
          totalInspectedQty: 100,
          totalAcceptedQty: 92,
          totalReworkQty: 5,
          totalRejectedQty: 3,
          scrapRatePct: 3,
          reworkRatePct: 5,
          openNcrsCount: 1,
          overdueCapasCount: 0,
          calibrationDueOrOverdueCount: 1,
          outOfToleranceEquipmentCount: 0,
          pendingImpactReviewsCount: 0,
          issuedCertificatesCount: 6,
        },
        checkpointBreakdown: [
          { checkpointType: 'IN_PROCESS_PHASE', totalCount: 10, passedCount: 9, failedCount: 1 },
        ],
        recentInspections: [
          {
            id: 'insp-1',
            inspectionNumber: 'QIN-2026-000001',
            checkpointType: 'IN_PROCESS_PHASE',
            status: 'SUBMITTED',
            workOrderNumber: 'WO-2026-000001',
            inspectedQty: '20.000',
            acceptedQty: '0.000',
            reworkQty: '0.000',
            rejectedQty: '0.000',
            createdAt: '2026-12-18T10:00:00Z',
          },
        ],
        calibrationAlerts: [
          {
            id: 'eq-1',
            equipmentCode: 'MIC-01',
            equipmentName: 'Digital Micrometer',
            category: 'MICROMETER',
            status: 'CALIBRATION_DUE',
            nextDueDate: '2026-12-20',
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useQualityHandoversQuery: () => ({
      data: {
        data: [
          {
            id: 'ho-1',
            handoverNumber: 'QCH-2026-000001',
            workOrderId: 'wo-1',
            workOrderNumber: 'WO-2026-000001',
            partNumber: 'ROL-GEAR-100',
            partDescription: 'Spur Gear',
            uom: 'NOS',
            phaseId: 'ph-10',
            phaseNumber: 10,
            phaseCode: 'P10',
            phaseName: 'CNC Turning',
            phaseStatus: 'AWAITING_QC',
            isFinalPhase: false,
            checkpointType: 'IN_PROCESS_PHASE',
            handoverQty: '20.000',
            releasedQty: '0.000',
            reworkQty: '0.000',
            rejectedQty: '0.000',
            status: 'PENDING_QC',
            handedOverAt: '2026-12-18T10:00:00Z',
            inspectionId: 'insp-1',
            inspectionNumber: 'QIN-2026-000001',
            inspectionStatus: 'SUBMITTED',
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useQualityWorkOrdersQuery: () => ({
      data: {
        data: [
          {
            id: 'wo-1',
            workOrderNumber: 'WO-2026-000001',
            sourceType: 'MANUFACTURING',
            partNumberSnapshot: 'ROL-GEAR-100',
            partDescriptionSnapshot: 'Spur Gear',
            inspectorUserId: 'u-inspector',
          submittedByUserId: 'u-submitter',
          lotNumber: 'LOT-1',
            uom: 'NOS',
            plannedQty: '20.000',
            releasedGoodQty: '0.000',
            scrapQty: '0.000',
            reworkPendingQty: '0.000',
            status: 'IN_PROGRESS',
            createdAt: '2026-12-18T09:00:00Z',
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityWorkOrderDetailQuery: () => ({
      data: {
        workOrder: {
          id: 'wo-1',
          workOrderNumber: 'WO-2026-000001',
          partNumberSnapshot: 'ROL-GEAR-100',
          uom: 'NOS',
          plannedQty: '20.000',
        },
        phases: [
          {
            id: 'ph-10',
            phaseNumber: 10,
            phaseCode: 'P10',
            phaseName: 'CNC Turning',
            checkpointType: 'IN_PROCESS_PHASE',
            eligibleInputQty: '20.000',
            completedGoodQty: '20.000',
            operatorRejectedQty: '0.000',
            qcReleasedQty: '16.000',
            qcHeldQty: '4.000',
            qcReworkQty: '0.000',
            qcScrapQty: '0.000',
            status: 'AWAITING_QC',
            isFinalPhase: false,
            stages: [],
            handover: { id: 'ho-1', handoverNumber: 'QCH-2026-000001', handoverQty: '20.000', status: 'PENDING_QC' },
          },
          {
            id: 'ph-20',
            phaseNumber: 20,
            phaseCode: 'P20',
            phaseName: 'Final Grinding',
            checkpointType: 'FINAL_CMM',
            eligibleInputQty: '0.000',
            completedGoodQty: '0.000',
            operatorRejectedQty: '0.000',
            qcReleasedQty: '0.000',
            qcReworkQty: '0.000',
            qcScrapQty: '0.000',
            status: 'LOCKED',
            isFinalPhase: true,
            stages: [],
            handover: null,
          },
        ],
        inspections: [],
        finishedGoodsEligibility: [],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityReworkOrdersQuery: () => ({
      data: {
        data: [
          {
            id: 'rw-1',
            reworkNumber: 'QRW-2026-000001',
            workOrderId: 'wo-1',
            workOrderNumber: 'WO-2026-000001',
            phaseNumber: 10,
            phaseName: 'CNC Turning',
            sourceInspectionId: 'insp-1',
            sourceInspectionNumber: 'QIN-2026-000001',
            reworkQty: '20.000',
            completedReworkQty: '12.000',
            scrapDuringReworkQty: '3.000',
            instructions: 'Re-machine bore',
            status: 'IN_PROGRESS',
            reinspectionId: 'insp-2',
            reinspectionNumber: 'QIN-2026-000002',
            reinspectionStatus: 'PENDING',
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useQualityGatesQuery: () => ({ data: { data: [] }, isLoading: false, isError: false }),
    useQualityEquipmentQuery: () => ({
      data: {
        data: [
          {
            id: 'eq-cmm',
            equipmentCode: 'CMM-01',
            equipmentName: 'Bridge CMM',
            status: 'ACTIVE',
          },
        ],
      },
      isLoading: false,
    }),
    useQualityInspectionDetailQuery: () => ({
      data: {
        inspection: {
          id: 'insp-1',
          inspectionNumber: 'QIN-2026-000001',
          checkpointType: 'IN_PROCESS_PHASE',
          status: 'SUBMITTED',
          autoEvaluationResult: 'PASS',
          inspectedQty: '20.000',
          acceptedQty: '0.000',
          reworkQty: '0.000',
          rejectedQty: '0.000',
          shiftCodeSnapshot: 'MORNING',
          shiftProductionDate: '2026-12-18',
          inspectorUserId: 'u-inspector',
          submittedByUserId: 'u-submitter',
          lotNumber: 'LOT-1',
          characteristicsSnapshotJson: [
            {
              sequenceNumber: 1,
              characteristicName: 'Bore Diameter',
              specificationText: null,
              dataType: 'NUMERIC',
              criticality: 'CRITICAL',
              nominalValue: '25.00',
              lowerLimit: '24.98',
              upperLimit: '25.02',
              uom: 'mm',
              requiredSampleCount: 1,
              measurementMethod: 'CMM',
            },
          ],
        },
        workOrder: { workOrderNumber: 'WO-2026-000001', uom: 'NOS' },
        phase: { id: 'ph-10', phaseNumber: 10, phaseCode: 'P10', phaseName: 'CNC Turning', isFinalPhase: false },
        measurements: [
          {
            id: 'm-1',
            characteristicSequence: 1,
            characteristicName: 'Bore Diameter',
            criticality: 'CRITICAL',
            dataType: 'NUMERIC',
            sampleIndex: 1,
            measuredNumericValue: '25.0000',
            isWithinTolerance: true,
            measuredByUserId: 'u-measurer',
          },
        ],
        disposition: null,
        reworkOrders: [],
        ncrs: [],
        certificates: [],
        evaluation: {
          autoEvaluationResult: 'PASS',
          missingMandatoryMeasurements: false,
          totalRequiredSamples: 1,
          totalRecordedSamples: 1,
          totalFailedSamples: 0,
          hasCriticalFailure: false,
          characteristics: [],
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useQualityNcrDetailQuery: () => ({
      data: {
        ncr: {
          id: 'ncr-1',
          ncrNumber: 'NCR-2026-000001',
          title: 'Bore Diameter Drift',
          description: 'Exceeded upper limit by 0.05mm',
          severity: 'HIGH',
          status: 'CAPA_IN_PROGRESS',
          checkpointType: 'IN_PROCESS_PHASE',
          affectedQty: '3.000',
          containmentAction: 'Quarantined lot',
          fishboneCategory: 'MACHINE',
          rootCauseSummary: 'Insert wear',
          dispositionNotes: null,
          raisedAt: '2026-12-18T11:00:00Z',
          closedAt: null,
        },
        fiveWhySteps: [
          { id: 'w-1', whyLevel: 1, questionPrompt: 'Why drift?', answerText: 'Worn tool', evidenceNotes: null },
        ],
        capas: [
          {
            id: 'c-1',
            capaNumber: 'CAPA-2026-000001',
            ncrId: 'ncr-1',
            capaType: 'CORRECTIVE',
            title: 'Tool change counter',
            actionPlan: 'Replace insert every 200 parts',
            targetDate: '2026-12-31',
            status: 'VERIFIED_EFFECTIVE',
            implementationNotes: 'Done',
            effectivenessResult: 'EFFECTIVE',
            verificationNotes: 'Verified',
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useVendorQualityScorecardsQuery: () => ({
      data: [
        {
          vendorId: 'v-1',
          vendorCode: 'VND-00001',
          vendorName: 'Apex Foundry',
          totalInspections: 5,
          passedInspections: 4,
          failedOrPartialInspections: 1,
          totalInspectedQty: '100.000',
          totalRejectedQty: '4.000',
          rejectionRatePct: 4,
          openNcrsCount: 1,
          totalNcrsCount: 1,
          lastRejectionAt: '2026-12-18T10:00:00Z',
        },
      ],
      isLoading: false,
      isError: false,
    }),
    useQualityMutations: () => ({
      createPlan: { mutateAsync: vi.fn(), isPending: false },
      createGate: { mutateAsync: vi.fn(), isPending: false },
      createWorkOrder: { mutateAsync: vi.fn(), isPending: false },
      startStage: { mutateAsync: vi.fn(), isPending: false },
      completeStage: { mutateAsync: vi.fn(), isPending: false },
      resolveHeldQty: { mutateAsync: mockResolveHeldMutate, isPending: false },
      recordMeasurements: { mutateAsync: mockRecordMeasurementsMutate, isPending: false },
      submitInspection: { mutateAsync: vi.fn(), isPending: false },
      approveDisposition: { mutateAsync: mockApproveMutate, isPending: false },
      completeRework: { mutateAsync: mockCompleteReworkMutate, isPending: false },
      createEquipment: { mutateAsync: vi.fn(), isPending: false },
      recordCalibration: { mutateAsync: vi.fn(), isPending: false },
      flagEquipmentStatus: { mutateAsync: vi.fn(), isPending: false },
      resolveImpactReview: { mutateAsync: vi.fn(), isPending: false },
      createNcr: { mutateAsync: vi.fn(), isPending: false },
      recordContainment: { mutateAsync: vi.fn(), isPending: false },
      upsertFiveWhy: { mutateAsync: vi.fn(), isPending: false },
      updateRootCause: { mutateAsync: vi.fn(), isPending: false },
      createCapa: { mutateAsync: vi.fn(), isPending: false },
      completeCapa: { mutateAsync: vi.fn(), isPending: false },
      verifyCapa: { mutateAsync: vi.fn(), isPending: false },
      closeNcr: { mutateAsync: mockCloseNcrMutate, isPending: false },
      issueCertificate: { mutateAsync: vi.fn(), isPending: false },
    }),
  };
});

describe('Module 18 Quality Management Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        id: 'u-qc',
        email: 'qc.head@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: [
          'quality.dashboard.read',
          'quality.inspections.read',
          'quality.inspections.create',
          'quality.inspections.approve',
          'quality.gates.read',
          'quality.ncr.read',
          'quality.ncr.close',
          'quality.capa.manage',
          'quality.calibration.read',
          'quality.certificates.read',
          'quality.reports.read',
        ],
      },
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  function renderAt(element: React.ReactElement, initialPath: string, routePattern: string) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path={routePattern} element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it('registers Quality Control top-level navigation item in Production group', () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'quality');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.QUALITY);
    expect(navItem?.group).toBe('Production');
  });

  it('renders Quality Dashboard KPIs, calibration alerts, and recent inspections', () => {
    renderAt(<QualityDashboardPage />, ROUTES.QUALITY, ROUTES.QUALITY);
    expect(container.textContent).toContain('Quality Management & Phase Gates');
    expect(container.textContent).toContain('87.5%');
    expect(container.textContent).toContain('QIN-2026-000001');
    expect(container.textContent).toContain('MIC-01');
  });

  it('renders Phase Handover Queue & visual Phase 10 -> Phase 20 LOCKED progression and held qty release', async () => {
    renderAt(<QualityHandoversPage />, ROUTES.QUALITY_HANDOVERS, ROUTES.QUALITY_HANDOVERS);
    expect(container.textContent).toContain('QCH-2026-000001');
    expect(container.textContent).toContain('Phase 10: CNC Turning');
    expect(container.textContent).toContain('Phase 20: Final Grinding');
    expect(container.textContent).toContain('Blocked: Previous phase has not passed Quality Control yet.');
    expect(container.textContent).toContain('Held Qty Pending Release: 4.000 NOS');

    const resolveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Resolve Held Qty'),
    );
    expect(resolveBtn).toBeDefined();
    await act(async () => {
      resolveBtn!.click();
    });
    expect(mockResolveHeldMutate).toHaveBeenCalledWith({
      workOrderId: 'wo-1',
      phaseId: 'ph-10',
      resolutionType: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
      resolvedQty: 4,
      reason: 'Release accepted rework batch without mutating active downstream phase',
    });
  });

  it('renders Inspection Workspace and submits disposition approval for Quality Approver', async () => {
    renderAt(<QualityInspectionWorkspacePage />, '/quality/inspections/insp-1', ROUTES.QUALITY_INSPECTION_DETAIL);
    expect(container.textContent).toContain('QIN-2026-000001');
    expect(container.textContent).toContain('Bore Diameter');

    const approveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve Disposition'),
    );
    expect(approveBtn).toBeDefined();
    await act(async () => {
      approveBtn!.click();
    });
    expect(mockApproveMutate).toHaveBeenCalledTimes(1);
  });

  it('hides disposition approval controls for read-only Operator without approve permission', () => {
    useAuthStore.setState({
      user: {
        id: 'u-op',
        email: 'op@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-op', code: 'OPERATOR', name: 'Operator' }],
        permissions: ['quality.dashboard.read', 'quality.inspections.read'],
      },
    });
    renderAt(<QualityInspectionWorkspacePage />, '/quality/inspections/insp-1', ROUTES.QUALITY_INSPECTION_DETAIL);
    const approveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve Disposition'),
    );
    expect(approveBtn).toBeUndefined();
  });

  it('renders NCR Detail with 5-Why, Fishbone, CAPA, and Close NCR trigger', async () => {
    renderAt(<QualityNcrDetailPage />, '/quality/ncrs/ncr-1', ROUTES.QUALITY_NCR_DETAIL);
    expect(container.textContent).toContain('NCR-2026-000001');
    expect(container.textContent).toContain('CAPA-2026-000001');

    const closeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Close NCR'),
    );
    expect(closeBtn).toBeDefined();
    await act(async () => {
      closeBtn!.click();
    });
    expect(mockCloseNcrMutate).toHaveBeenCalledWith({ ncrId: 'ncr-1' });
  });

  it('renders Vendor Quality Scorecard and checkpoint breakdown in QualityReportsPage', () => {
    renderAt(<QualityReportsPage />, ROUTES.QUALITY_REPORTS, ROUTES.QUALITY_REPORTS);
    expect(container.textContent).toContain('Apex Foundry');
    expect(container.textContent).toContain('VND-00001');
    expect(container.textContent).toContain('4.000');
  });

  it('blocks disposition approval UI when logged-in user recorded measurements (Segregation of Duties)', () => {
    useAuthStore.setState({
      user: {
        id: 'u-measurer',
        email: 'measurer@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.inspections.read', 'quality.inspections.approve'],
      },
    });
    renderAt(<QualityInspectionWorkspacePage />, '/quality/inspections/insp-1', ROUTES.QUALITY_INSPECTION_DETAIL);
    expect(container.textContent).toContain('Segregation of Duties Blocked');
    const approveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve Disposition'),
    );
    expect(approveBtn).toBeUndefined();
  });

  it('renders partial rework batch controls with outstanding balance in QualityReworkPage', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-pm',
        email: 'pm@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-pm', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
        permissions: ['quality.rework.manage'],
      },
    });
    renderAt(<QualityReworkPage />, ROUTES.QUALITY_REWORK, ROUTES.QUALITY_REWORK);
    expect(container.textContent).toContain('QRW-2026-000001');
    expect(container.textContent).toContain('5.000');

    const batchBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Complete Rework Batch'),
    );
    expect(batchBtn).toBeDefined();
    await act(async () => {
      batchBtn!.click();
    });
    expect(mockCompleteReworkMutate).toHaveBeenCalledWith({
      reworkOrderId: 'rw-1',
      completedReworkQty: 5,
      scrapDuringReworkQty: 0,
      notes: 'Rework batch completed; opening child reinspection',
    });
  });
});
