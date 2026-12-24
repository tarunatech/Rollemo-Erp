import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { QualityCalibrationPage } from '@/modules/quality/pages/QualityCalibrationPage';
import { QualityCapaPage } from '@/modules/quality/pages/QualityCapaPage';
import { QualityCertificatesPage } from '@/modules/quality/pages/QualityCertificatesPage';
import { QualityDashboardPage } from '@/modules/quality/pages/QualityDashboardPage';
import { QualityGatesPage } from '@/modules/quality/pages/QualityGatesPage';
import { QualityHandoversPage } from '@/modules/quality/pages/QualityHandoversPage';
import { QualityInspectionWorkspacePage } from '@/modules/quality/pages/QualityInspectionWorkspacePage';
import { QualityNcrDetailPage } from '@/modules/quality/pages/QualityNcrDetailPage';
import { QualityReportsPage } from '@/modules/quality/pages/QualityReportsPage';
import { QualityReworkPage } from '@/modules/quality/pages/QualityReworkPage';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockApproveMutate = vi.fn().mockResolvedValue({});
const mockRecordMeasurementsMutate = vi.fn().mockResolvedValue({});
const mockCompleteStageMutate = vi.fn().mockResolvedValue({});
const mockCreateGateMutate = vi.fn().mockResolvedValue({
  id: 'gate-new',
  gateCode: 'GATE-NEW',
  revisionNumber: 1,
});
const mockRecordCalibrationMutate = vi.fn().mockResolvedValue({});
const mockFlagEquipmentMutate = vi.fn().mockResolvedValue({});
const mockResolveImpactMutate = vi.fn().mockResolvedValue({});
const mockStartReworkMutate = vi.fn().mockResolvedValue({});
const mockCompleteReworkMutate = vi.fn().mockResolvedValue({});
const mockCompleteCapaMutate = vi.fn().mockResolvedValue({});
const mockVerifyCapaMutate = vi.fn().mockResolvedValue({});
const mockAuthorizeDispatchMutate = vi.fn().mockResolvedValue({});
const mockResolveHeldMutate = vi.fn().mockResolvedValue({});
const mockCloseNcrMutate = vi.fn().mockResolvedValue({});

