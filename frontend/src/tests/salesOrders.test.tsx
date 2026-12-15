import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { CustomerRelatedRecordsSection } from '@/modules/customers/components/CustomerRelatedRecordsSection';
import { customersService } from '@/modules/customers/services/customers.service';
import { QuotationWorkspacePage } from '@/modules/quotations/pages/QuotationWorkspacePage';
import { quotationsService } from '@/modules/quotations/services/quotations.service';
import type {
  QuotationDetailRecord,
  QuotationListItemRecord,
} from '@/modules/quotations/types/quotations.types';
import { SalesOrderCreatePage } from '@/modules/sales-orders/pages/SalesOrderCreatePage';
import { SalesOrdersRegisterPage } from '@/modules/sales-orders/pages/SalesOrdersRegisterPage';
import { SalesOrderWorkspacePage } from '@/modules/sales-orders/pages/SalesOrderWorkspacePage';
import { salesOrdersService } from '@/modules/sales-orders/services/salesOrders.service';
import type {
  SalesOrderAmendmentRecord,
  SalesOrderDeliveryScheduleRecord,
  SalesOrderDetailRecord,
  SalesOrderDocumentRecord,
  SalesOrderListItemRecord,
} from '@/modules/sales-orders/types/salesOrders.types';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const RFQ_ID = '55555555-5555-4555-8555-555555555555';
const RFQ_ITEM_1_ID = '66666666-6666-4666-8666-666666666661';
const DFM_ID = '77777777-7777-4777-8777-777777777777';
const SHEET_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const BREAK_1_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const QUOTATION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const QUOTATION_ITEM_1_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const QUOTATION_CHARGE_1_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const SO_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
const SO_2_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff2';
const SO_ITEM_1_ID = '12121212-1212-4212-8212-121212121211';
const DOC_ID = '13131313-1313-4313-8313-131313131311';
const PO_DOC_ID = '14141414-1414-4414-8414-141414141411';
const AMEND_ID = '15151515-1515-4515-8515-151515151511';
const CALC_HASH = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function buildUser(permissions: string[], userId = USER_ID): AuthenticatedUser {
  return {
    id: userId,
    email: 'commercial@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-1', code: 'SALES_MANAGER', name: 'Sales Manager' }],
    permissions,
  };
}

const ALL_SO_PERMS = [
  'sales_orders.records.read',
  'sales_orders.records.create',
  'sales_orders.records.update',
  'sales_orders.records.submit',
  'sales_orders.records.approve',
  'sales_orders.records.confirm',
  'sales_orders.records.hold',
  'sales_orders.records.cancel',
  'sales_orders.records.amend',
  'sales_orders.delivery_schedules.read',
  'sales_orders.delivery_schedules.manage',
  'sales_orders.documents.read',
  'sales_orders.documents.upload',
  'sales_orders.documents.delete',
  'quotations.records.read',
  'crm.customers.read',
];

const acceptedQuoteListItem: QuotationListItemRecord = {
  id: QUOTATION_ID,
  quotationNumber: 'QT-2026-0001',
  revisionNumber: 1,
  displayNumber: 'QT-2026-0001 R01',
  status: 'ACCEPTED',
  customerId: CUSTOMER_ID,
  customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
  primaryRfqId: RFQ_ID,
  currencyCode: 'INR',
  taxRegime: 'GST',
  taxableSubtotal: '60000.0000',
  taxTotal: '10800.0000',
  grandTotal: '70800.0000',
  issueDate: '2026-03-12',
  validUntil: '2026-04-11',
  createdBy: USER_ID,
  createdAt: '2026-03-10T08:00:00.000Z',
  updatedAt: '2026-03-12T10:00:00.000Z',
};

