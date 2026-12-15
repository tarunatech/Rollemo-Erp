import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '@/app/router/routes';
import { costingService } from '@/modules/costing/services/costing.service';
import type { CostingSheetDetailRecord } from '@/modules/costing/types/costing.types';
import { CustomerRelatedRecordsSection } from '@/modules/customers/components/CustomerRelatedRecordsSection';
import { customersService } from '@/modules/customers/services/customers.service';
import { QuotationCreatePage } from '@/modules/quotations/pages/QuotationCreatePage';
import { EnquiryDetailPage } from '@/modules/enquiries/pages/EnquiryDetailPage';
import { enquiriesService } from '@/modules/enquiries/services/enquiries.service';
import { RfqDownstreamSection } from '@/modules/rfqs/components/RfqDownstreamSection';
import { rfqsService } from '@/modules/rfqs/services/rfqs.service';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const ENQUIRY_ID = '22222222-2222-4222-8222-222222222222';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const ITEM_STALE_ID = '66666666-6666-4666-8666-666666666661';
const ITEM_CANCELLED_ID = '66666666-6666-4666-8666-666666666662';
const DFM_ID = '77777777-7777-4777-8777-777777777777';
const SHEET_STALE_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const QUOTATION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

const activeUser: AuthenticatedUser = {
  id: '44444444-4444-4444-8444-444444444444',
  email: 'auditor@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [{ id: 'role-1', code: 'SALES_MANAGER', name: 'Sales Manager' }],
  permissions: [
    'crm.customers.read',
    'enquiries.records.read',
    'rfqs.records.read',
    'engineering.dfm.read',
    'costing.sheets.read',
    'quotations.records.read',
    'quotations.records.create',
  ],
};

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function renderApp(ui: React.ReactNode, initialEntries: string[] = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}