vi.mock('@/modules/people/hooks/usePeople', () => ({
  useOperationalEmployeesListQuery: () => ({
    data: {
      data: [
        {
          id: 'emp-1',
          employeeCode: 'EMP-001',
          firstName: 'Ramesh',
          lastName: 'Patel',
          designation: 'CNC Setter',
          department: 'Production',
          employmentStatus: 'ACTIVE',
        },
      ],
      meta: { total: 1, page: 1, limit: 25, totalPages: 1 },
    },
    isLoading: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  }),
}));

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
            stages: [
              {
                id: 'stg-1',
                stageOrder: 1,
                stageCode: 'STG-1',
                stageName: 'CNC Rough Turn',
                isFinalStage: true,
                status: 'IN_PROGRESS',
                inputQty: '20.000',
                outputGoodQty: '0.000',
                operatorScrapQty: '0.000',
              },
            ],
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
            assignedEmployeeId: 'emp-1',
            assignedEmployeeCode: 'EMP-001',
            assignedEmployeeName: 'Ramesh Patel',
            reinspectionId: 'insp-2',
            reinspectionNumber: 'QIN-2026-000002',
            reinspectionStatus: 'PENDING',
          },
          {
            id: 'rw-open-1',
            reworkNumber: 'QRW-2026-000002',
            workOrderId: 'wo-1',
            workOrderNumber: 'WO-2026-000001',
            phaseNumber: 10,
            phaseName: 'CNC Turning',
            sourceInspectionId: 'insp-1',
            sourceInspectionNumber: 'QIN-2026-000001',
            reworkQty: '4.000',
            completedReworkQty: '0.000',
            scrapDuringReworkQty: '0.000',
            instructions: 'Polish shoulder diameter',
            status: 'OPEN',
            assignedEmployeeId: null,
            assignedEmployeeCode: null,
            assignedEmployeeName: null,
            reinspectionId: null,
            reinspectionNumber: null,
            reinspectionStatus: null,
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useQualityPlansQuery: () => ({
      data: {
        data: [
          {
            id: 'plan-1',
            planCode: 'PLAN-BORE-01',
            revisionNumber: 1,
            title: 'Bore Tolerance Plan',
            checkpointType: 'IN_PROCESS_PHASE',
            isActive: true,
            characteristics: [{ sequenceNumber: 1 }],
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityGatesQuery: () => ({ data: { data: [] }, isLoading: false, isError: false }),
    useQualityEquipmentQuery: () => ({
      data: {
        data: [
          {
            id: 'eq-cmm',
            equipmentCode: 'CMM-01',
            equipmentName: 'Bridge CMM',
            category: 'BRIDGE_CMM',
            lastCalibrationDate: '2026-01-01',
            nextDueDate: '2027-01-01',
            status: 'ACTIVE',
            isActive: true,
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityEquipmentDetailQuery: (id: string) => ({
      data: id
        ? {
            equipment: {
              id,
              equipmentCode: 'CMM-01',
              equipmentName: 'Bridge CMM',
              category: 'BRIDGE_CMM',
              accuracySpecification: '0.002 mm',
              locationDescription: 'Metrology Lab',
              status: 'ACTIVE',
              isActive: true,
            },
            calibrationHistory: [
              {
                id: 'cal-1',
                equipmentId: id,
                calibrationDate: '2026-01-01',
                nextDueDate: '2027-01-01',
                calibrationResult: 'PASS',
                certificateNumber: 'CERT-2026-01',
                performedByName: 'NABL Lab',
                agencyName: 'Zeiss Metrology',
                asFoundDeviation: '+0.001mm',
                asLeftDeviation: '0.000mm',
                remarks: 'Verified within spec',
                createdAt: '2026-01-01T10:00:00Z',
              },
            ],
            impactReviews: [],
          }
        : undefined,
      isLoading: false,
      isError: false,
    }),
    useQualityImpactReviewsQuery: () => ({
      data: [
        {
          review: {
            id: 'imp-1',
            equipmentId: 'eq-cmm',
            inspectionId: 'insp-1',
            status: 'PENDING_REVIEW',
            impactSummary: 'Gauge flagged OOT',
            resolutionNotes: null,
            createdAt: '2026-12-18T10:00:00Z',
          },
          equipmentCode: 'CMM-01',
          equipmentName: 'Bridge CMM',
          inspectionNumber: 'QIN-2026-000001',
          inspectionStatus: 'PASSED',
        },
      ],
      isLoading: false,
      isError: false,
    }),
    useQualityCapasQuery: () => ({
      data: {
        data: [
          {
            id: 'capa-open-1',
            capaNumber: 'CAPA-2026-000010',
            ncrId: 'ncr-1',
            ncrNumber: 'NCR-2026-000001',
            capaType: 'CORRECTIVE',
            title: 'Spindle Alignment',
            actionPlan: 'Re-align lathe turret',
            targetDate: '2026-12-30',
            status: 'OPEN',
            implementationNotes: null,
            effectivenessResult: null,
            verificationNotes: null,
          },
          {
            id: 'capa-ver-1',
            capaNumber: 'CAPA-2026-000011',
            ncrId: 'ncr-1',
            ncrNumber: 'NCR-2026-000001',
            capaType: 'PREVENTIVE',
            title: 'Probe Check',
            actionPlan: 'Add probe macro',
            targetDate: '2026-12-30',
            status: 'PENDING_VERIFICATION',
            implementationNotes: 'Macro deployed',
            effectivenessResult: null,
            verificationNotes: null,
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityCertificatesQuery: () => ({
      data: {
        data: [
          {
            id: 'cert-1',
            certificateNumber: 'COC-2026-000001',
            revisionNumber: 1,
            workOrderId: 'wo-1',
            inspectionId: 'insp-1',
            lotNumber: 'LOT-1',
            certifiedQty: '18.000',
            uom: 'NOS',
            status: 'ISSUED',
            issuedAt: '2026-12-18T12:00:00Z',
          },
        ],
      },
      isLoading: false,
      isError: false,
    }),
    useQualityFinishedGoodsEligibilityQuery: () => ({
      data: [
        {
          eligibility: {
            id: 'fg-1',
            workOrderId: 'wo-1',
            eligibleQty: '18.000',
            dispatchedQty: '6.000',
            status: 'ELIGIBLE',
          },
          workOrderNumber: 'WO-2026-000001',
          partNumber: 'ROL-GEAR-100',
          uom: 'NOS',
          inspectionNumber: 'QIN-2026-000001',
          certificateNumber: 'COC-2026-000001',
        },
      ],
      isLoading: false,
      isError: false,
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
      createGate: { mutateAsync: mockCreateGateMutate, isPending: false },
      createWorkOrder: { mutateAsync: vi.fn(), isPending: false },
      startStage: { mutateAsync: vi.fn(), isPending: false },
      completeStage: { mutateAsync: mockCompleteStageMutate, isPending: false },
      resolveHeldQty: { mutateAsync: mockResolveHeldMutate, isPending: false },
      recordMeasurements: { mutateAsync: mockRecordMeasurementsMutate, isPending: false },
      submitInspection: { mutateAsync: vi.fn(), isPending: false },
      approveDisposition: { mutateAsync: mockApproveMutate, isPending: false },
      startRework: { mutateAsync: mockStartReworkMutate, isPending: false },
      completeRework: { mutateAsync: mockCompleteReworkMutate, isPending: false },
      createEquipment: { mutateAsync: vi.fn(), isPending: false },
      recordCalibration: { mutateAsync: mockRecordCalibrationMutate, isPending: false },
      flagEquipmentStatus: { mutateAsync: mockFlagEquipmentMutate, isPending: false },
      resolveImpactReview: { mutateAsync: mockResolveImpactMutate, isPending: false },
      createNcr: { mutateAsync: vi.fn(), isPending: false },
      recordContainment: { mutateAsync: vi.fn(), isPending: false },
      upsertFiveWhy: { mutateAsync: vi.fn(), isPending: false },
      updateRootCause: { mutateAsync: vi.fn(), isPending: false },
      createCapa: { mutateAsync: vi.fn(), isPending: false },
      completeCapa: { mutateAsync: mockCompleteCapaMutate, isPending: false },
      verifyCapa: { mutateAsync: mockVerifyCapaMutate, isPending: false },
      closeNcr: { mutateAsync: mockCloseNcrMutate, isPending: false },
      issueCertificate: { mutateAsync: vi.fn(), isPending: false },
      authorizeDispatch: { mutateAsync: mockAuthorizeDispatchMutate, isPending: false },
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

  it('D-03: requires explicit operator good & scrap quantities in QualityHandoversPage stage completion modal', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-op',
        email: 'op@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-op', code: 'OPERATOR', name: 'Operator' }],
        permissions: ['production.orders.update', 'quality.inspections.read'],
      },
    });
    renderAt(<QualityHandoversPage />, ROUTES.QUALITY_HANDOVERS, ROUTES.QUALITY_HANDOVERS);

    const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Complete Stage...'),
    );
    expect(openBtn).toBeDefined();
    await act(async () => {
      openBtn!.click();
    });

    const goodInput = container.querySelector('input[placeholder="Enter actual good qty"]') as HTMLInputElement;
    const scrapInput = container.querySelector('input[placeholder="Enter scrap qty"]') as HTMLInputElement;
    expect(goodInput).toBeTruthy();
    expect(goodInput.value).toBe('');
    expect(scrapInput.value).toBe('0');

    const form = goodInput.closest('form')!;
    const setReactValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    await act(async () => {
      setReactValue(goodInput, '18.5');
      setReactValue(scrapInput, '0');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('requires whole integer piece quantities');
    expect(mockCompleteStageMutate).not.toHaveBeenCalled();

    await act(async () => {
      setReactValue(goodInput, '18');
      setReactValue(scrapInput, '2');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mockCompleteStageMutate).toHaveBeenCalledWith({
      workOrderId: 'wo-1',
      phaseId: 'ph-10',
      stageId: 'stg-1',
      outputGoodQty: 18,
      operatorScrapQty: 2,
      notes: null,
    });
  });

  it('D-06: creates Quality Gate via UI modal when authorized and hides action when unauthorized', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-qc',
        email: 'qc.head@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.gates.read', 'quality.gates.manage'],
      },
    });
    renderAt(<QualityGatesPage />, ROUTES.QUALITY_GATES, ROUTES.QUALITY_GATES);

    const openGateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create Quality Gate'),
    );
    expect(openGateBtn).toBeDefined();
    await act(async () => {
      openGateBtn!.click();
    });

    const codeInput = container.querySelector('input[placeholder="e.g. GATE-CMM-01"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="e.g. Final CMM Gate"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(codeInput, 'GATE-FINAL-CMM');
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(nameInput, 'Final CMM Gate');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      codeInput.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mockCreateGateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        gateCode: 'GATE-FINAL-CMM',
        gateName: 'Final CMM Gate',
        inspectionPlanId: 'plan-1',
        requiresCalibrationCheck: true,
      }),
    );
  });

  it('D-07: exposes calibration recording, certificate history, and canonical CONTAINED/REINSPECTED/CLEARED impact review outcomes', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-qc',
        email: 'qc.head@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.calibration.read', 'quality.calibration.manage', 'documents.files.read'],
      },
    });
    renderAt(<QualityCalibrationPage />, ROUTES.QUALITY_CALIBRATION, ROUTES.QUALITY_CALIBRATION);

    const historyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('History'),
    );
    expect(historyBtn).toBeDefined();
    await act(async () => {
      historyBtn!.click();
    });
    expect(container.textContent).toContain('CERT-2026-01');
    const closeHistoryBtn = container.querySelector('button[aria-label="Close modal"]') as HTMLButtonElement;
    await act(async () => {
      closeHistoryBtn.click();
    });

    const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

    for (const testCase of [
      { status: 'CONTAINED', notes: 'Batch quarantined for physical segregation' },
      { status: 'REINSPECTED', notes: 'Sample reinspected with calibrated gauge' },
      { status: 'CLEARED', notes: 'Deviation verified within guard-band and cleared' },
    ] as const) {
      const resolveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Resolve Review'),
      );
      expect(resolveBtn).toBeDefined();
      await act(async () => {
        resolveBtn!.click();
      });

      const outcomeSelect = container.querySelector('select[aria-label="Impact Review Outcome"]') as HTMLSelectElement;
      expect(Array.from(outcomeSelect.options).map((o) => o.value)).toEqual(['CONTAINED', 'REINSPECTED', 'CLEARED']);
      expect(outcomeSelect.textContent).not.toContain('No Impact');

      const notesInput = Array.from(container.querySelectorAll('input')).find((i) =>
        i.closest('div')?.textContent?.includes('Resolution Notes'),
      ) as HTMLInputElement;
      await act(async () => {
        selectSetter.call(outcomeSelect, testCase.status);
        outcomeSelect.dispatchEvent(new Event('change', { bubbles: true }));
        inputSetter.call(notesInput, testCase.notes);
        notesInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        outcomeSelect.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(mockResolveImpactMutate).toHaveBeenCalledWith({
        impactReviewId: 'imp-1',
        body: {
          status: testCase.status,
          resolutionNotes: testCase.notes,
        },
      });
    }
  });

  it('D-08A: exposes rework instructions, rejection reason code/description, and NCR severity on disposition split', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-mgr',
        email: 'mgr@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.inspections.read', 'quality.inspections.approve'],
      },
    });
    renderAt(<QualityInspectionWorkspacePage />, '/quality/inspections/insp-1', ROUTES.QUALITY_INSPECTION_DETAIL);
    const decSelect = container.querySelector('select[aria-label="Disposition Decision"]') as HTMLSelectElement;
    const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    await act(async () => {
      selectSetter.call(decSelect, 'PARTIAL_ACCEPT');
      decSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const accInput = Array.from(container.querySelectorAll('input')).find(
      (i) => i.closest('div')?.textContent?.includes('Accepted Qty'),
    ) as HTMLInputElement;
    const rewInput = Array.from(container.querySelectorAll('input')).find(
      (i) => i.closest('div')?.textContent?.includes('Rework Qty'),
    ) as HTMLInputElement;
    const rejInput = Array.from(container.querySelectorAll('input')).find(
      (i) => i.closest('div')?.textContent?.includes('Rejected / Scrap Qty'),
    ) as HTMLInputElement;
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      inputSetter.call(accInput, '15');
      accInput.dispatchEvent(new Event('input', { bubbles: true }));
      inputSetter.call(rewInput, '3');
      rewInput.dispatchEvent(new Event('input', { bubbles: true }));
      inputSetter.call(rejInput, '2');
      rejInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('Rework Instructions (Required)');
    expect(container.textContent).toContain('Rejection Reason Code (Required)');
    expect(container.textContent).toContain('NCR Severity');
  });

  it('D-08B: exposes OperationalEmployeeSelector assignment workflow for OPEN rework orders', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-pm',
        email: 'pm@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-pm', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
        permissions: ['quality.rework.manage', 'people.operational_directory.read'],
      },
    });
    renderAt(<QualityReworkPage />, ROUTES.QUALITY_REWORK, ROUTES.QUALITY_REWORK);
    expect(container.textContent).toContain('Polish shoulder diameter');
    const assignBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Assign & Start Rework'),
    );
    expect(assignBtn).toBeDefined();
    await act(async () => {
      assignBtn!.click();
    });
    expect(container.textContent).toContain('EMP-001');
    const selectEmpBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('EMP-001'),
    );
    expect(selectEmpBtn).toBeDefined();
    await act(async () => {
      selectEmpBtn!.click();
    });
    const startBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Rework Order'),
    );
    await act(async () => {
      startBtn!.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mockStartReworkMutate).toHaveBeenCalledWith({
      reworkOrderId: 'rw-open-1',
      assignedEmployeeId: 'emp-1',
    });
  });

  it('D-08C: exposes user-entered CAPA completion and EFFECTIVE / INEFFECTIVE verification outcomes', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-qc',
        email: 'qc.head@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.capa.manage'],
      },
    });
    renderAt(<QualityCapaPage />, ROUTES.QUALITY_CAPA, ROUTES.QUALITY_CAPA);
    const verifyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Verify Effectiveness...'),
    );
    expect(verifyBtn).toBeDefined();
    await act(async () => {
      verifyBtn!.click();
    });
    const effSelect = container.querySelector('select[aria-label="CAPA Effectiveness Result"]') as HTMLSelectElement;
    expect(Array.from(effSelect.options).map((o) => o.value)).toEqual(['EFFECTIVE', 'INEFFECTIVE']);
  });

  it('D-08D: exposes Dispatch Authorization workflow on Certificates / Finished Goods Eligibility page', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-qc',
        email: 'qc.head@rollamo.test',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'QUALITY_HEAD', name: 'Quality Head' }],
        permissions: ['quality.certificates.read', 'quality.certificates.issue'],
      },
    });
    renderAt(<QualityCertificatesPage />, ROUTES.QUALITY_CERTIFICATES, ROUTES.QUALITY_CERTIFICATES);
    const dispBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Authorize Dispatch'),
    );
    expect(dispBtn).toBeDefined();
    await act(async () => {
      dispBtn!.click();
    });
    const dispForm = container.querySelector('form')!;
    await act(async () => {
      dispForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mockAuthorizeDispatchMutate).toHaveBeenCalledWith({
      workOrderId: 'wo-1',
      dispatchQty: 12,
    });
  });
});