function createAcceptedQuotationDetail(
  overrides: Partial<QuotationDetailRecord['header']> = {},
  hasOfficialPdf = true,
): QuotationDetailRecord {
  return {
    header: {
      id: QUOTATION_ID,
      organizationId: 'org-1',
      customerId: CUSTOMER_ID,
      contactId: CONTACT_ID,
      primaryRfqId: RFQ_ID,
      quotationNumber: 'QT-2026-0001',
      revisionNumber: 1,
      displayNumber: 'QT-2026-0001 R01',
      supersedesQuotationId: null,
      status: overrides.status ?? 'ACCEPTED',
      customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
      customerGstinSnapshot: '27AABCU9603R1ZM',
      customerStateSnapshot: 'Maharashtra',
      customerCountrySnapshot: 'India',
      billingAddressSnapshot: {
        addressLine: 'Plot 12 MIDC Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '410501',
      },
      shippingAddressSnapshot: {
        addressLine: 'Unit 2 MIDC Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '410501',
      },
      contactNameSnapshot: 'Ananya Kulkarni',
      contactEmailSnapshot: 'ananya@bharatforgings.in',
      contactPhoneSnapshot: '+91-9820012345',
      issuerLegalNameSnapshot: 'Rollamo Engineering Pvt Ltd',
      issuerGstinSnapshot: '27AAACR5055K1Z8',
      issuerStateSnapshot: 'Maharashtra',
      issuerCountrySnapshot: 'India',
      issuerAddressSnapshot: null,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      issueDate: '2026-03-12',
      validityDays: 30,
      validUntil: '2026-04-11',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Maharashtra',
      headerDiscountType: 'NONE',
      headerDiscountValue: '0.0000',
      roundingStep: '1.0000',
      linesSubtotal: '45000.0000',
      oneTimeToolingSubtotal: '15000.0000',
      oneTimeChargesSubtotal: '0.0000',
      discountTotal: '0.0000',
      taxableSubtotal: '60000.0000',
      cgstTotal: '5400.0000',
      sgstTotal: '5400.0000',
      igstTotal: '0.0000',
      taxTotal: '10800.0000',
      roundingAdjustment: '0.0000',
      grandTotal: '70800.0000',
      calculationHash: CALC_HASH,
      calculatedAt: '2026-03-10T09:00:00.000Z',
      calculatedBy: USER_ID,
      createdBy: USER_ID,
      updatedBy: USER_ID,
      submittedBy: USER_ID,
      submittedAt: '2026-03-10T10:00:00.000Z',
      approvedBy: OTHER_USER_ID,
      approvedAt: '2026-03-11T10:00:00.000Z',
      approvalNotes: null,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      issuedBy: USER_ID,
      issuedAt: '2026-03-12T10:00:00.000Z',
      sentBy: USER_ID,
      sentAt: '2026-03-12T11:00:00.000Z',
      sentRecipientEmail: 'ananya@bharatforgings.in',
      sentRemarks: null,
      acceptedBy: USER_ID,
      acceptedAt: '2026-03-13T09:00:00.000Z',
      customerPoReference: 'PO/BPF/2026-011',
      customerAcceptanceDate: '2026-03-13',
      acceptanceRemarks: 'Accepted with formal PO',
      cancelledBy: null,
      cancelledAt: null,
      cancellationReason: null,
      expiredAt: null,
      supersededBy: null,
      supersededAt: null,
      revisionReason: null,
      internalNotes: 'Ready for order conversion',
      createdAt: '2026-03-10T08:00:00.000Z',
      updatedAt: '2026-03-13T09:00:00.000Z',
      ...overrides,
    },
    items: [
      {
        id: QUOTATION_ITEM_1_ID,
        quotationId: QUOTATION_ID,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_1_ID,
        costingSheetId: SHEET_ID,
        costingQuantityBreakId: BREAK_1_ID,
        dfmReviewId: DFM_ID,
        drawingRevisionId: null,
        lineNumber: 1,
        customerPartNumber: 'PART-ST-101',
        partName: 'Precision Machined Flange',
        frozenDescription: 'Aluminium 6061 CNC Flange',
        drawingReference: 'DRG-ST-101',
        drawingRevisionCode: 'REV-A',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-0001',
        sourceCostingNumber: 'CST-2026-0001',
        sourceCostingVersion: 1,
        sourceReferenceQty: '100.000',
        sourceCalculationHash: CALC_HASH,
        sourceFormulaVersion: '1.0.0',
        sourceEngineVersion: '1.0.0',
        sourceApprovedBy: OTHER_USER_ID,
        sourceApprovedAt: '2026-03-08T12:00:00.000Z',
        quotedQuantity: '100.000',
        unitSellingPrice: '450.0000',
        lineDiscountPct: '0.0000',
        oneTimeToolingAmount: '15000.0000',
        oneTimeChargesAmount: '0.0000',
        hsnSacCode: '7616',
        gstRatePct: '18.0000',
        taxableAmount: '45000.0000',
        taxAmount: '8100.0000',
        lineTotal: '53100.0000',
        commercialNotes: 'MOQ 100 NOS',
        createdAt: '2026-03-10T08:00:00.000Z',
        updatedAt: '2026-03-10T09:00:00.000Z',
        charges: [
          {
            id: QUOTATION_CHARGE_1_ID,
            quotationId: QUOTATION_ID,
            quotationItemId: QUOTATION_ITEM_1_ID,
            chargeOrder: 1,
            chargeCategory: 'TOOLING',
            description: 'Die & Fixture Development',
            amount: '15000.0000',
            hsnSacCode: '8480',
            taxTreatment: 'TAXABLE',
            gstRatePct: '18.0000',
            discountEligible: false,
            allocatedHeaderDiscount: '0.0000',
            taxableAmount: '15000.0000',
            cgstAmount: '1350.0000',
            sgstAmount: '1350.0000',
            igstAmount: '0.0000',
            taxAmount: '2700.0000',
            chargeTotal: '17700.0000',
            createdAt: '2026-03-10T08:00:00.000Z',
          },
        ],
      },
    ],
    terms: [
      {
        id: 'qt-term-1',
        quotationId: QUOTATION_ID,
        clauseOrder: 1,
        category: 'PAYMENT',
        title: 'Payment Terms',
        body: '50% advance, 50% before dispatch.',
        createdAt: '2026-03-10T08:00:00.000Z',
        updatedAt: '2026-03-10T08:00:00.000Z',
      },
    ],
    statusHistory: [],
    documents: hasOfficialPdf
      ? [
          {
            id: 'qd-1',
            quotationId: QUOTATION_ID,
            documentId: DOC_ID,
            documentKind: 'QUOTATION_PDF',
            revisionNumber: 1,
            generatedAt: '2026-03-12T10:00:00.000Z',
            generatedBy: USER_ID,
            isOfficialIssuedCopy: true,
            createdAt: '2026-03-12T10:00:00.000Z',
            fileName: 'QT-2026-0001_R01.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: 24576,
            sha256Checksum: CALC_HASH,
          },
        ]
      : [],
    revisions: [],
  };
}

