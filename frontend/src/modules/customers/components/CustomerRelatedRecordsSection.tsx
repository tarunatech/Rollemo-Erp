import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { SalesOrderStatusBadge } from '@/modules/sales-orders/components/SalesOrderBadges';
import { useSalesOrdersByCustomerQuery } from '@/modules/sales-orders/hooks/useSalesOrders';
import { useAuthStore } from '@/store/auth.store';
import { useCustomerRelatedRecordsQuery } from '../hooks/useCustomers';
import { getSafeCustomerErrorMessage } from '../utils/customerApiError';
import { formatCustomerTimestamp } from '../utils/customerFormat';

interface CustomerRelatedRecordsSectionProps {
  customerId: string;
  canReadEnquiries: boolean;
  canReadRfqs: boolean;
  canReadQuotations: boolean;
  canReadSalesOrders?: boolean;
}

export function CustomerRelatedRecordsSection({
  customerId,
  canReadEnquiries,
  canReadRfqs,
  canReadQuotations,
  canReadSalesOrders = false,
}: CustomerRelatedRecordsSectionProps) {
  const user = useAuthStore((s) => s.user);
  const canCreateQuotations = hasPermission(user, 'quotations.records.create');
  const canCreateSalesOrders = hasPermission(user, 'sales_orders.records.create');
  const effectiveCanReadSalesOrders =
    canReadSalesOrders || hasPermission(user, 'sales_orders.records.read');
  const hasAnyCommercialRead =
    canReadEnquiries || canReadRfqs || canReadQuotations || effectiveCanReadSalesOrders;
  const { data, isLoading, isError, error, refetch } = useCustomerRelatedRecordsQuery(customerId, {
    canReadEnquiries,
    canReadRfqs,
    canReadQuotations,
  });
  const salesOrdersQuery = useSalesOrdersByCustomerQuery(
    customerId,
    effectiveCanReadSalesOrders,
  );

  if (!hasAnyCommercialRead) {
    return (
      <Card title="Related Commercial Records">
        <EmptyState
          title="Commercial module read permissions required"
          description="Assign enquiries.records.read, rfqs.records.read, or quotations.records.read to inspect commercial activity for this customer."
        />
      </Card>
    );
  }

  if (isLoading) {
    return <LoadingState label="Loading related commercial records..." />;
  }

  if (isError) {
    return (
      <ErrorState
        message={getSafeCustomerErrorMessage(error, 'Failed to load related commercial records')}
        onRetry={() => void refetch()}
      />
    );
  }

  const enquiries = data?.enquiries?.data ?? [];
  const rfqs = data?.rfqs?.data ?? [];
  const quotations = data?.quotations?.data ?? [];

  return (
    <div className="space-y-5">
      {canReadEnquiries && (
        <Card
          title={`Enquiries (${data?.enquiries?.meta?.total ?? enquiries.length})`}
          subtitle="Latest customer enquiries from backend commercial records"
        >
          {enquiries.length === 0 ? (
            <EmptyState
              title="No enquiries recorded"
              description="No enquiries have been logged for this customer yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">Enquiry No.</th>
                    <th className="px-3 py-2">Subject</th>
                    <th className="px-3 py-2">Priority</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {enquiries.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <Link
                          to={ROUTES.enquiryDetail(item.id)}
                          className="text-[#9A7400] hover:underline"
                        >
                          {item.enquiryNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-[#1E1F22]">{item.subject}</td>
                      <td className="px-3 py-2">
                        <Badge tone="neutral">{item.priority}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone="info">{item.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {formatCustomerTimestamp(item.receivedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {canReadRfqs && (
        <Card
          title={`RFQs (${data?.rfqs?.meta?.total ?? rfqs.length})`}
          subtitle="Latest Requests for Quotation linked to this customer"
        >
          {rfqs.length === 0 ? (
            <EmptyState
              title="No RFQs recorded"
              description="No RFQs are linked to this customer yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">RFQ No.</th>
                    <th className="px-3 py-2">Customer Ref</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">RFQ Date</th>
                    <th className="px-3 py-2">Deadline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {rfqs.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <Link
                          to={ROUTES.rfqDetail(item.id)}
                          className="text-[#9A7400] hover:underline"
                        >
                          {item.rfqNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {item.customerRfqRef || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone="info">{item.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {formatCustomerTimestamp(item.rfqDate)}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {formatCustomerTimestamp(item.submissionDeadline)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {canReadQuotations && (
        <Card
          title={`Quotations (${data?.quotations?.meta?.total ?? quotations.length})`}
          subtitle="Latest customer quotations and commercial revisions"
          actions={
            canCreateQuotations ? (
              <Link to={ROUTES.quotationCreate({ customerId })}>
                <Button size="sm" variant="outline">
                  Create Quotation
                </Button>
              </Link>
            ) : undefined
          }
        >
          {quotations.length === 0 ? (
            <EmptyState
              title="No quotations recorded"
              description="No quotations have been prepared for this customer yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">Quotation</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Currency & Total</th>
                    <th className="px-3 py-2">Issue Date</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {quotations.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <Link
                          to={ROUTES.quotationDetail(item.id)}
                          className="text-[#9A7400] hover:underline"
                        >
                          {item.displayNumber || item.quotationNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone="gold">{item.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs font-semibold text-[#1E1F22]">
                        {item.currencyCode} {item.grandTotal}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {item.issueDate || '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link to={ROUTES.quotationDetail(item.id)}>
                          <Button size="sm" variant="outline">
                            Open Quotation
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {effectiveCanReadSalesOrders && (
        <Card
          title={`Sales Orders (${salesOrdersQuery.data?.meta?.total ?? salesOrdersQuery.data?.data.length ?? 0})`}
          subtitle="Confirmed and draft customer sales orders converted from accepted quotations"
          actions={
            canCreateSalesOrders ? (
              <Link to={ROUTES.salesOrderCreate({ customerId })}>
                <Button size="sm" variant="outline">
                  Convert Accepted Quotation
                </Button>
              </Link>
            ) : undefined
          }
        >
          {salesOrdersQuery.isLoading ? (
            <LoadingState label="Loading customer sales orders..." />
          ) : salesOrdersQuery.isError ? (
            <ErrorState
              message={getSafeCustomerErrorMessage(
                salesOrdersQuery.error,
                'Failed to load customer sales orders',
              )}
              onRetry={() => void salesOrdersQuery.refetch()}
            />
          ) : (salesOrdersQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              title="No sales orders recorded"
              description="No sales orders have been created for this customer yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">Sales Order</th>
                    <th className="px-3 py-2">Customer PO</th>
                    <th className="px-3 py-2">Source Quotation</th>
                    <th className="px-3 py-2">Grand Total</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {(salesOrdersQuery.data?.data ?? []).map((so) => (
                    <tr key={so.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <Link
                          to={ROUTES.salesOrderDetail(so.id)}
                          className="text-[#9A7400] hover:underline"
                        >
                          {so.displayNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-[#5C5F66]">
                        {so.customerPoNumber || 'Pending PO'}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-[#1E1F22]">
                        {so.quotationDisplayNumberSnapshot}
                      </td>
                      <td className="px-3 py-2 text-xs font-semibold text-[#1E1F22]">
                        {so.currencyCode} {so.grandTotal}
                      </td>
                      <td className="px-3 py-2">
                        <SalesOrderStatusBadge status={so.status} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link to={ROUTES.salesOrderDetail(so.id)}>
                          <Button size="sm" variant="outline">
                            Open Sales Order
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