describe('Phase 2N — Cross-Module Commercial Workflow Integration Regression Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: activeUser, status: 'authenticated' });
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it('links Enquiry, RFQ, and Quotation records inside CustomerRelatedRecordsSection and displays canonical RBAC keys when restricted', async () => {
    vi.spyOn(customersService, 'listRelatedEnquiries').mockResolvedValue({
      data: [
        {
          id: ENQUIRY_ID,
          enquiryNumber: 'ENQ-2026-0001',
          subject: 'Progressive Die Assembly',
          status: 'RFQ_CREATED',
          priority: 'HIGH',
          receivedAt: '2026-03-01T08:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listRelatedRfqs').mockResolvedValue({
      data: [
        {
          id: RFQ_ID,
          rfqNumber: 'RFQ-2026-0001',
          customerRfqRef: 'CUST-REF-99',
          status: 'COSTING_READY',
          rfqDate: '2026-03-02',
          submissionDeadline: '2026-03-15',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listRelatedQuotations').mockResolvedValue({
      data: [
        {
          id: QUOTATION_ID,
          quotationNumber: 'QT-2026-0001',
          revisionNumber: 1,
          displayNumber: 'QT-2026-0001 R01',
          status: 'ISSUED',
          currencyCode: 'INR',
          grandTotal: '70800.0000',
          issueDate: '2026-03-12',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    renderApp(
      <div className="space-y-6">
        <CustomerRelatedRecordsSection
          customerId={CUSTOMER_ID}
          canReadEnquiries
          canReadRfqs
          canReadQuotations
        />
        <CustomerRelatedRecordsSection
          customerId={CUSTOMER_ID}
          canReadEnquiries={false}
          canReadRfqs={false}
          canReadQuotations={false}
        />
      </div>,
    );
    await flush();

    const hrefs = Array.from(container!.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(ROUTES.enquiryDetail(ENQUIRY_ID));
    expect(hrefs).toContain(ROUTES.rfqDetail(RFQ_ID));
    expect(hrefs).toContain(ROUTES.quotationDetail(QUOTATION_ID));
    expect(container?.textContent).toContain('enquiries.records.read, rfqs.records.read');
    expect(container?.textContent).not.toContain('crm.enquiries.read');
    expect(container?.textContent).not.toContain('crm.rfqs.read');
  });

  it('blocks invalidated costing and cancelled items immediately in both RfqDownstreamSection and QuotationCreatePage', async () => {
    vi.spyOn(customersService, 'listCustomers').mockResolvedValue({
      data: [
        {
          id: CUSTOMER_ID,
          customerCode: 'CUST-001',
          name: 'Bharat Precision Forgings',
          legalName: 'Bharat Precision Forgings Pvt Ltd',
          customerType: 'ACTIVE_CUSTOMER',
          isActive: true,
        } as never,
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listContacts').mockResolvedValue([]);
    vi.spyOn(rfqsService, 'listRfqs').mockResolvedValue({
      data: [
        {
          id: RFQ_ID,
          rfqNumber: 'RFQ-2026-0001',
          status: 'FEASIBILITY_PENDING',
          customerId: CUSTOMER_ID,
        } as never,
      ],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });

    const summaryPayload = {
      rfq: {
        id: RFQ_ID,
        rfqNumber: 'RFQ-2026-0001',
        status: 'FEASIBILITY_PENDING',
        customerId: CUSTOMER_ID,
        customerName: 'Bharat Precision Forgings Pvt Ltd',
      },
      totals: {
        activeItemsCount: 1,
        dfmApprovedItemsCount: 0,
        costedItemsCount: 0,
        validApprovedCostingsCount: 0,
        staleApprovedCostingsCount: 1,
        inFlightWorkingCostingsCount: 0,
        readyForQuotation: false,
      },
      items: [
        {
          rfqItemId: ITEM_STALE_ID,
          lineNumber: 1,
          customerPartNumber: 'PART-STALE-01',
          partName: 'Reopened DFM Part',
          quantity: '1000.000',
          uom: 'NOS',
          itemStatus: 'DFM_IN_PROGRESS' as const,
          approvedCosting: {
            id: SHEET_STALE_ID,
            costingNumber: 'CST-2026-0001',
            versionNumber: 1,
            dfmReviewId: DFM_ID,
            drawingRevisionId: null,
            currencyCode: 'INR',
            recommendedSellingPricePerUnit: '45.0000',
            totalBatchSellingValue: '45000.0000',
            effectiveMarginPct: '12.5000',
            validityDays: 30,
            paymentTerms: '50% advance',
            isEngineeringValid: false,
            hasUnacknowledgedInvalidation: true,
          },
        },
        {
          rfqItemId: ITEM_CANCELLED_ID,
          lineNumber: 2,
          customerPartNumber: 'PART-CANCEL-02',
          partName: 'Dropped Bracket',
          quantity: '500.000',
          uom: 'NOS',
          itemStatus: 'CANCELLED' as const,
          approvedCosting: null,
        },
      ],
    };

    vi.spyOn(rfqsService, 'getCostingSummary').mockResolvedValue(summaryPayload);
    vi.spyOn(rfqsService, 'listLinkedQuotations').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    vi.spyOn(costingService, 'getRfqCostingSummary').mockResolvedValue(summaryPayload);
    vi.spyOn(costingService, 'getCostingSheet').mockResolvedValue({
      id: SHEET_STALE_ID,
      costingNumber: 'CST-2026-0001',
      rfqId: RFQ_ID,
      rfqItemId: ITEM_STALE_ID,
      dfmReviewId: DFM_ID,
      versionNumber: 1,
      status: 'APPROVED',
      currencyCode: 'INR',
      baseQuantity: '1000.000',
      unitOfMeasure: 'NOS',
      recommendedSellingPricePerUnit: '45.0000',
      quantityBreaks: [],
      engineeringSnapshotJson: { dfmNumber: 'DFM-2026-0001' },
      isEngineeringValid: false,
      hasUnacknowledgedInvalidation: true,
    } as unknown as CostingSheetDetailRecord);

    renderApp(
      <div className="space-y-6">
        <RfqDownstreamSection rfqId={RFQ_ID} canReadDfm={false} canReadCosting canReadQuotations />
        <Routes>
          <Route path={ROUTES.QUOTATION_CREATE} element={<QuotationCreatePage />} />
        </Routes>
      </div>,
      [`${ROUTES.QUOTATION_CREATE}?customerId=${CUSTOMER_ID}&rfqId=${RFQ_ID}`],
    );
    await flush();

    expect(container?.textContent).toContain('Stale / Invalidated');
    expect(container?.textContent).toContain('Cancelled');
    expect(container?.textContent).toContain('Blocked — Costing Stale / Invalidated');
    expect(container?.textContent).toContain('Blocked — Item Cancelled');
    const addButtons = Array.from(container!.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Add to Quotation',
    );
    expect(addButtons).toHaveLength(0);
  });

  it('surfaces an explicit RBAC notice on EnquiryDetailPage when rfqs.records.create is missing', async () => {
    useAuthStore.setState({
      user: {
        ...activeUser,
        permissions: ['crm.customers.read', 'enquiries.records.read', 'enquiries.records.update'],
      },
      status: 'authenticated',
    });

    vi.spyOn(enquiriesService, 'getEnquiry').mockResolvedValue({
      id: ENQUIRY_ID,
      enquiryNumber: 'ENQ-2026-000001',
      customerId: CUSTOMER_ID,
      contactId: null,
      source: 'DIRECT',
      status: 'IN_REVIEW',
      priority: 'MEDIUM',
      subject: 'Progressive stemping die',
      description: null,
      receivedAt: '2026-12-14T10:00:00.000Z',
      targetQuoteDate: null,
      assignedToUserId: null,
      closedAt: null,
      closedByUserId: null,
      closureReason: null,
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:42:00.000Z',
      customer: { id: CUSTOMER_ID, customerCode: 'CUST-001', name: 'Ronak Patel' },
      contact: null,
      assignedTo: null,
    } as never);

    renderApp(
      <Routes>
        <Route path={ROUTES.ENQUIRY_DETAIL} element={<EnquiryDetailPage />} />
      </Routes>,
      [ROUTES.enquiryDetail(ENQUIRY_ID)],
    );
    await flush();

    expect(container?.textContent).toContain('Convert to RFQ is hidden by RBAC permissions');
    expect(container?.textContent).toContain('rfqs.records.create');
  });
});