const baseSoListItem: SalesOrderListItemRecord = {
  id: SO_ID,
  organizationId: 'org-1',
  customerId: CUSTOMER_ID,
  quotationId: QUOTATION_ID,
  salesOrderNumber: 'SO-2026-0001',
  currentRevisionNumber: 1,
  displayNumber: 'SO-2026-0001 R01',
  status: 'DRAFT',
  customerPoNumber: 'PO/BPF/2026-011',
  customerPoDate: '2026-03-13',
  customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
  quotationDisplayNumberSnapshot: 'QT-2026-0001 R01',
  currencyCode: 'INR',
  grandTotal: '38940.0000',
  orderDate: '2026-03-14',
  requestedDeliveryDate: '2026-04-10',
  committedDeliveryDate: '2026-04-12',
  createdAt: '2026-03-14T08:00:00.000Z',
  updatedAt: '2026-03-14T09:00:00.000Z',
};

function createSalesOrderDetail(
  overrides: Partial<SalesOrderDetailRecord['header']> = {},
  extras: {
    documents?: SalesOrderDocumentRecord[];
    amendments?: SalesOrderAmendmentRecord[];
    schedules?: SalesOrderDeliveryScheduleRecord[];
    orderedQuantity?: string;
    fulfilledQuantity?: string;
  } = {},
): SalesOrderDetailRecord {
  const status = overrides.status ?? 'DRAFT';
  const orderedQty = extras.orderedQuantity ?? '40.000';
  const fulfilledQty = extras.fulfilledQuantity ?? '0.000';
  const schedules = extras.schedules ?? [];

  return {
    header: {
      id: SO_ID,
      organizationId: 'org-1',
      customerId: CUSTOMER_ID,
      contactId: CONTACT_ID,
      quotationId: QUOTATION_ID,
      primaryRfqId: RFQ_ID,
      salesOrderNumber: 'SO-2026-0001',
      currentRevisionNumber: 1,
      displayNumber: 'SO-2026-0001 R01',
      status,
      preHoldStatus: null,
      customerPoNumber: 'PO/BPF/2026-011',
      customerPoDate: '2026-03-13',
      customerReference: 'REF-LOT-1',
      customerInstructions: 'Pack in VCI rust-free bags',
      commercialReference: 'COM-2026-01',
      orderDate: '2026-03-14',
      requestedDeliveryDate: '2026-04-10',
      committedDeliveryDate: '2026-04-12',
      quotationNumberSnapshot: 'QT-2026-0001',
      quotationRevisionSnapshot: 1,
      quotationDisplayNumberSnapshot: 'QT-2026-0001 R01',
      quotationCalculationHashSnapshot: CALC_HASH,
      customerNameSnapshot: 'Bharat Precision Forgings Pvt Ltd',
      customerGstinSnapshot: '27AABCU9603R1ZM',
      customerStateSnapshot: 'Maharashtra',
      customerCountrySnapshot: 'India',
      billingAddressSnapshot: {
        addressLine: 'Plot 12 MIDC Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '410501',
      },
      shippingAddressSnapshot: {
        addressLine: 'Unit 2 MIDC Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '410501',
      },
      contactNameSnapshot: 'Ananya Kulkarni',
      contactEmailSnapshot: 'ananya@bharatforgings.in',
      contactPhoneSnapshot: '+91-9820012345',
      issuerLegalNameSnapshot: 'Rollamo Engineering Pvt Ltd',
      issuerGstinSnapshot: '27AAACR5055K1Z8',
      issuerStateSnapshot: 'Maharashtra',
      issuerCountrySnapshot: 'India',
      issuerAddressSnapshot: null,
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      taxRegime: 'GST',
      gstSupplyType: 'INTRA_STATE',
      placeOfSupplyState: 'Maharashtra',
      headerDiscountType: 'NONE',
      headerDiscountValue: '0.0000',
      roundingStep: '1.0000',
      paymentTermsSnapshot: '50% advance, 50% before dispatch.',
      deliveryTermsSnapshot: 'Ex-Works Pune',
      linesSubtotal: '18000.0000',
      oneTimeToolingSubtotal: '15000.0000',
      oneTimeChargesSubtotal: '0.0000',
      discountTotal: '0.0000',
      taxableSubtotal: '33000.0000',
      cgstTotal: '2970.0000',
      sgstTotal: '2970.0000',
      igstTotal: '0.0000',
      taxTotal: '5940.0000',
      roundingAdjustment: '0.0000',
      grandTotal: '38940.0000',
      calculationHash: CALC_HASH,
      createdBy: USER_ID,
      updatedBy: USER_ID,
      submittedBy: status === 'DRAFT' ? null : USER_ID,
      submittedAt: status === 'DRAFT' ? null : '2026-03-14T10:00:00.000Z',
      approvedBy:
        status === 'CONFIRMED' || status === 'ON_HOLD' || status === 'COMPLETED'
          ? OTHER_USER_ID
          : (overrides.approvedBy ?? null),
      approvedAt:
        status === 'CONFIRMED' || status === 'ON_HOLD' || status === 'COMPLETED'
          ? '2026-03-14T11:00:00.000Z'
          : (overrides.approvedAt ?? null),
      approvalNotes: null,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      confirmedBy: status === 'CONFIRMED' || status === 'ON_HOLD' ? USER_ID : null,
      confirmedAt:
        status === 'CONFIRMED' || status === 'ON_HOLD' ? '2026-03-14T12:00:00.000Z' : null,
      holdBy: status === 'ON_HOLD' ? USER_ID : null,
      holdAt: status === 'ON_HOLD' ? '2026-03-15T09:00:00.000Z' : null,
      holdReason: status === 'ON_HOLD' ? 'Drawing rev update pending' : null,
      cancelledBy: null,
      cancelledAt: null,
      cancellationReason: null,
      completedAt: null,
      internalNotes: 'Initial split lot order',
      createdAt: '2026-03-14T08:00:00.000Z',
      updatedAt: '2026-03-14T09:00:00.000Z',
      ...overrides,
    },
    items: [
      {
        id: SO_ITEM_1_ID,
        salesOrderId: SO_ID,
        quotationId: QUOTATION_ID,
        quotationItemId: QUOTATION_ITEM_1_ID,
        rfqId: RFQ_ID,
        rfqItemId: RFQ_ITEM_1_ID,
        costingSheetId: SHEET_ID,
        costingQuantityBreakId: BREAK_1_ID,
        dfmReviewId: DFM_ID,
        drawingRevisionId: null,
        lineNumber: 1,
        customerPartNumber: 'PART-ST-101',
        partName: 'Precision Machined Flange',
        frozenDescription: 'Aluminium 6061 CNC Flange',
        drawingReference: 'DRG-ST-101',
        drawingRevisionCode: 'REV-A',
        uom: 'NOS',
        dfmNumber: 'DFM-2026-0001',
        sourceCostingNumber: 'CST-2026-0001',
        sourceCostingVersion: 1,
        sourceQuotationQty: '100.000',
        orderedQuantity: orderedQty,
        fulfilledQuantity: fulfilledQty,
        unitSellingPrice: '450.0000',
        lineDiscountPct: '0.0000',
        oneTimeToolingAmount: '15000.0000',
        oneTimeChargesAmount: '0.0000',
        allocatedHeaderDiscount: '0.0000',
        hsnSacCode: '7616',
        taxTreatment: 'TAXABLE',
        gstRatePct: '18.0000',
        taxableAmount: '18000.0000',
        cgstAmount: '1620.0000',
        sgstAmount: '1620.0000',
        igstAmount: '0.0000',
        taxAmount: '3240.0000',
        lineTotal: '21240.0000',
        deliveryCommitmentDate: '2026-04-12',
        deliveryCommitmentRef: 'LOT-A',
        commercialNotes: 'Lot 1 delivery',
        createdAt: '2026-03-14T08:00:00.000Z',
        updatedAt: '2026-03-14T09:00:00.000Z',
        charges: [
          {
            id: 'soic-1',
            salesOrderId: SO_ID,
            salesOrderItemId: SO_ITEM_1_ID,
            quotationItemChargeId: QUOTATION_CHARGE_1_ID,
            chargeOrder: 1,
            chargeCategory: 'TOOLING',
            description: 'Die & Fixture Development',
            amount: '15000.0000',
            hsnSacCode: '8480',
            taxTreatment: 'TAXABLE',
            gstRatePct: '18.0000',
            discountEligible: false,
            allocatedHeaderDiscount: '0.0000',
            taxableAmount: '15000.0000',
            cgstAmount: '1350.0000',
            sgstAmount: '1350.0000',
            igstAmount: '0.0000',
            taxAmount: '2700.0000',
            chargeTotal: '17700.0000',
            createdAt: '2026-03-14T08:00:00.000Z',
          },
        ],
        deliverySchedules: schedules,
      },
    ],
    deliverySchedules: schedules,
    terms: [
      {
        id: 'sot-1',
        salesOrderId: SO_ID,
        clauseOrder: 1,
        category: 'PAYMENT',
        title: 'Payment Terms',
        body: '50% advance, 50% before dispatch.',
        createdAt: '2026-03-14T08:00:00.000Z',
        updatedAt: '2026-03-14T08:00:00.000Z',
      },
    ],
    amendments: extras.amendments ?? [],
    revisions:
      status === 'CONFIRMED' || status === 'ON_HOLD'
        ? [
            {
              id: 'sor-1',
              salesOrderId: SO_ID,
              revisionNumber: 1,
              amendmentId: null,
              reason: 'Initial confirmed baseline',
              requestedBy: USER_ID,
              approvedBy: OTHER_USER_ID,
              calculationHash: CALC_HASH,
              grandTotal: '38940.0000',
              headerSnapshotJson: { salesOrderNumber: 'SO-2026-0001' },
              itemsSnapshotJson: [{ lineNumber: 1, orderedQuantity: orderedQty }],
              schedulesSnapshotJson: [],
              termsSnapshotJson: [],
              createdAt: '2026-03-14T12:00:00.000Z',
            },
          ]
        : [],
    statusHistory: [
      {
        id: 'sosh-1',
        salesOrderId: SO_ID,
        fromStatus: null,
        toStatus: 'DRAFT',
        actorUserId: USER_ID,
        reason: 'Created from QT-2026-0001 R01',
        remarks: null,
        calculationHash: CALC_HASH,
        metadataJson: null,
        createdAt: '2026-03-14T08:00:00.000Z',
      },
    ],
    documents: extras.documents ?? [
      {
        id: 'sod-po-1',
        salesOrderId: SO_ID,
        documentId: PO_DOC_ID,
        documentKind: 'CUSTOMER_PO',
        revisionNumber: 1,
        uploadedAt: '2026-03-14T08:30:00.000Z',
        uploadedBy: USER_ID,
        isOfficialConfirmation: false,
        remarks: 'Signed PO scan',
        createdAt: '2026-03-14T08:30:00.000Z',
        fileName: 'PO_BPF_2026_011.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 18432,
        sha256Checksum: CALC_HASH,
        isActive: true,
      },
    ],
  };
}

