import { useQueries, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileCheck2, Lock, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { useCostingSheetDetailQuery } from '@/modules/costing/hooks/useCosting';
import { costingService } from '@/modules/costing/services/costing.service';
import type { CostingSheetDetailRecord } from '@/modules/costing/types/costing.types';
import { useCustomerContactsQuery, useCustomersListQuery } from '@/modules/customers/hooks/useCustomers';
import { useRfqsListQuery } from '@/modules/rfqs/hooks/useRfqs';
import { useQuotationMutations } from '../hooks/useQuotations';
import {
  QUOTATION_DISCOUNT_TYPES,
  QUOTATION_GST_SUPPLY_TYPES,
  QUOTATION_TAX_REGIMES,
  QUOTATION_TERM_CATEGORIES,
} from '../schemas/quotation.schema';
import type {
  CreateQuotationPayload,
  QuotationDiscountType,
  QuotationGstSupplyType,
  QuotationTaxRegime,
  QuotationTaxTreatment,
  QuotationTermCategory,
  QuotationTermInputPayload,
} from '../types/quotations.types';
import { getSafeQuotationErrorMessage } from '../utils/quotationApiError';
import { formatQuotationLabel } from '../utils/quotationFormat';

interface DraftLineSelection {
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string;
  quotedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  hsnSacCode: string;
  gstRatePct: string;
  oneTimeToolingAmount: string;
  oneTimeToolingDescription: string;
  oneTimeToolingTaxTreatment: QuotationTaxTreatment;
  oneTimeToolingHsnSac: string;
  oneTimeToolingGstRatePct: string;
  oneTimeChargesAmount: string;
  oneTimeChargesDescription: string;
  oneTimeChargesTaxTreatment: QuotationTaxTreatment;
  oneTimeChargesHsnSac: string;
  oneTimeChargesGstRatePct: string;
  commercialNotes: string;
}

const DEFAULT_TERMS: QuotationTermInputPayload[] = [
  {
    clauseOrder: 1,
    category: 'PAYMENT',
    title: 'Payment Terms',
    body: '50% advance with Purchase Order and balance 50% prior to dispatch against proforma invoice.',
  },
  {
    clauseOrder: 2,
    category: 'DELIVERY',
    title: 'Delivery Schedule',
    body: 'Ex-Works Rollamo Engineering facility within agreed lead time after receipt of confirmed PO and approved drawings.',
  },
];

function createDefaultLineSelection(
  rfqItemId: string,
  sheet: CostingSheetDetailRecord,
): DraftLineSelection {
  const primaryBreak =
    sheet.quantityBreaks.find((b) => b.isPrimaryRfqTier) ?? sheet.quantityBreaks[0] ?? null;

  return {
    rfqItemId,
    costingSheetId: sheet.id,
    costingQuantityBreakId: primaryBreak?.id ?? '',
    quotedQuantity: primaryBreak?.referenceQty ?? sheet.baseQuantity,
    unitSellingPrice:
      primaryBreak?.sellingPricePerUnit ?? sheet.recommendedSellingPricePerUnit ?? '0.0000',
    lineDiscountPct: '0.0000',
    hsnSacCode: '7616',
    gstRatePct: '18.0000',
    oneTimeToolingAmount: sheet.oneTimeToolingTotal ?? '0.0000',
    oneTimeToolingDescription: 'One-Time Tooling / Die Development',
    oneTimeToolingTaxTreatment: 'TAXABLE',
    oneTimeToolingHsnSac: '8480',
    oneTimeToolingGstRatePct: '18.0000',
    oneTimeChargesAmount: sheet.oneTimeChargesTotal ?? '0.0000',
    oneTimeChargesDescription: 'One-Time Commercial / NRE Charges',
    oneTimeChargesTaxTreatment: 'TAXABLE',
    oneTimeChargesHsnSac: '9983',
    oneTimeChargesGstRatePct: '18.0000',
    commercialNotes: '',
  };
}

export function QuotationCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const seedSheetId = searchParams.get('costingSheetId') ?? '';
  const seedCustomerId = searchParams.get('customerId') ?? '';
  const seedRfqId = searchParams.get('rfqId') ?? '';

  const seedSheetQuery = useCostingSheetDetailQuery(seedSheetId);
  const seedSheet = seedSheetQuery.data;

  const [selectedCustomerIdState, setSelectedCustomerId] = useState(seedCustomerId);
  const [selectedRfqIdState, setSelectedRfqId] = useState(seedRfqId);
  const [contactId, setContactId] = useState('');

  const selectedCustomerId = selectedCustomerIdState || seedSheet?.rfq.customerId || '';
  const selectedRfqId = selectedRfqIdState || seedSheet?.rfqId || '';

  const [currencyCode, setCurrencyCode] = useState('INR');
  const [exchangeRateToInr, setExchangeRateToInr] = useState('1.000000');
  const [validityDays, setValidityDays] = useState('30');
  const [taxRegime, setTaxRegime] = useState<QuotationTaxRegime>('GST');
  const [gstSupplyType, setGstSupplyType] = useState<QuotationGstSupplyType>('INTRA_STATE');
  const [placeOfSupplyState, setPlaceOfSupplyState] = useState('');
  const [supplyTypeOverrideReason, setSupplyTypeOverrideReason] = useState('');
  const [headerDiscountType, setHeaderDiscountType] = useState<QuotationDiscountType>('NONE');
  const [headerDiscountValue, setHeaderDiscountValue] = useState('0.0000');
  const [roundingStep, setRoundingStep] = useState('1.0000');
  const [internalNotes, setInternalNotes] = useState('');

  const [lineSelections, setLineSelections] = useState<Record<string, DraftLineSelection>>({});
  const [terms, setTerms] = useState<QuotationTermInputPayload[]>(DEFAULT_TERMS);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    customerId?: string;
    primaryRfqId?: string;
  }>({});

  const customersQuery = useCustomersListQuery({ page: 1, limit: 100, isActive: true });
  const contactsQuery = useCustomerContactsQuery(selectedCustomerId, { isActive: true });
  const rfqsQuery = useRfqsListQuery({
    page: 1,
    limit: 100,
    customerId: selectedCustomerId || undefined,
  });

  const rfqSummaryQuery = useQuery({
    queryKey: QUERY_KEYS.rfqs.costingSummary(selectedRfqId),
    queryFn: () => costingService.getRfqCostingSummary(selectedRfqId),
    enabled: Boolean(selectedRfqId),
    staleTime: 0,
  });

  const summaryItems = rfqSummaryQuery.data?.items ?? [];
  const approvedCostingIds = summaryItems
    .map((item) => item.approvedCosting?.id ?? '')
    .filter((id) => Boolean(id));

  const sheetDetailQueries = useQueries({
    queries: approvedCostingIds.map((sheetId) => ({
      queryKey: QUERY_KEYS.costing.sheet(sheetId),
      queryFn: () => costingService.getCostingSheet(sheetId),
      enabled: Boolean(sheetId),
      staleTime: 0,
    })),
  });

  const sheetById = new Map<string, CostingSheetDetailRecord>();
  for (const q of sheetDetailQueries) {
    if (q.data) sheetById.set(q.data.id, q.data);
  }
  if (seedSheet) {
    sheetById.set(seedSheet.id, seedSheet);
  }

  // Merge user edits cleanly with optional seeded costing sheet if user hasn't cleared it.
  const effectiveSelections: Record<string, DraftLineSelection> = { ...lineSelections };
  if (
    seedSheet &&
    seedSheet.status === 'APPROVED' &&
    seedSheet.isEngineeringValid &&
    Object.keys(lineSelections).length === 0 &&
    !effectiveSelections[seedSheet.rfqItemId]
  ) {
    effectiveSelections[seedSheet.rfqItemId] = createDefaultLineSelection(
      seedSheet.rfqItemId,
      seedSheet,
    );
  }

  const { createQuotation } = useQuotationMutations();

  const toggleItemSelection = (rfqItemId: string, sheet: CostingSheetDetailRecord) => {
    setSubmitError(null);
    setLineSelections((prev) => {
      const base = Object.keys(prev).length === 0 ? { ...effectiveSelections } : { ...prev };
      if (base[rfqItemId]) {
        delete base[rfqItemId];
      } else {
        base[rfqItemId] = createDefaultLineSelection(rfqItemId, sheet);
      }
      return base;
    });
  };

  const updateLineField = <K extends keyof DraftLineSelection>(
    rfqItemId: string,
    field: K,
    value: DraftLineSelection[K],
  ) => {
    setLineSelections((prev) => {
      const base = Object.keys(prev).length === 0 ? { ...effectiveSelections } : { ...prev };
      const existing = base[rfqItemId];
      if (!existing) return prev;
      base[rfqItemId] = { ...existing, [field]: value };
      return base;
    });
  };

  const handleSelectBreak = (
    rfqItemId: string,
    breakId: string,
    sheet: CostingSheetDetailRecord,
  ) => {
    const chosen = sheet.quantityBreaks.find((b) => b.id === breakId);
    setLineSelections((prev) => {
      const base = Object.keys(prev).length === 0 ? { ...effectiveSelections } : { ...prev };
      const existing = base[rfqItemId];
      if (!existing) return prev;
      base[rfqItemId] = {
        ...existing,
        costingQuantityBreakId: breakId,
        quotedQuantity: chosen?.referenceQty ?? existing.quotedQuantity,
        unitSellingPrice: chosen?.sellingPricePerUnit ?? existing.unitSellingPrice,
      };
      return base;
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const nextFieldErrors: typeof fieldErrors = {};
    if (!selectedCustomerId) {
      nextFieldErrors.customerId = 'Customer is required';
    }
    if (selectedCustomerId && !selectedRfqId) {
      nextFieldErrors.primaryRfqId = 'Source RFQ is required';
    }
    setFieldErrors(nextFieldErrors);

    if (!selectedCustomerId) {
      setSubmitError('Please select a customer before creating a quotation.');
      return;
    }

    const selectedLines = Object.values(effectiveSelections);
    if (selectedLines.length === 0) {
      setSubmitError('Select at least one RFQ item with a valid approved Costing sheet.');
      return;
    }

    const categories = new Set(terms.map((t) => t.category));
    if (!categories.has('PAYMENT') || !categories.has('DELIVERY')) {
      setSubmitError(
        'Ensure both PAYMENT and DELIVERY commercial term clauses exist so the draft can proceed to approval and issuance.',
      );
      return;
    }

    const payload: CreateQuotationPayload = {
      customerId: selectedCustomerId,
      contactId: contactId || null,
      primaryRfqId: selectedRfqId || null,
      currencyCode: currencyCode.trim().toUpperCase(),
      exchangeRateToInr: currencyCode.trim().toUpperCase() === 'INR' ? '1.000000' : exchangeRateToInr.trim(),
      validityDays: Number(validityDays) || 30,
      taxRegime,
      gstSupplyType: taxRegime === 'GST' ? gstSupplyType : null,
      placeOfSupplyState: placeOfSupplyState.trim() || null,
      supplyTypeOverrideReason: supplyTypeOverrideReason.trim() || null,
      headerDiscountType,
      headerDiscountValue: headerDiscountType === 'NONE' ? '0.0000' : headerDiscountValue.trim(),
      roundingStep: roundingStep.trim(),
      internalNotes: internalNotes.trim() || null,
      items: selectedLines.map((line, index) => {
        const toolingAmt = Number(line.oneTimeToolingAmount);
        const otherAmt = Number(line.oneTimeChargesAmount);
        return {
          lineNumber: index + 1,
          rfqItemId: line.rfqItemId,
          costingQuantityBreakId: line.costingQuantityBreakId || null,
          quotedQuantity: line.quotedQuantity.trim(),
          unitSellingPrice: line.unitSellingPrice.trim(),
          lineDiscountPct: line.lineDiscountPct.trim(),
          hsnSacCode: taxRegime === 'GST' ? line.hsnSacCode.trim() || null : null,
          gstRatePct: taxRegime === 'GST' ? line.gstRatePct.trim() : '0.0000',
          oneTimeToolingAmount: line.oneTimeToolingAmount.trim(),
          oneTimeToolingDescription: line.oneTimeToolingDescription.trim() || null,
          oneTimeToolingTax:
            Number.isFinite(toolingAmt) && toolingAmt > 0 && taxRegime === 'GST'
              ? {
                  taxTreatment: line.oneTimeToolingTaxTreatment,
                  hsnSacCode: line.oneTimeToolingHsnSac.trim() || null,
                  gstRatePct: line.oneTimeToolingGstRatePct.trim(),
                }
              : null,
          oneTimeChargesAmount: line.oneTimeChargesAmount.trim(),
          oneTimeChargesDescription: line.oneTimeChargesDescription.trim() || null,
          oneTimeChargesTax:
            Number.isFinite(otherAmt) && otherAmt > 0 && taxRegime === 'GST'
              ? {
                  taxTreatment: line.oneTimeChargesTaxTreatment,
                  hsnSacCode: line.oneTimeChargesHsnSac.trim() || null,
                  gstRatePct: line.oneTimeChargesGstRatePct.trim(),
                }
              : null,
          commercialNotes: line.commercialNotes.trim() || null,
        };
      }),
      terms: terms.map((t, idx) => ({
        clauseOrder: idx + 1,
        category: t.category,
        title: t.title.trim(),
        body: t.body.trim(),
      })),
    };

    try {
      const created = await createQuotation.mutateAsync(payload);
      navigate(ROUTES.quotationDetail(created.header.id));
    } catch (err) {
      setSubmitError(getSafeQuotationErrorMessage(err, 'Failed to create quotation draft.'));
    }
  };

  const activeCustomers = customersQuery.data?.data ?? [];
  const activeContacts = (contactsQuery.data ?? []).filter((c) => c.isActive);
  const customerRfqs = rfqsQuery.data?.data ?? [];
  const summaryTotals = rfqSummaryQuery.data?.totals;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Quotation"
        description="Assemble a draft customer quotation from RFQs with approved DFM reviews and valid Costing snapshots."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Quotations', to: ROUTES.QUOTATIONS },
          { label: 'Create Quotation' },
        ]}
        actions={
          <Link to={ROUTES.QUOTATIONS}>
            <Button variant="outline" size="sm">
              Back to Register
            </Button>
          </Link>
        }
      />

      {submitError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {submitError}
        </div>
      )}

      <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-6" noValidate>
        <Card
          title="Step 1 — Customer & Upstream RFQ Selection"
          subtitle="Choose the target customer, primary commercial contact, and source RFQ."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Customer *"
              value={selectedCustomerId}
              error={fieldErrors.customerId}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  customerId: selectedCustomerId ? undefined : 'Customer is required',
                }))
              }
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCustomerId(val);
                setSelectedRfqId('');
                setContactId('');
                setLineSelections({});
                if (fieldErrors.customerId && val) {
                  setFieldErrors((prev) => ({ ...prev, customerId: undefined }));
                }
              }}
              options={[
                { value: '', label: 'Select Customer...' },
                ...activeCustomers.map((c) => ({
                  value: c.id,
                  label: `${c.customerCode} — ${c.legalName || c.name}`,
                })),
              ]}
            />

            <Select
              label="Customer Contact"
              disabled={!selectedCustomerId}
              value={contactId}
              onChange={(e) => setContactId(e.target.value)}
              options={[
                { value: '', label: 'Use Customer Primary Contact' },
                ...activeContacts.map((ct) => ({
                  value: ct.id,
                  label: `${ct.name}${ct.designation ? ` (${ct.designation})` : ''}`,
                })),
              ]}
            />

            <Select
              label="Source RFQ *"
              disabled={!selectedCustomerId}
              value={selectedRfqId}
              error={fieldErrors.primaryRfqId}
              onBlur={() => {
                if (selectedCustomerId && !selectedRfqId) {
                  setFieldErrors((prev) => ({ ...prev, primaryRfqId: 'Source RFQ is required' }));
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedRfqId(val);
                setLineSelections({});
                if (fieldErrors.primaryRfqId && val) {
                  setFieldErrors((prev) => ({ ...prev, primaryRfqId: undefined }));
                }
              }}
              options={[
                { value: '', label: selectedCustomerId ? 'Select RFQ...' : 'Select Customer first' },
                ...customerRfqs.map((rfq) => ({
                  value: rfq.id,
                  label: `${rfq.rfqNumber} (${formatQuotationLabel(rfq.status)})`,
                })),
              ]}
            />
          </div>
        </Card>

        <Card
          title="Step 2 — Eligible Approved Costing Items & Quantity Breaks"
          subtitle="Only RFQ items with an active APPROVED Costing sheet and valid DFM baseline can be quoted."
        >
          {!selectedRfqId ? (
            <EmptyState
              title="Select a customer RFQ"
              description="Choose a customer and RFQ above to inspect Costing readiness and selectable line items."
            />
          ) : rfqSummaryQuery.isLoading ? (
            <LoadingState label="Inspecting RFQ Engineering & Costing readiness..." />
          ) : rfqSummaryQuery.isError ? (
            <ErrorState
              message={getSafeQuotationErrorMessage(
                rfqSummaryQuery.error,
                'Failed to inspect RFQ Costing summary.',
              )}
              onRetry={() => void rfqSummaryQuery.refetch()}
            />
          ) : summaryItems.length === 0 ? (
            <EmptyState
              title="No active RFQ items found"
              description="This RFQ does not have active line items ready for costing or quotation."
            />
          ) : (
            <div className="space-y-4">
              {summaryTotals && (
                <div className="flex flex-wrap items-center gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs">
                  <Badge tone={summaryTotals.readyForQuotation ? 'success' : 'neutral'}>
                    Valid Approved Costings: {summaryTotals.validApprovedCostingsCount}
                  </Badge>
                  {summaryTotals.staleApprovedCostingsCount > 0 && (
                    <Badge tone="danger">
                      Stale / Invalidated Costings: {summaryTotals.staleApprovedCostingsCount}
                    </Badge>
                  )}
                  <Badge tone="info">
                    In-Flight Costings: {summaryTotals.inFlightWorkingCostingsCount}
                  </Badge>
                </div>
              )}

              {summaryItems.map((item) => {
                const approvedSummary = item.approvedCosting;
                const fullSheet = approvedSummary ? sheetById.get(approvedSummary.id) : undefined;
                const isCancelled = item.itemStatus === 'CANCELLED';
                const summaryBlockedStale = approvedSummary?.isEngineeringValid === false;
                const isInvalidated =
                  summaryBlockedStale || Boolean(fullSheet && !fullSheet.isEngineeringValid);
                const isLoadingSheet = Boolean(
                  !isCancelled && approvedSummary && !isInvalidated && !fullSheet,
                );
                const isEligible = Boolean(
                  !isCancelled &&
                    approvedSummary &&
                    !summaryBlockedStale &&
                    fullSheet &&
                    fullSheet.status === 'APPROVED' &&
                    fullSheet.isEngineeringValid,
                );
                const selected = isEligible ? effectiveSelections[item.rfqItemId] : undefined;

                return (
                  <div
                    key={item.rfqItemId}
                    className={`rounded-lg border p-4 space-y-3 ${
                      selected
                        ? 'border-[#F5B800] bg-[#FFFDF6]'
                        : 'border-[#E5E2DA] bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#1E1F22]">
                            #{item.lineNumber} {item.customerPartNumber}
                          </span>
                          <span className="text-sm font-medium text-[#1E1F22]">
                            — {item.partName}
                          </span>
                          <Badge
                            tone={isEligible ? 'success' : isLoadingSheet ? 'neutral' : 'danger'}
                          >
                            {isCancelled
                              ? 'Blocked — Item Cancelled'
                              : isInvalidated
                                ? 'Blocked — Costing Stale / Invalidated'
                                : isLoadingSheet
                                  ? 'Verifying Costing Snapshot...'
                                  : isEligible
                                    ? 'Eligible for Quotation'
                                    : 'Blocked — Costing Not Ready'}
                          </Badge>
                        </div>
                        <div className="mt-1 text-xs text-[#5C5F66]">
                          RFQ Qty: {item.quantity} {item.uom}
                          {approvedSummary
                            ? ` • Costing ${approvedSummary.costingNumber} (v${approvedSummary.versionNumber})`
                            : ' • No active approved costing sheet'}
                          {isInvalidated && (
                            <span className="ml-2 inline-flex items-center gap-1 font-medium text-red-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Engineering DFM invalidated — re-costing required
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        {fullSheet && isEligible ? (
                          <Button
                            type="button"
                            size="sm"
                            variant={selected ? 'secondary' : 'primary'}
                            onClick={() => toggleItemSelection(item.rfqItemId, fullSheet)}
                          >
                            {selected ? 'Remove from Quotation' : 'Add to Quotation'}
                          </Button>
                        ) : (
                          <Link to={ROUTES.costingItemWorkspace(item.rfqItemId, approvedSummary?.id)}>
                            <Button type="button" size="sm" variant="outline">
                              Inspect Costing
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>

                    {selected && fullSheet && (
                      <div className="space-y-3 border-t border-[#E5E2DA] pt-3">
                        <div className="flex flex-wrap items-center gap-4 text-xs text-[#5C5F66]">
                          <span className="inline-flex items-center gap-1 font-medium text-[#1E1F22]">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                            DFM {fullSheet.engineeringSnapshotJson.dfmNumber}
                          </span>
                          <span>
                            Costing Hash:{' '}
                            <strong className="font-mono text-[#1E1F22]">
                              {fullSheet.calculationHash?.slice(0, 12) ?? '—'}…
                            </strong>
                          </span>
                        </div>

                        {fullSheet.quantityBreaks.length > 0 && (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-[#1E1F22]">
                              Quantity Break Tier
                            </label>
                            <select
                              aria-label={`Quantity break for item ${item.customerPartNumber}`}
                              value={selected.costingQuantityBreakId}
                              onChange={(e) =>
                                handleSelectBreak(item.rfqItemId, e.target.value, fullSheet)
                              }
                              className="w-full rounded-md border border-[#D4D0C5] bg-white px-3 py-2 text-sm text-[#1E1F22]"
                            >
                              <option value="">Custom Quantity / Manual Price</option>
                              {fullSheet.quantityBreaks.map((brk) => (
                                <option key={brk.id} value={brk.id}>
                                  Tier {brk.tierOrder}: {brk.minQty}–{brk.maxQty ?? '∞'} (Ref{' '}
                                  {brk.referenceQty} {item.uom}) • {brk.sellingPricePerUnit ?? '—'}
                                  /unit{brk.isPrimaryRfqTier ? ' [Primary]' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-5">
                          <Input
                            label={`Quoted Qty (${item.uom})`}
                            value={selected.quotedQuantity}
                            onChange={(e) =>
                              updateLineField(item.rfqItemId, 'quotedQuantity', e.target.value)
                            }
                          />
                          <Input
                            label="Unit Selling Price"
                            value={selected.unitSellingPrice}
                            onChange={(e) =>
                              updateLineField(item.rfqItemId, 'unitSellingPrice', e.target.value)
                            }
                          />
                          <Input
                            label="Line Discount %"
                            value={selected.lineDiscountPct}
                            onChange={(e) =>
                              updateLineField(item.rfqItemId, 'lineDiscountPct', e.target.value)
                            }
                          />
                          <Input
                            label="HSN / SAC"
                            disabled={taxRegime === 'NONE'}
                            value={selected.hsnSacCode}
                            onChange={(e) =>
                              updateLineField(item.rfqItemId, 'hsnSacCode', e.target.value)
                            }
                          />
                          <Input
                            label="Line GST %"
                            disabled={taxRegime === 'NONE'}
                            value={selected.gstRatePct}
                            onChange={(e) =>
                              updateLineField(item.rfqItemId, 'gstRatePct', e.target.value)
                            }
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                          <Input
                            label="One-Time Tooling"
                            value={selected.oneTimeToolingAmount}
                            onChange={(e) =>
                              updateLineField(
                                item.rfqItemId,
                                'oneTimeToolingAmount',
                                e.target.value,
                              )
                            }
                          />
                          <Input
                            label="Tooling HSN/SAC"
                            disabled={taxRegime === 'NONE'}
                            value={selected.oneTimeToolingHsnSac}
                            onChange={(e) =>
                              updateLineField(
                                item.rfqItemId,
                                'oneTimeToolingHsnSac',
                                e.target.value,
                              )
                            }
                          />
                          <Input
                            label="One-Time Other Charges"
                            value={selected.oneTimeChargesAmount}
                            onChange={(e) =>
                              updateLineField(
                                item.rfqItemId,
                                'oneTimeChargesAmount',
                                e.target.value,
                              )
                            }
                          />
                          <Input
                            label="Charges HSN/SAC"
                            disabled={taxRegime === 'NONE'}
                            value={selected.oneTimeChargesHsnSac}
                            onChange={(e) =>
                              updateLineField(
                                item.rfqItemId,
                                'oneTimeChargesHsnSac',
                                e.target.value,
                              )
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card
          title="Step 3 — Currency, Tax Classification & Commercial Header"
          subtitle="Backend computes GST splits (CGST+SGST vs IGST), header discounts, and deterministic BigInt totals on save."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Currency Code"
              maxLength={3}
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
            />
            <Input
              label="FX Rate to INR"
              disabled={currencyCode.trim().toUpperCase() === 'INR'}
              value={currencyCode.trim().toUpperCase() === 'INR' ? '1.000000' : exchangeRateToInr}
              onChange={(e) => setExchangeRateToInr(e.target.value)}
            />
            <Input
              label="Validity Days"
              type="number"
              min={1}
              max={3650}
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
            />
            <Input
              label="Rounding Step"
              value={roundingStep}
              onChange={(e) => setRoundingStep(e.target.value)}
            />

            <Select
              label="Tax Regime"
              value={taxRegime}
              onChange={(e) => setTaxRegime(e.target.value as QuotationTaxRegime)}
              options={QUOTATION_TAX_REGIMES.map((r) => ({ value: r, label: r }))}
            />

            <Select
              label="GST Supply Type"
              disabled={taxRegime === 'NONE'}
              value={gstSupplyType}
              onChange={(e) => setGstSupplyType(e.target.value as QuotationGstSupplyType)}
              options={QUOTATION_GST_SUPPLY_TYPES.map((st) => ({
                value: st,
                label: formatQuotationLabel(st),
              }))}
            />

            <Input
              label="Place of Supply State"
              disabled={taxRegime === 'NONE'}
              value={placeOfSupplyState}
              onChange={(e) => setPlaceOfSupplyState(e.target.value)}
            />

            <Input
              label="Supply Type Override Reason"
              value={supplyTypeOverrideReason}
              onChange={(e) => setSupplyTypeOverrideReason(e.target.value)}
            />

            <Select
              label="Header Discount Type"
              value={headerDiscountType}
              onChange={(e) => setHeaderDiscountType(e.target.value as QuotationDiscountType)}
              options={QUOTATION_DISCOUNT_TYPES.map((dt) => ({
                value: dt,
                label: formatQuotationLabel(dt),
              }))}
            />

            <Input
              label="Header Discount Value"
              disabled={headerDiscountType === 'NONE'}
              value={headerDiscountType === 'NONE' ? '0.0000' : headerDiscountValue}
              onChange={(e) => setHeaderDiscountValue(e.target.value)}
            />

            <div className="md:col-span-2">
              <Input
                label="Internal Notes"
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
              />
            </div>
          </div>
        </Card>

        <Card
          title={`Step 4 — Commercial Terms (${terms.length})`}
          subtitle="Both PAYMENT and DELIVERY clauses are enforced by backend before submitting, approving, or issuing."
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() =>
                setTerms((prev) => [
                  ...prev,
                  {
                    clauseOrder: prev.length + 1,
                    category: 'GENERAL',
                    title: 'Additional Clause',
                    body: '',
                  },
                ])
              }
            >
              Add Clause
            </Button>
          }
        >
          <div className="space-y-3">
            {terms.map((term, idx) => (
              <div
                key={`${idx}-${term.category}`}
                className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                    <Select
                      label="Category"
                      value={term.category}
                      onChange={(e) =>
                        setTerms((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, category: e.target.value as QuotationTermCategory }
                              : row,
                          ),
                        )
                      }
                      options={QUOTATION_TERM_CATEGORIES.map((c) => ({
                        value: c,
                        label: formatQuotationLabel(c),
                      }))}
                    />
                    <div className="sm:col-span-2">
                      <Input
                        label="Clause Title"
                        value={term.title}
                        onChange={(e) =>
                          setTerms((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                          )
                        }
                      />
                    </div>
                  </div>
                  {terms.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                      onClick={() => setTerms((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </Button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={term.body}
                  onChange={(e) =>
                    setTerms((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, body: e.target.value } : row)),
                    )
                  }
                  className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-xs text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
                />
              </div>
            ))}
          </div>
        </Card>

        <div className="flex items-center justify-between rounded-lg border border-[#E5E2DA] bg-white px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-[#5C5F66]">
            <Lock className="h-3.5 w-3.5" />
            Creating this quotation snapshots approved Costing & DFM baselines into a DRAFT revision.
          </div>
          <div className="flex items-center gap-2">
            <Link to={ROUTES.QUOTATIONS}>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </Link>
            <Button
              type="submit"
              variant="primary"
              leftIcon={<FileCheck2 className="h-4 w-4" />}
              isLoading={createQuotation.isPending}
            >
              Create Quotation Draft
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
