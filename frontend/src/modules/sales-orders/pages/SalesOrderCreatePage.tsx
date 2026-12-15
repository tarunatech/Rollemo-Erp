import { useQueries } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileCheck2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { useCustomerContactsQuery, useCustomersListQuery } from '@/modules/customers/hooks/useCustomers';
import { useQuotationDetailQuery, useQuotationsListQuery } from '@/modules/quotations/hooks/useQuotations';
import { useSalesOrderMutations, useSalesOrdersByQuotationQuery } from '../hooks/useSalesOrders';
import {
  formatMilliUnitsToQty,
  isValidPositiveQuantityString,
  toQuantityMilliUnits,
} from '../schemas/salesOrder.schema';
import { salesOrdersService } from '../services/salesOrders.service';
import type {
  CreateSalesOrderItemPayload,
  CreateSalesOrderPayload,
  SalesOrderAddressSnapshot,
  SalesOrderDetailRecord,
} from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import { formatSalesOrderDate, formatSalesOrderMoney } from '../utils/salesOrderFormat';

interface LineDraftOverride {
  selected?: boolean;
  orderedQuantity?: string;
  includeOneTimeCharges?: boolean;
  deliveryCommitmentDate?: string;
  deliveryCommitmentRef?: string;
  commercialNotes?: string;
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SalesOrderCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') ?? '';
  const initialQuotationId = searchParams.get('quotationId') ?? '';

  const [customerIdFilter, setCustomerIdFilter] = useState(initialCustomerId);
  const [selectedQuotationId, setSelectedQuotationId] = useState(initialQuotationId);
  const [lineOverrides, setLineOverrides] = useState<Record<string, LineDraftOverride>>({});

  // Header fields initialized explicitly only when user edits or defaults fallback cleanly
  const [contactId, setContactId] = useState<string>('');
  const [orderDate, setOrderDate] = useState<string>(getTodayIsoDate);
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState('');
  const [committedDeliveryDate, setCommittedDeliveryDate] = useState('');
  const [customerPoNumber, setCustomerPoNumber] = useState<string | null>(null);
  const [customerPoDate, setCustomerPoDate] = useState<string | null>(null);
  const [customerReference, setCustomerReference] = useState('');
  const [commercialReference, setCommercialReference] = useState('');
  const [customerInstructions, setCustomerInstructions] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [shippingOverride, setShippingOverride] = useState<SalesOrderAddressSnapshot | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [quotationError, setQuotationError] = useState<string | undefined>(undefined);

  const customersQuery = useCustomersListQuery({ page: 1, limit: 100, isActive: true });
  const acceptedQuotationsQuery = useQuotationsListQuery({
    page: 1,
    limit: 100,
    status: 'ACCEPTED',
    customerId: customerIdFilter || undefined,
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });

  const quotationDetailQuery = useQuotationDetailQuery(selectedQuotationId);
  const quoteDetail = quotationDetailQuery.data;

  const existingOrdersListQuery = useSalesOrdersByQuotationQuery(
    selectedQuotationId,
    Boolean(selectedQuotationId),
  );
  const existingOrders = useMemo(
    () =>
      (existingOrdersListQuery.data?.data ?? []).filter((so) => so.status !== 'CANCELLED'),
    [existingOrdersListQuery.data],
  );

  // Fetch active existing sales order details for this quotation to compute exact converted qty & billed charges
  const existingOrderDetailQueries = useQueries({
    queries: existingOrders.map((so) => ({
      queryKey: QUERY_KEYS.salesOrders.detail(so.id),
      queryFn: () => salesOrdersService.getSalesOrder(so.id),
      staleTime: CACHE_POLICIES.STANDARD.staleTime,
    })),
  });

  const effectiveCustomerId = quoteDetail?.header.customerId ?? customerIdFilter;
  const contactsQuery = useCustomerContactsQuery(effectiveCustomerId, { isActive: true });
  const mutations = useSalesOrderMutations();

