import {
  ArrowLeft,
  Building2,
  Edit2,
  FileText,
  Landmark,
  MapPin,
  Phone,
  Power,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Modal } from '@/components/ui';
import { hasAllPermissions, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import {
  CustomerStatusBadge,
  CustomerTypeBadge,
} from '../components/CustomerBadges';
import { formatCustomerTimestamp } from '../utils/customerFormat';
import { CustomerContactsSection } from '../components/CustomerContactsSection';
import { CustomerDocumentsSection } from '../components/CustomerDocumentsSection';
import { CustomerRelatedRecordsSection } from '../components/CustomerRelatedRecordsSection';
import { useCustomerDetailQuery, useUpdateCustomerMutation } from '../hooks/useCustomers';
import { getSafeCustomerErrorMessage } from '../utils/customerApiError';

type DetailTab = 'overview' | 'contacts' | 'documents' | 'commercial';

function DetailField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">{label}</dt>
      <dd className={cn('mt-0.5 text-sm text-[#1E1F22]', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

export function CustomerDetailPage() {
  const { customerId = '' } = useParams<{ customerId: string }>();
  const user = useAuthStore((s) => s.user);

  const canCreate = hasPermission(user, 'crm.customers.create');
  const canUpdate = hasPermission(user, 'crm.customers.update');
  const canReadDocs = hasAllPermissions(user, ['crm.customers.read', 'documents.files.read']);
  const canUploadDocs = hasAllPermissions(user, ['crm.customers.read', 'documents.files.upload']);
  const canDeleteDocs = hasAllPermissions(user, ['crm.customers.read', 'documents.files.delete']);
  const canReadEnquiries = hasPermission(user, 'enquiries.records.read');
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadQuotations = hasPermission(user, 'quotations.records.read');
  const canReadSalesOrders = hasPermission(user, 'sales_orders.records.read');

  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [statusModalOpen, setStatusModalOpen] = useState(false);

  const {
    data: customer,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useCustomerDetailQuery(customerId);
  const updateCustomerMutation = useUpdateCustomerMutation(customerId);

  if (isLoading) {
    return <LoadingState label="Loading customer profile..." />;
  }

  if (isError || !customer) {
    return (
      <ErrorState
        message={getSafeCustomerErrorMessage(error, 'Customer record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  const activePrimaryContact =
    customer.contacts.find((c) => c.isPrimary && c.isActive) ??
    customer.contacts.find((c) => c.isActive) ??
    null;

  const hasRelatedCommercialAccess =
    canReadEnquiries || canReadRfqs || canReadQuotations || canReadSalesOrders;

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'contacts', label: `Contacts (${customer.contacts.length})` },
    { id: 'documents', label: 'Documents' },
    ...(hasRelatedCommercialAccess
      ? [{ id: 'commercial' as const, label: 'Related Commercial' }]
      : []),
  ];

  const handleToggleActiveConfirm = async () => {
    await updateCustomerMutation.mutateAsync({ isActive: !customer.isActive });
    setStatusModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${customer.name} (${customer.customerCode})`}
        description={customer.legalName || 'Registered Customer Master Record'}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Customers', to: ROUTES.CUSTOMERS },
          { label: customer.customerCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CustomerTypeBadge customerType={customer.customerType} />
            <CustomerStatusBadge isActive={customer.isActive} />
            <Link to={ROUTES.CUSTOMERS}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              isLoading={isFetching && !isLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {canUpdate && (
              <>
                <Link to={ROUTES.customerEdit(customer.id)}>
                  <Button variant="primary" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                    Edit Customer
                  </Button>
                </Link>
                <Button
                  variant={customer.isActive ? 'danger' : 'secondary'}
                  size="sm"
                  leftIcon={<Power className="h-3.5 w-3.5" />}
                  onClick={() => setStatusModalOpen(true)}
                >
                  {customer.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </>
            )}
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Customer details sections"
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
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B800]',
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
            <Card
              title="Customer Overview"
              actions={<Building2 className="h-4 w-4 text-[#5C5F66]" />}
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField label="Customer Code" value={customer.customerCode} mono />
                <DetailField label="Customer Name" value={customer.name} />
                <DetailField label="Legal Name" value={customer.legalName || '—'} />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Customer Type
                  </dt>
                  <dd className="mt-1">
                    <CustomerTypeBadge customerType={customer.customerType} />
                  </dd>
                </div>
                <DetailField label="Default Currency" value={customer.currency} mono />
                <DetailField label="Payment Terms" value={customer.paymentTerms || '—'} />
                <DetailField
                  label="Credit Days"
                  value={customer.creditDays !== null ? `${customer.creditDays} days` : '—'}
                />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Account Status
                  </dt>
                  <dd className="mt-1">
                    <CustomerStatusBadge isActive={customer.isActive} />
                  </dd>
                </div>
              </dl>
            </Card>

            <Card
              title="Business & Statutory Information"
              actions={<Landmark className="h-4 w-4 text-[#5C5F66]" />}
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField label="GSTIN" value={customer.gstin || '—'} mono />
                <DetailField label="PAN" value={customer.pan || '—'} mono />
                <DetailField
                  label="Tax Registration No."
                  value={customer.taxRegistrationNumber || '—'}
                  mono
                />
                <DetailField
                  label="Last Updated"
                  value={formatCustomerTimestamp(customer.updatedAt)}
                />
                <DetailField
                  label="Created At"
                  value={formatCustomerTimestamp(customer.createdAt)}
                />
              </dl>
            </Card>
          </div>

          <Card
            title="Primary Contact"
            subtitle="Active primary contact shown first for commercial correspondence"
            actions={
              <Button size="sm" variant="outline" onClick={() => setActiveTab('contacts')}>
                Manage Contacts ({customer.contacts.length})
              </Button>
            }
          >
            {activePrimaryContact ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-[#5C5F66]" />
                    <span className="font-bold text-[#1E1F22]">{activePrimaryContact.name}</span>
                    {activePrimaryContact.isPrimary && <Badge tone="gold">Primary</Badge>}
                  </div>
                  <p className="text-xs text-[#5C5F66]">
                    {[
                      activePrimaryContact.designation,
                      activePrimaryContact.email,
                      activePrimaryContact.phone,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'No contact channels recorded'}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#5C5F66]">
                No active contact has been assigned yet. Open the Contacts tab to add one.
              </p>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card
              title="Billing Address"
              actions={<MapPin className="h-4 w-4 text-[#5C5F66]" />}
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <DetailField label="Street Address" value={customer.billingAddress || '—'} />
                </div>
                <DetailField label="City" value={customer.billingCity || '—'} />
                <DetailField label="State" value={customer.billingState || '—'} />
                <DetailField label="Postal / PIN Code" value={customer.billingPostalCode || '—'} mono />
                <DetailField label="Country" value={customer.billingCountry || '—'} />
              </dl>
            </Card>

            <Card
              title="Shipping Address"
              actions={<FileText className="h-4 w-4 text-[#5C5F66]" />}
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <DetailField label="Street Address" value={customer.shippingAddress || '—'} />
                </div>
                <DetailField label="City" value={customer.shippingCity || '—'} />
                <DetailField label="State" value={customer.shippingState || '—'} />
                <DetailField
                  label="Postal / PIN Code"
                  value={customer.shippingPostalCode || '—'}
                  mono
                />
                <DetailField label="Country" value={customer.shippingCountry || '—'} />
              </dl>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'contacts' && (
        <CustomerContactsSection
          customerId={customer.id}
          initialContacts={customer.contacts}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
      )}

      {activeTab === 'documents' && (
        <CustomerDocumentsSection
          customerId={customer.id}
          canReadDocuments={canReadDocs}
          canUploadDocuments={canUploadDocs}
          canDeleteDocuments={canDeleteDocs}
        />
      )}

      {activeTab === 'commercial' && hasRelatedCommercialAccess && (
        <CustomerRelatedRecordsSection
          customerId={customer.id}
          canReadEnquiries={canReadEnquiries}
          canReadRfqs={canReadRfqs}
          canReadQuotations={canReadQuotations}
          canReadSalesOrders={canReadSalesOrders}
        />
      )}

      <Modal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        title={customer.isActive ? 'Deactivate Customer' : 'Activate Customer'}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStatusModalOpen(false)}
              disabled={updateCustomerMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={customer.isActive ? 'danger' : 'primary'}
              size="sm"
              isLoading={updateCustomerMutation.isPending}
              onClick={() => void handleToggleActiveConfirm()}
            >
              {customer.isActive ? 'Deactivate Customer' : 'Activate Customer'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#1E1F22]">
          {customer.isActive
            ? `Deactivate "${customer.name}" (${customer.customerCode})? Inactive customers cannot be selected for new enquiries, RFQs, or quotations.`
            : `Reactivate "${customer.name}" (${customer.customerCode}) for commercial workflows?`}
        </p>
      </Modal>
    </div>
  );
}