let container: HTMLDivElement;
let root: Root;

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

async function flushPromises(rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

let renderSeq = 0;

async function renderApp(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const qc = createTestQueryClient();
  renderSeq += 1;
  await act(async () => {
    root.render(
      <QueryClientProvider key={renderSeq} client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flushPromises();
}

function setNativeInputValue(input: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Sales Order Management Frontend (Phase 2Q)', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_SO_PERMS),
    });
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Sales Orders in navigation and protects routes via RBAC', async () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'sales-orders');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.SALES_ORDERS);
    expect(navItem?.permission).toBe('sales_orders.records.read');

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['crm.customers.read']),
    });

    await renderApp(
      <Routes>
        <Route path={ROUTES.HOME} element={<div>Home Unauthorized Fallback</div>} />
        <Route element={<ProtectedRoute requiredPermission="sales_orders.records.read" />}>
          <Route path={ROUTES.SALES_ORDERS} element={<div>Sales Orders Allowed</div>} />
        </Route>
      </Routes>,
      [ROUTES.SALES_ORDERS],
    );

    expect(container.textContent).toContain('Access Denied');
    expect(container.textContent).toContain('sales_orders.records.read');
    expect(container.textContent).not.toContain('Sales Orders Allowed');
  });

  it('renders SalesOrdersRegisterPage with filters, pagination, empty and error retry states', async () => {
    const listSpy = vi.spyOn(salesOrdersService, 'listSalesOrders').mockResolvedValueOnce({
      data: [baseSoListItem],
      meta: { page: 1, limit: 20, total: 25, totalPages: 2 },
    });

    await renderApp(
      <Routes>
        <Route path={ROUTES.SALES_ORDERS} element={<SalesOrdersRegisterPage />} />
      </Routes>,
      [ROUTES.SALES_ORDERS],
    );

    expect(container.textContent).toContain('SO-2026-0001 R01');
    expect(container.textContent).toContain('PO/BPF/2026-011');
    expect(container.textContent).toContain('QT-2026-0001 R01');
    expect(container.textContent).toContain('INR 38940.0000');
    expect(container.textContent).toContain('Page 1 of 2 (25 records)');

    const statusSelect = container.querySelectorAll('select')[0] as HTMLSelectElement;
    listSpy.mockResolvedValueOnce({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });

    await act(async () => {
      setNativeInputValue(statusSelect, 'CONFIRMED');
    });
    await flushPromises();

    expect(listSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'CONFIRMED', page: 1 }),
    );
    expect(container.textContent).toContain('No matching sales orders found');

    listSpy.mockRejectedValueOnce(new NormalizedApiError(500, 'SERVER_ERR', 'DB timeout'));
    listSpy.mockResolvedValueOnce({
      data: [baseSoListItem],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    await renderApp(
      <Routes>
        <Route path={ROUTES.SALES_ORDERS} element={<SalesOrdersRegisterPage />} />
      </Routes>,
      [ROUTES.SALES_ORDERS],
    );

    expect(container.textContent).toContain('server error occurred');
    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    );
    await act(async () => {
      retryBtn?.click();
    });
    await flushPromises();

    expect(container.textContent).toContain('SO-2026-0001 R01');
  });

  it('supports partial quotation conversion, blocks over-conversion, avoids double-billed charges, and preserves form on API 409', async () => {
    vi.spyOn(customersService, 'listCustomers').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listContacts').mockResolvedValue([]);
    vi.spyOn(quotationsService, 'listQuotations').mockResolvedValue({
      data: [acceptedQuoteListItem],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValue(createAcceptedQuotationDetail());
    vi.spyOn(salesOrdersService, 'listSalesOrders').mockResolvedValue({
      data: [baseSoListItem],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(salesOrdersService, 'getSalesOrder').mockResolvedValue(
      createSalesOrderDetail({}, { orderedQuantity: '40.000' }),
    );

    const createSpy = vi
      .spyOn(salesOrdersService, 'createSalesOrder')
      .mockRejectedValueOnce(
        new NormalizedApiError(
          409,
          'CONFLICT',
          'An active sales order already exists with this Customer PO number for the customer',
        ),
      )
      .mockResolvedValueOnce(
        createSalesOrderDetail({ id: SO_2_ID, displayNumber: 'SO-2026-0002 R01' }, { orderedQuantity: '30.000' }),
      );

    await renderApp(
      <Routes>
        <Route path={ROUTES.SALES_ORDER_CREATE} element={<SalesOrderCreatePage />} />
        <Route path={ROUTES.SALES_ORDER_DETAIL} element={<div>Created Order Workspace</div>} />
      </Routes>,
      [ROUTES.salesOrderCreate({ quotationId: QUOTATION_ID, customerId: CUSTOMER_ID })],
    );

    expect(container.textContent).toContain('Active Official PDF Verified');
    expect(container.textContent).toContain('Remaining: 60.000');
    expect(container.textContent).toContain('Already billed on active SO');

    const qtyInput = container.querySelector(
      'input[aria-label="Order Qty Line 1"]',
    ) as HTMLInputElement;
    expect(qtyInput.value).toBe('60.000');

    // Attempt over-conversion beyond remaining 60.000 -> blocked client-side before API call
    await act(async () => {
      setNativeInputValue(qtyInput, '75.000');
    });
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(container.textContent).toContain('exceeds remaining available quantity (60.000)');
    expect(createSpy).not.toHaveBeenCalled();

    // Fix quantity to partial 30.000 -> first submit hits 409 and preserves input; second succeeds
    await act(async () => {
      setNativeInputValue(qtyInput, '30.000');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(container.textContent).toContain('already exists with this Customer PO number');
    expect(qtyInput.value).toBe('30.000');

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(createSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        customerId: CUSTOMER_ID,
        quotationId: QUOTATION_ID,
        expectedQuotationRevision: 1,
        expectedQuotationCalculationHash: CALC_HASH,
        items: [
          expect.objectContaining({
            quotationItemId: QUOTATION_ITEM_1_ID,
            orderedQuantity: '30.000',
            includeOneTimeCharges: false,
          }),
        ],
      }),
    );
    expect(container.textContent).toContain('Created Order Workspace');
  });

  it('supports SalesOrderWorkspacePage draft editing, delivery schedule validation, document upload, and PDF preview', async () => {
    const draftSo = createSalesOrderDetail({ status: 'DRAFT' });
    vi.spyOn(salesOrdersService, 'getSalesOrder').mockResolvedValue(draftSo);
    const updateDraftSpy = vi
      .spyOn(salesOrdersService, 'updateDraft')
      .mockResolvedValue(createSalesOrderDetail({ status: 'DRAFT' }, { orderedQuantity: '50.000' }));
    const upsertSchedulesSpy = vi
      .spyOn(salesOrdersService, 'upsertItemDeliverySchedules')
      .mockResolvedValue([
        {
          id: 'sched-1',
          salesOrderId: SO_ID,
          salesOrderItemId: SO_ITEM_1_ID,
          scheduleNumber: 1,
          scheduledQuantity: '25.000',
          dispatchedQuantity: '0.000',
          requestedDeliveryDate: '2026-04-10',
          committedDeliveryDate: '2026-04-12',
          deliveryLocationName: 'Chakan Plant 2',
          deliveryLocationSnapshot: null,
          status: 'COMMITTED',
          remarks: 'Lot 1',
          createdBy: USER_ID,
          updatedBy: USER_ID,
          createdAt: '2026-03-14T10:00:00.000Z',
          updatedAt: '2026-03-14T10:00:00.000Z',
        },
      ]);
    const previewSpy = vi
      .spyOn(salesOrdersService, 'fetchPdfPreviewBlob')
      .mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-so-preview');
    URL.revokeObjectURL = vi.fn();

    try {
      await renderApp(
        <Routes>
          <Route path={ROUTES.SALES_ORDER_DETAIL} element={<SalesOrderWorkspacePage />} />
        </Routes>,
        [ROUTES.salesOrderDetail(SO_ID)],
      );

      expect(container.textContent).toContain('SO-2026-0001 R01');
      expect(container.textContent).toContain('INR 38940.0000');

      // Items tab: edit draft quantity
      const itemsTab = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Items & Commercial'),
      );
      await act(async () => {
        itemsTab?.click();
      });
      await flushPromises();

      const editLinesBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Edit Draft Lines'),
      );
      await act(async () => {
        editLinesBtn?.click();
      });
      const lineQtyInput = container.querySelector(
        'input[aria-label="Ordered Qty Line 1"]',
      ) as HTMLInputElement;
      await act(async () => {
        setNativeInputValue(lineQtyInput, '50.000');
      });
      const saveDraftBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Save Draft Quantities'),
      );
      await act(async () => {
        saveDraftBtn?.click();
      });
      await flushPromises();

      expect(updateDraftSpy).toHaveBeenCalledWith(
        SO_ID,
        expect.objectContaining({
          items: [
            expect.objectContaining({
              salesOrderItemId: SO_ITEM_1_ID,
              orderedQuantity: '50.000',
            }),
          ],
        }),
      );

      // Delivery Schedules tab: reject over-scheduled quantity, then save valid lot
      const schedTab = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Delivery Schedules'),
      );
      await act(async () => {
        schedTab?.click();
      });
      await flushPromises();

      const manageSchedBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Manage Schedules'),
      );
      await act(async () => {
        manageSchedBtn?.click();
      });
      const addLotBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Add Schedule Lot'),
      );
      await act(async () => {
        addLotBtn?.click();
      });

      const schedQtyInput = container.querySelector(
        'input[aria-label="Schedule #1 Quantity"]',
      ) as HTMLInputElement;
      await act(async () => {
        setNativeInputValue(schedQtyInput, '60.000');
      });
      const saveSchedBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Save Schedules'),
      );
      await act(async () => {
        saveSchedBtn?.click();
      });
      expect(container.textContent).toContain('exceeds ordered quantity');
      expect(upsertSchedulesSpy).not.toHaveBeenCalled();

      await act(async () => {
        setNativeInputValue(schedQtyInput, '25.000');
      });
      await act(async () => {
        saveSchedBtn?.click();
      });
      await flushPromises();
      expect(upsertSchedulesSpy).toHaveBeenCalled();

      // Documents tab: PDF preview modal
      const docsTab = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Customer PO & Documents'),
      );
      await act(async () => {
        docsTab?.click();
      });
      await flushPromises();

      const previewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Preview Official PDF'),
      );
      await act(async () => {
        previewBtn?.click();
      });
      await flushPromises();

      expect(previewSpy).toHaveBeenCalledWith(SO_ID);
      expect(container.querySelector('iframe[title="Sales Order PDF Preview"]')).not.toBeNull();
    } finally {
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
    }
  });

  it('enforces approval/confirmation/hold/amendment lifecycle actions and SoD handling', async () => {
    const pendingSo = createSalesOrderDetail({
      status: 'PENDING_APPROVAL',
      createdBy: USER_ID,
      submittedBy: USER_ID,
      approvedAt: '2026-03-14T11:00:00.000Z',
      approvedBy: OTHER_USER_ID,
    });
    const confirmedSo = createSalesOrderDetail(
      { status: 'CONFIRMED', currentRevisionNumber: 1 },
      {
        amendments: [
          {
            id: AMEND_ID,
            salesOrderId: SO_ID,
            fromRevisionNumber: 1,
            toRevisionNumber: 2,
            status: 'PENDING_APPROVAL',
            amendmentReason: 'Customer revised PO delivery and increased qty to 45',
            proposedChangesJson: {
              items: [{ salesOrderItemId: SO_ITEM_1_ID, orderedQuantity: '45.000' }],
            },
            previousGrandTotal: '38940.0000',
            proposedGrandTotal: '41595.0000',
            previousCalculationHash: CALC_HASH,
            proposedCalculationHash: CALC_HASH,
            requestedBy: USER_ID,
            requestedAt: '2026-03-15T09:00:00.000Z',
            reviewedBy: null,
            reviewedAt: null,
            reviewNotes: null,
            createdAt: '2026-03-15T09:00:00.000Z',
            updatedAt: '2026-03-15T09:00:00.000Z',
          },
        ],
      },
    );

    const getSpy = vi
      .spyOn(salesOrdersService, 'getSalesOrder')
      .mockResolvedValue(pendingSo);
    const confirmSpy = vi
      .spyOn(salesOrdersService, 'confirmSalesOrder')
      .mockResolvedValue(confirmedSo);
    const approveAmendmentSpy = vi
      .spyOn(salesOrdersService, 'approveAmendment')
      .mockRejectedValueOnce(
        new NormalizedApiError(
          403,
          'FORBIDDEN',
          'Separation of duties: requester cannot approve their own amendment',
        ),
      );

    await renderApp(
      <Routes>
        <Route path={ROUTES.SALES_ORDER_DETAIL} element={<SalesOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.salesOrderDetail(SO_ID)],
    );

    expect(container.textContent).toContain('Approved — Ready to Confirm');

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Sales Order'),
    );
    await act(async () => {
      confirmBtn?.click();
    });
    expect(container.textContent).toContain('Customer PO Confirmation Readiness');

    getSpy.mockResolvedValue(confirmedSo);
    const modalConfirmBtn = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Confirm Sales Order'),
    )[1];
    await act(async () => {
      modalConfirmBtn?.click();
    });
    await flushPromises();

    expect(confirmSpy).toHaveBeenCalledWith(SO_ID, expect.any(Object));
    expect(container.textContent).toContain('Hold Order');

    // Inspect pending amendment self-approval warning & 403 propagation
    const amendTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Amendments'),
    );
    await act(async () => {
      amendTab?.click();
    });
    await flushPromises();

    expect(container.textContent).toContain('Segregation of duties');

    const approveAmendBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Approve Amendment'),
    );
    await act(async () => {
      approveAmendBtn?.click();
    });
    const confirmReviewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Approval'),
    );
    await act(async () => {
      confirmReviewBtn?.click();
    });
    await flushPromises();

    expect(approveAmendmentSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('requester cannot approve their own amendment');

    // Revisions & History tab renders frozen snapshot metadata
    const revTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revisions & History'),
    );
    await act(async () => {
      revTab?.click();
    });
    expect(container.textContent).toContain('Initial confirmed baseline');
  });

  it('integrates linked Sales Orders on QuotationWorkspacePage and CustomerRelatedRecordsSection', async () => {
    vi.spyOn(quotationsService, 'getQuotation').mockResolvedValue(createAcceptedQuotationDetail());
    vi.spyOn(salesOrdersService, 'listSalesOrders').mockResolvedValue({
      data: [baseSoListItem],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listRelatedEnquiries').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 10, total: 0, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listRelatedRfqs').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 10, total: 0, totalPages: 1 },
    });
    vi.spyOn(customersService, 'listRelatedQuotations').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 10, total: 0, totalPages: 1 },
    });

    await renderApp(
      <Routes>
        <Route path={ROUTES.QUOTATION_DETAIL} element={<QuotationWorkspacePage />} />
      </Routes>,
      [ROUTES.quotationDetail(QUOTATION_ID)],
    );

    expect(container.textContent).toContain('Convert to Sales Order');
    expect(container.textContent).toContain('Linked Sales Orders (1)');
    expect(container.textContent).toContain('SO-2026-0001 R01');

    await renderApp(
      <CustomerRelatedRecordsSection
        customerId={CUSTOMER_ID}
        canReadEnquiries={false}
        canReadRfqs={false}
        canReadQuotations={false}
        canReadSalesOrders={true}
      />,
    );

    expect(container.textContent).toContain('Sales Orders (1)');
    expect(container.textContent).toContain('SO-2026-0001 R01');
  });
});