  const conversionUsage = useMemo(() => {
    const convertedByItemMilli = new Map<string, bigint>();
    const billedChargeIds = new Set<string>();
    const loadedDetails = existingOrderDetailQueries
      .map((q) => q.data)
      .filter((d): d is SalesOrderDetailRecord => Boolean(d));

    for (const soDetail of loadedDetails) {
      if (soDetail.header.status === 'CANCELLED') continue;
      for (const item of soDetail.items) {
        const prev = convertedByItemMilli.get(item.quotationItemId) ?? 0n;
        const added = toQuantityMilliUnits(item.orderedQuantity) ?? 0n;
        convertedByItemMilli.set(item.quotationItemId, prev + added);
        for (const charge of item.charges) {
          billedChargeIds.add(charge.quotationItemChargeId);
        }
      }
    }
    return {
      convertedByItemMilli,
      billedChargeIds,
      isLoadingDetails: existingOrderDetailQueries.some((q) => q.isLoading),
    };
  }, [existingOrderDetailQueries]);

  const effectiveContactId = contactId || quoteDetail?.header.contactId || '';
  const effectivePoNumber =
    customerPoNumber !== null
      ? customerPoNumber
      : (quoteDetail?.header.customerPoReference ?? '');
  const effectivePoDate =
    customerPoDate !== null
      ? customerPoDate
      : (quoteDetail?.header.customerAcceptanceDate ?? '');
  const effectiveShipping = useMemo(
    () =>
      shippingOverride ?? {
        address: quoteDetail?.header.shippingAddressSnapshot?.addressLine ?? null,
        city: quoteDetail?.header.shippingAddressSnapshot?.city ?? null,
        state: quoteDetail?.header.shippingAddressSnapshot?.state ?? null,
        country: quoteDetail?.header.shippingAddressSnapshot?.country ?? null,
        postalCode: quoteDetail?.header.shippingAddressSnapshot?.postalCode ?? null,
      },
    [shippingOverride, quoteDetail],
  );

  const hasOfficialIssuedPdf = Boolean(
    quoteDetail?.documents.some(
      (d) => d.documentKind === 'QUOTATION_PDF' && d.isOfficialIssuedCopy,
    ),
  );
  const isQuoteAccepted = quoteDetail?.header.status === 'ACCEPTED';

  const resolvedItemRows = useMemo(() => {
    if (!quoteDetail) return [];
    return quoteDetail.items.map((qi) => {
      const quotedMilli = toQuantityMilliUnits(qi.quotedQuantity) ?? 0n;
      const convertedMilli = conversionUsage.convertedByItemMilli.get(qi.id) ?? 0n;
      const remainingMilli = quotedMilli > convertedMilli ? quotedMilli - convertedMilli : 0n;
      const itemCharges = qi.charges ?? [];
      const unbilledCharges = itemCharges.filter(
        (ch) => !conversionUsage.billedChargeIds.has(ch.id),
      );
      const hasCharges = itemCharges.length > 0;
      const chargesAlreadyBilled = hasCharges && unbilledCharges.length === 0;
      const override = lineOverrides[qi.id] ?? {};

      const defaultSelected = remainingMilli > 0n;
      const selected =
        remainingMilli <= 0n ? false : (override.selected ?? defaultSelected);
      const orderedQuantity =
        override.orderedQuantity ?? formatMilliUnitsToQty(remainingMilli);
      const includeOneTimeCharges = chargesAlreadyBilled
        ? false
        : (override.includeOneTimeCharges ?? unbilledCharges.length > 0);

      return {
        qi,
        quotedMilli,
        convertedMilli,
        remainingMilli,
        hasCharges,
        chargesAlreadyBilled,
        unbilledCharges,
        selected,
        orderedQuantity,
        includeOneTimeCharges,
        deliveryCommitmentDate: override.deliveryCommitmentDate ?? '',
        deliveryCommitmentRef: override.deliveryCommitmentRef ?? '',
        commercialNotes: override.commercialNotes ?? qi.commercialNotes ?? '',
      };
    });
  }, [quoteDetail, conversionUsage, lineOverrides]);

  const remainingItemsCount = resolvedItemRows.filter((r) => r.remainingMilli > 0n).length;
  const selectedRowsCount = resolvedItemRows.filter((r) => r.selected).length;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!quoteDetail) {
      if (!selectedQuotationId) {
        setQuotationError('Accepted quotation is required');
      }
      setSubmitError('Select an ACCEPTED quotation to convert into a sales order.');
      return;
    }
    if (!isQuoteAccepted) {
      setSubmitError(
        `Quotation ${quoteDetail.header.displayNumber} is ${quoteDetail.header.status}. Only ACCEPTED quotations can be converted.`,
      );
      return;
    }
    if (!hasOfficialIssuedPdf) {
      setSubmitError(
        'Selected accepted quotation does not have an active official issued PDF document.',
      );
      return;
    }

    const chosenRows = resolvedItemRows.filter((r) => r.selected);
    if (chosenRows.length === 0) {
      setSubmitError('Select at least one quotation line item with remaining available quantity.');
      return;
    }

    const itemsPayload: CreateSalesOrderItemPayload[] = [];
    for (const row of chosenRows) {
      if (!isValidPositiveQuantityString(row.orderedQuantity)) {
        setSubmitError(
          `Line ${row.qi.lineNumber} (${row.qi.customerPartNumber}): ordered quantity must be a positive decimal with up to 3 decimal places.`,
        );
        return;
      }
      const ordMilli = toQuantityMilliUnits(row.orderedQuantity) ?? 0n;
      if (ordMilli > row.remainingMilli) {
        setSubmitError(
          `Line ${row.qi.lineNumber} (${row.qi.customerPartNumber}): ordered quantity (${row.orderedQuantity}) exceeds remaining available quantity (${formatMilliUnitsToQty(row.remainingMilli)}).`,
        );
        return;
      }
      if (row.includeOneTimeCharges && row.chargesAlreadyBilled) {
        setSubmitError(
          `Line ${row.qi.lineNumber}: one-time charges have already been converted on an existing active sales order.`,
        );
        return;
      }

      itemsPayload.push({
        quotationItemId: row.qi.id,
        orderedQuantity: row.orderedQuantity.trim(),
        includeOneTimeCharges: row.chargesAlreadyBilled ? false : row.includeOneTimeCharges,
        deliveryCommitmentDate: row.deliveryCommitmentDate.trim() || null,
        deliveryCommitmentRef: row.deliveryCommitmentRef.trim() || null,
        commercialNotes: row.commercialNotes.trim() || null,
      });
    }

    const hasShippingFields = Object.values(effectiveShipping).some((v) =>
      Boolean(v && v.trim().length > 0),
    );

    const payload: CreateSalesOrderPayload = {
      customerId: quoteDetail.header.customerId,
      quotationId: quoteDetail.header.id,
      expectedQuotationRevision: quoteDetail.header.revisionNumber,
      expectedQuotationCalculationHash: quoteDetail.header.calculationHash ?? undefined,
      contactId: effectiveContactId || null,
      orderDate: orderDate || undefined,
      requestedDeliveryDate: requestedDeliveryDate.trim() || null,
      committedDeliveryDate: committedDeliveryDate.trim() || null,
      customerPoNumber: effectivePoNumber.trim() || undefined,
      customerPoDate: effectivePoDate.trim() || null,
      customerReference: customerReference.trim() || null,
      commercialReference: commercialReference.trim() || null,
      customerInstructions: customerInstructions.trim() || null,
      internalNotes: internalNotes.trim() || null,
      shippingAddressSnapshot: hasShippingFields
        ? {
            address: effectiveShipping.address ?? null,
            city: effectiveShipping.city ?? null,
            state: effectiveShipping.state ?? null,
            country: effectiveShipping.country ?? null,
            postalCode: effectiveShipping.postalCode ?? null,
          }
        : null,
      items: itemsPayload,
    };

    try {
      const created = await mutations.createSalesOrder.mutateAsync(payload);
      navigate(ROUTES.salesOrderDetail(created.header.id), { replace: true });
    } catch (err) {
      setSubmitError(
        getSafeSalesOrderErrorMessage(err, 'Unable to create sales order from quotation.'),
      );
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Convert Accepted Quotation to Sales Order"
        description="Create a Sales Order directly from an ACCEPTED quotation revision with concurrency-locked pricing and partial conversion quantity tracking."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Sales Orders', to: ROUTES.SALES_ORDERS },
          { label: 'Convert Quotation' },
        ]}
        actions={
          <Link to={ROUTES.SALES_ORDERS}>
            <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Back to Sales Orders
            </Button>
          </Link>
        }
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5" noValidate>
        {submitError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {submitError}
          </div>
        )}

        <Card
          title="Step 1 — Select Accepted Source Quotation"
          subtitle="Only quotations in ACCEPTED status with a frozen calculation hash and official issued PDF can be converted."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Select
              label="Filter by Customer (Optional)"
              value={customerIdFilter}
              onChange={(e) => {
                setCustomerIdFilter(e.target.value);
                setSelectedQuotationId('');
                setLineOverrides({});
                setCustomerPoNumber(null);
                setCustomerPoDate(null);
                setShippingOverride(null);
              }}
              options={[
                { value: '', label: 'All Active Customers' },
                ...(customersQuery.data?.data ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.customerCode} — ${c.legalName}`,
                })),
              ]}
            />

            <Select
              label="Accepted Quotation *"
              value={selectedQuotationId}
              error={quotationError}
              onBlur={() => {
                if (!selectedQuotationId) {
                  setQuotationError('Accepted quotation is required');
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedQuotationId(val);
                setLineOverrides({});
                setContactId('');
                setCustomerPoNumber(null);
                setCustomerPoDate(null);
                setShippingOverride(null);
                setSubmitError(null);
                if (quotationError && val) {
                  setQuotationError(undefined);
                }
              }}
              options={[
                { value: '', label: 'Select an accepted quotation...' },
                ...(acceptedQuotationsQuery.data?.data ?? []).map((q) => ({
                  value: q.id,
                  label: `${q.displayNumber || q.quotationNumber} — ${q.customerNameSnapshot} (${q.currencyCode} ${q.grandTotal})`,
                })),
              ]}
            />
          </div>

          {acceptedQuotationsQuery.isLoading && (
            <p className="mt-3 text-xs text-[#5C5F66]">Loading accepted quotations...</p>
          )}
          {!acceptedQuotationsQuery.isLoading &&
            (acceptedQuotationsQuery.data?.data.length ?? 0) === 0 && (
              <div className="mt-4">
                <EmptyState
                  title="No ACCEPTED quotations available for conversion"
                  description="Accept an issued customer quotation (recording Customer PO details) before creating a sales order."
                />
              </div>
            )}
        </Card>

        {selectedQuotationId && quotationDetailQuery.isLoading && (
          <LoadingState label="Inspecting accepted quotation snapshot & conversion balance..." />
        )}

        {selectedQuotationId && quotationDetailQuery.isError && (
          <ErrorState
            message={getSafeSalesOrderErrorMessage(
              quotationDetailQuery.error,
              'Failed to load selected quotation details',
            )}
            onRetry={() => void quotationDetailQuery.refetch()}
          />
        )}

        {quoteDetail && (
          <>
            <Card
              title={`Quotation Eligibility & Existing Conversions — ${quoteDetail.header.displayNumber}`}
              subtitle={`Customer: ${quoteDetail.header.customerNameSnapshot} • Total: ${formatSalesOrderMoney(quoteDetail.header.grandTotal, quoteDetail.header.currencyCode)}`}
              actions={
                <Link to={ROUTES.quotationDetail(quoteDetail.header.id)}>
                  <Button size="sm" variant="outline">
                    Inspect Source Quotation
                  </Button>
                </Link>
              }
            >
              <div className="grid gap-3 md:grid-cols-3 text-xs">
                <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[#5C5F66]">Quotation Lifecycle</div>
                  <div className="mt-1 flex items-center gap-1.5 font-semibold">
                    {isQuoteAccepted ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        <span className="text-emerald-700">ACCEPTED</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                        <span className="text-rose-700">
                          {quoteDetail.header.status} (Ineligible)
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[#5C5F66]">Official Issued PDF</div>
                  <div className="mt-1 flex items-center gap-1.5 font-semibold">
                    {hasOfficialIssuedPdf ? (
                      <>
                        <FileCheck2 className="h-4 w-4 text-emerald-600" />
                        <span className="text-emerald-700">Active Official PDF Verified</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                        <span className="text-rose-700">Missing Official Issued PDF</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[#5C5F66]">Existing Active Sales Orders</div>
                  <div className="mt-1 font-semibold text-[#1E1F22]">
                    {existingOrders.length === 0
                      ? 'None (Fresh Full/Partial Conversion)'
                      : `${existingOrders.length} active SO(s) linked`}
                  </div>
                  {existingOrders.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {existingOrders.map((so) => (
                        <Link
                          key={so.id}
                          to={ROUTES.salesOrderDetail(so.id)}
                          className="font-mono text-[11px] text-[#9A7400] hover:underline"
                        >
                          {so.displayNumber}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Card>

            <Card
              title={`Step 2 — Select Line Items & Quantities (${selectedRowsCount} selected)`}
              subtitle="Supports full conversion or partial split orders while preventing over-conversion or duplicate billing of one-time charges."
            >
              {conversionUsage.isLoadingDetails ? (
                <LoadingState label="Calculating converted quantities across linked sales orders..." />
              ) : remainingItemsCount === 0 ? (
                <EmptyState
                  title="Accepted quotation is already fully converted"
                  description="All quoted quantities across all lines have already been converted into active sales orders."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                        <th className="px-3 py-2">Select</th>
                        <th className="px-3 py-2">Part Details</th>
                        <th className="px-3 py-2">Quoted / Converted / Remaining</th>
                        <th className="px-3 py-2">Ordered Qty</th>
                        <th className="px-3 py-2">Unit Price</th>
                        <th className="px-3 py-2">One-Time Charges</th>
                        <th className="px-3 py-2">Line Commitment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {resolvedItemRows.map((row) => {
                        const exhausted = row.remainingMilli <= 0n;
                        return (
                          <tr
                            key={row.qi.id}
                            className={`align-top ${exhausted ? 'bg-[#F5F4F0]/50 opacity-70' : ''}`}
                          >
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`Select Line ${row.qi.lineNumber} (${row.qi.customerPartNumber})`}
                                checked={row.selected}
                                disabled={exhausted}
                                onChange={(e) =>
                                  setLineOverrides((prev) => ({
                                    ...prev,
                                    [row.qi.id]: {
                                      ...prev[row.qi.id],
                                      selected: e.target.checked,
                                    },
                                  }))
                                }
                              />
                            </td>
                            <td className="px-3 py-2.5 text-xs">
                              <div className="font-mono font-bold text-[#1E1F22]">
                                #{row.qi.lineNumber} • {row.qi.customerPartNumber}
                              </div>
                              <div className="font-medium text-[#1E1F22]">{row.qi.partName}</div>
                              <div className="text-[#5C5F66]">
                                DFM {row.qi.dfmNumber} • Costing {row.qi.sourceCostingNumber} v
                                {row.qi.sourceCostingVersion}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs">
                              <div>
                                Quoted: {row.qi.quotedQuantity} {row.qi.uom}
                              </div>
                              <div className="text-[#5C5F66]">
                                Converted: {formatMilliUnitsToQty(row.convertedMilli)}
                              </div>
                              <div
                                className={`font-bold ${exhausted ? 'text-rose-700' : 'text-emerald-700'}`}
                              >
                                Remaining: {formatMilliUnitsToQty(row.remainingMilli)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="w-32">
                                <Input
                                  aria-label={`Order Qty Line ${row.qi.lineNumber}`}
                                  disabled={!row.selected || exhausted}
                                  value={row.orderedQuantity}
                                  onChange={(e) =>
                                    setLineOverrides((prev) => ({
                                      ...prev,
                                      [row.qi.id]: {
                                        ...prev[row.qi.id],
                                        orderedQuantity: e.target.value,
                                      },
                                    }))
                                  }
                                />
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs">
                              {formatSalesOrderMoney(
                                row.qi.unitSellingPrice,
                                quoteDetail.header.currencyCode,
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-xs">
                              {!row.hasCharges ? (
                                <span className="text-[#5C5F66]">None</span>
                              ) : row.chargesAlreadyBilled ? (
                                <Badge tone="warning">Already billed on active SO</Badge>
                              ) : (
                                <label className="flex items-start gap-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={!row.selected}
                                    checked={row.includeOneTimeCharges}
                                    onChange={(e) =>
                                      setLineOverrides((prev) => ({
                                        ...prev,
                                        [row.qi.id]: {
                                          ...prev[row.qi.id],
                                          includeOneTimeCharges: e.target.checked,
                                        },
                                      }))
                                    }
                                  />
                                  <span>
                                    Include ({row.unbilledCharges.length} charge
                                    {row.unbilledCharges.length === 1 ? '' : 's'})
                                  </span>
                                </label>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-xs">
                              <div className="space-y-1.5">
                                <Input
                                  type="date"
                                  disabled={!row.selected}
                                  aria-label={`Commitment Date Line ${row.qi.lineNumber}`}
                                  value={row.deliveryCommitmentDate}
                                  onChange={(e) =>
                                    setLineOverrides((prev) => ({
                                      ...prev,
                                      [row.qi.id]: {
                                        ...prev[row.qi.id],
                                        deliveryCommitmentDate: e.target.value,
                                      },
                                    }))
                                  }
                                />
                                <Input
                                  placeholder="Commitment ref"
                                  disabled={!row.selected}
                                  value={row.deliveryCommitmentRef}
                                  onChange={(e) =>
                                    setLineOverrides((prev) => ({
                                      ...prev,
                                      [row.qi.id]: {
                                        ...prev[row.qi.id],
                                        deliveryCommitmentRef: e.target.value,
                                      },
                                    }))
                                  }
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title="Step 3 — Customer Purchase Order, Dates & Delivery Metadata"
              subtitle={`Quotation valid until ${formatSalesOrderDate(quoteDetail.header.validUntil)} • Customer PO acceptance reference is prefilled if present.`}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Input
                  type="date"
                  label="Order Date"
                  required
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                />
                <Input
                  label="Customer PO Number"
                  value={effectivePoNumber}
                  onChange={(e) => setCustomerPoNumber(e.target.value)}
                  placeholder="e.g. PO/2026/0042"
                />
                <Input
                  type="date"
                  label="Customer PO Date"
                  value={effectivePoDate}
                  onChange={(e) => setCustomerPoDate(e.target.value)}
                />
                <Select
                  label="Customer Contact"
                  value={effectiveContactId}
                  onChange={(e) => setContactId(e.target.value)}
                  options={[
                    { value: '', label: 'Use quotation contact snapshot' },
                    ...(contactsQuery.data ?? [])
                      .filter((c) => c.isActive)
                      .map((c) => ({
                        value: c.id,
                        label: `${c.name}${c.email ? ` (${c.email})` : ''}`,
                      })),
                  ]}
                />
                <Input
                  type="date"
                  label="Requested Delivery Date"
                  value={requestedDeliveryDate}
                  onChange={(e) => setRequestedDeliveryDate(e.target.value)}
                />
                <Input
                  type="date"
                  label="Committed Delivery Date"
                  value={committedDeliveryDate}
                  onChange={(e) => setCommittedDeliveryDate(e.target.value)}
                />
                <Input
                  label="Customer Reference"
                  value={customerReference}
                  onChange={(e) => setCustomerReference(e.target.value)}
                />
                <Input
                  label="Commercial Reference"
                  value={commercialReference}
                  onChange={(e) => setCommercialReference(e.target.value)}
                />
                <Input
                  label="Shipping Address Line"
                  value={effectiveShipping.address ?? ''}
                  onChange={(e) =>
                    setShippingOverride({
                      ...effectiveShipping,
                      address: e.target.value || null,
                    })
                  }
                />
                <Input
                  label="Shipping City"
                  value={effectiveShipping.city ?? ''}
                  onChange={(e) =>
                    setShippingOverride({
                      ...effectiveShipping,
                      city: e.target.value || null,
                    })
                  }
                />
                <Input
                  label="Shipping State"
                  value={effectiveShipping.state ?? ''}
                  onChange={(e) =>
                    setShippingOverride({
                      ...effectiveShipping,
                      state: e.target.value || null,
                    })
                  }
                />
                <Input
                  label="Shipping Postal Code"
                  value={effectiveShipping.postalCode ?? ''}
                  onChange={(e) =>
                    setShippingOverride({
                      ...effectiveShipping,
                      postalCode: e.target.value || null,
                    })
                  }
                />
                <div className="md:col-span-3">
                  <Input
                    label="Customer Instructions"
                    value={customerInstructions}
                    onChange={(e) => setCustomerInstructions(e.target.value)}
                    placeholder="Packaging, inspection, or dispatch instructions..."
                  />
                </div>
                <div className="md:col-span-3">
                  <Input
                    label="Internal Commercial Notes"
                    value={internalNotes}
                    onChange={(e) => setInternalNotes(e.target.value)}
                    placeholder="Internal handover notes for planning and dispatch..."
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <Link to={ROUTES.SALES_ORDERS}>
                  <Button type="button" variant="outline">
                    Cancel
                  </Button>
                </Link>
                <Button
                  type="submit"
                  isLoading={mutations.createSalesOrder.isPending}
                  disabled={
                    !isQuoteAccepted || !hasOfficialIssuedPdf || remainingItemsCount === 0
                  }
                >
                  Create Draft Sales Order
                </Button>
              </div>
            </Card>
          </>
        )}
      </form>
    </div>
  );
}
