import {
  Building2,
  Download,
  Edit2,
  FileText,
  Landmark,
  MapPin,
  Phone,
  Plus,
  Power,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import {
  useUpdateVendorStatusMutation,
  useVendorAddressMutations,
  useVendorBankMutations,
  useVendorContactMutations,
  useVendorDetailQuery,
  useVendorDocumentMutations,
} from '@/modules/vendors/hooks/useVendors';
import { vendorsService } from '@/modules/vendors/services/vendors.service';
import type {
  VendorAddressType,
  VendorDocumentCategory,
} from '@/modules/vendors/types/vendors.types';
import { useAuthStore } from '@/store/auth.store';

type DetailTab =
  | 'overview'
  | 'contacts'
  | 'addresses'
  | 'tax'
  | 'commercial'
  | 'documents'
  | 'activity';

const TABS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'addresses', label: 'Addresses' },
  { id: 'tax', label: 'Tax & Registration' },
  { id: 'commercial', label: 'Commercial Details' },
  { id: 'documents', label: 'Documents' },
  { id: 'activity', label: 'Activity History' },
];

export function VendorDetailPage() {
  const { vendorId = '' } = useParams<{ vendorId: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasAnyPermission(user, ['vendors.vendor.update', 'purchase.vendors.update']);
  const canToggleStatus = hasAnyPermission(user, [
    'vendors.vendor.activate',
    'vendors.vendor.deactivate',
    'vendors.vendor.update',
  ]);
  const canManageContacts = hasAnyPermission(user, [
    'vendors.contact.manage',
    'vendors.vendor.update',
    'purchase.vendors.update',
  ]);
  const canManageAddresses = hasAnyPermission(user, [
    'vendors.address.manage',
    'vendors.vendor.update',
    'purchase.vendors.update',
  ]);
  const canUploadDocs = hasAnyPermission(user, [
    'vendors.document.upload',
    'documents.files.upload',
  ]);
  const canDeleteDocs = hasAnyPermission(user, [
    'vendors.document.delete',
    'documents.files.delete',
  ]);
  const canManageBank = hasAnyPermission(user, ['vendors.bank_details.manage']);
  const canReadPo = hasAnyPermission(user, ['purchase.orders.read']);
  const canReadGrn = hasAnyPermission(user, ['purchase.grn.read']);

  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const { data: vendor, isLoading, isError, error, refetch } = useVendorDetailQuery(vendorId);
  const statusMutation = useUpdateVendorStatusMutation(vendorId);
  const { addContact, deleteContact } = useVendorContactMutations(vendorId);
  const { addAddress, deleteAddress } = useVendorAddressMutations(vendorId);
  const { uploadDocument, deleteDocument } = useVendorDocumentMutations(vendorId);
  const { addBankAccount, deleteBankAccount } = useVendorBankMutations(vendorId);

  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusReason, setStatusReason] = useState('');

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactDesignation, setContactDesignation] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMobile, setContactMobile] = useState('');
  const [contactPrimary, setContactPrimary] = useState(false);
  const [contactErrors, setContactErrors] = useState<{ name?: string; email?: string }>({});

  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressType, setAddressType] = useState<VendorAddressType>('BILLING');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressState, setAddressState] = useState('');
  const [addressPin, setAddressPin] = useState('');
  const [addressDefault, setAddressDefault] = useState(false);
  const [addressErrors, setAddressErrors] = useState<{
    addressLine1?: string;
    city?: string;
    state?: string;
    pinCode?: string;
  }>({});

  const [docCategory, setDocCategory] = useState<VendorDocumentCategory>('GST_CERTIFICATE');
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankName, setBankName] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [bankErrors, setBankErrors] = useState<{
    bankName?: string;
    accountHolderName?: string;
    accountNumber?: string;
    ifscCode?: string;
  }>({});

  if (isLoading) return <LoadingState label="Loading vendor profile..." />;
  if (isError || !vendor) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Vendor not found'}
        onRetry={() => void refetch()}
      />
    );
  }

  const handleStatusConfirm = async () => {
    const nextStatus = vendor.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await statusMutation.mutateAsync({ status: nextStatus, reason: statusReason || null });
    setStatusReason('');
    setStatusModalOpen(false);
  };

  const handleAddContact = async () => {
    const nextErrors: typeof contactErrors = {};
    if (!contactName.trim()) nextErrors.name = 'Contact name is required';
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      nextErrors.email = 'Enter a valid email address';
    }
    setContactErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    await addContact.mutateAsync({
      name: contactName.trim(),
      designation: contactDesignation.trim() || null,
      department: null,
      email: contactEmail.trim() || null,
      mobile: contactMobile.trim() || null,
      alternatePhone: null,
      isPrimary: contactPrimary,
      remarks: null,
    });
    setContactName('');
    setContactDesignation('');
    setContactEmail('');
    setContactMobile('');
    setContactPrimary(false);
    setContactErrors({});
    setContactModalOpen(false);
  };

  const handleAddAddress = async () => {
    const nextErrors: typeof addressErrors = {};
    if (!addressLine1.trim()) nextErrors.addressLine1 = 'Address line 1 is required';
    if (!addressCity.trim()) nextErrors.city = 'City is required';
    if (!addressState.trim()) nextErrors.state = 'State is required';
    if (!addressPin.trim()) nextErrors.pinCode = 'PIN code is required';
    setAddressErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    await addAddress.mutateAsync({
      addressType,
      addressLine1: addressLine1.trim(),
      addressLine2: null,
      country: 'India',
      state: addressState.trim(),
      city: addressCity.trim(),
      district: null,
      pinCode: addressPin.trim(),
      isDefault: addressDefault,
    });
    setAddressLine1('');
    setAddressCity('');
    setAddressState('');
    setAddressPin('');
    setAddressDefault(false);
    setAddressErrors({});
    setAddressModalOpen(false);
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = typeof reader.result === 'string' ? reader.result : '';
      await uploadDocument.mutateAsync({
        documentCategory: docCategory,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleAddBank = async () => {
    const nextErrors: typeof bankErrors = {};
    if (!bankName.trim()) nextErrors.bankName = 'Bank name is required';
    if (!accountHolderName.trim()) nextErrors.accountHolderName = 'Account holder name is required';
    if (!accountNumber.trim()) nextErrors.accountNumber = 'Account number is required';
    if (!ifscCode.trim()) nextErrors.ifscCode = 'IFSC code is required';
    setBankErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    await addBankAccount.mutateAsync({
      bankName: bankName.trim(),
      accountHolderName: accountHolderName.trim(),
      accountNumber: accountNumber.trim(),
      ifscCode: ifscCode.trim().toUpperCase(),
      isPrimary: vendor.bankAccounts.length === 0,
    });
    setBankName('');
    setAccountHolderName('');
    setAccountNumber('');
    setIfscCode('');
    setBankErrors({});
    setBankModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${vendor.displayName} (${vendor.vendorCode})`}
        description={vendor.legalName}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Vendors', to: ROUTES.VENDORS },
          { label: vendor.vendorCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={vendor.status === 'ACTIVE' ? 'success' : 'danger'}>
              {vendor.status}
            </Badge>
            {canUpdate && (
              <Link to={ROUTES.vendorEdit(vendor.id)}>
                <Button variant="outline" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                  Edit
                </Button>
              </Link>
            )}
            {canToggleStatus && (
              <Button
                variant={vendor.status === 'ACTIVE' ? 'danger' : 'primary'}
                size="sm"
                leftIcon={<Power className="h-3.5 w-3.5" />}
                onClick={() => setStatusModalOpen(true)}
              >
                {vendor.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-[#1E1F22] text-white'
                : 'bg-white text-[#5C5F66] hover:bg-[#F5F4F0]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <Card title="Basic Information" actions={<Building2 className="h-4 w-4 text-[#5C5F66]" />}>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-[#5C5F66]">Vendor Code</dt>
              <dd className="font-mono font-semibold text-[#1E1F22]">{vendor.vendorCode}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Category</dt>
              <dd className="font-medium text-[#1E1F22]">{vendor.category?.name || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Vendor Type</dt>
              <dd className="font-medium text-[#1E1F22]">{vendor.vendorType.replace(/_/g, ' ')}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Website</dt>
              <dd className="font-medium text-[#1E1F22]">{vendor.website || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Registration Date</dt>
              <dd className="font-medium text-[#1E1F22]">
                {vendor.registrationDate
                  ? new Date(vendor.registrationDate).toLocaleDateString()
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Description</dt>
              <dd className="text-[#1E1F22]">{vendor.description || '—'}</dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-[#5C5F66]">Internal Remarks</dt>
              <dd className="text-[#1E1F22]">{vendor.remarks || '—'}</dd>
            </div>
          </dl>

          {vendor.procurementSummary && (canReadPo || canReadGrn) && (
            <div className="mt-6 border-t border-[#E5E2DA] pt-4">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Procurement &amp; GRN Linkage (Module 15)
              </h4>
              <div className="mb-3 grid grid-cols-3 gap-3 text-xs">
                {canReadPo && vendor.procurementSummary.totalPurchaseOrders !== null && (
                  <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5">
                    <div className="text-[#5C5F66]">Total POs</div>
                    <div className="mt-0.5 text-base font-semibold text-[#1E1F22]">
                      {vendor.procurementSummary.totalPurchaseOrders}
                    </div>
                  </div>
                )}
                {canReadPo && vendor.procurementSummary.activePurchaseOrders !== null && (
                  <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5">
                    <div className="text-[#5C5F66]">Active POs</div>
                    <div className="mt-0.5 text-base font-semibold text-blue-700">
                      {vendor.procurementSummary.activePurchaseOrders}
                    </div>
                  </div>
                )}
                {canReadGrn && vendor.procurementSummary.totalGrns !== null && (
                  <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5">
                    <div className="text-[#5C5F66]">GRNs Recorded</div>
                    <div className="mt-0.5 text-base font-semibold text-[#1E1F22]">
                      {vendor.procurementSummary.totalGrns}
                    </div>
                  </div>
                )}
              </div>
              {canReadPo && vendor.procurementSummary.recentPurchaseOrders.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  {vendor.procurementSummary.recentPurchaseOrders.map((po) => (
                    <div
                      key={po.id}
                      className="flex flex-wrap items-center justify-between rounded border border-[#EEECE6] px-3 py-1.5"
                    >
                      <Link
                        to={ROUTES.procurementPoDetail(po.id)}
                        className="font-semibold text-[#1E1F22] hover:underline"
                      >
                        {po.poNumber}
                      </Link>
                      <span className="text-[#5C5F66]">
                        {po.orderDate} · {po.currencyCode} {po.grandTotalAmount} ·{' '}
                        {po.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'contacts' && (
        <Card
          title={`Contacts (${vendor.contacts.length})`}
          actions={
            canManageContacts && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setContactModalOpen(true)}
              >
                Add Contact
              </Button>
            )
          }
        >
          {vendor.contacts.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No contacts recorded for this vendor.</p>
          ) : (
            <div className="divide-y divide-[#E5E2DA]">
              {vendor.contacts.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-semibold text-[#1E1F22]">
                      <Phone className="h-3.5 w-3.5 text-[#5C5F66]" />
                      <span>{c.name}</span>
                      {c.isPrimary && <Badge tone="gold">Primary</Badge>}
                    </div>
                    <div className="text-xs text-[#5C5F66]">
                      {c.designation || '—'} · {c.email || '—'} · {c.mobile || '—'}
                    </div>
                  </div>
                  {canManageContacts && (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => void deleteContact.mutateAsync(c.id)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'addresses' && (
        <Card
          title={`Addresses (${vendor.addresses.length})`}
          actions={
            canManageAddresses && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setAddressModalOpen(true)}
              >
                Add Address
              </Button>
            )
          }
        >
          {vendor.addresses.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No addresses recorded for this vendor.</p>
          ) : (
            <div className="divide-y divide-[#E5E2DA]">
              {vendor.addresses.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-semibold text-[#1E1F22]">
                      <MapPin className="h-3.5 w-3.5 text-[#5C5F66]" />
                      <span>{a.addressType}</span>
                      {a.isDefault && <Badge tone="gold">Default</Badge>}
                    </div>
                    <div className="text-xs text-[#5C5F66]">
                      {a.addressLine1}, {a.city}, {a.state} - {a.pinCode}, {a.country}
                    </div>
                  </div>
                  {canManageAddresses && (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => void deleteAddress.mutateAsync(a.id)}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'tax' && (
        <Card title="Tax & Statutory Registration">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-[#5C5F66]">GSTIN</dt>
              <dd className="font-mono font-semibold text-[#1E1F22]">{vendor.gstin || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">PAN</dt>
              <dd className="font-mono font-semibold text-[#1E1F22]">{vendor.pan || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">CIN</dt>
              <dd className="font-mono text-[#1E1F22]">{vendor.cin || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">MSME Registration</dt>
              <dd className="text-[#1E1F22]">
                {vendor.msmeNumber ? `${vendor.msmeNumber} (${vendor.msmeCategory ?? 'N/A'})` : '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-[#5C5F66]">Other Registrations</dt>
              <dd className="text-[#1E1F22]">{vendor.otherRegistrations || '—'}</dd>
            </div>
          </dl>
        </Card>
      )}

      {activeTab === 'commercial' && (
        <div className="space-y-6">
          <Card title="Commercial Terms">
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs text-[#5C5F66]">Default Currency</dt>
                <dd className="font-semibold text-[#1E1F22]">{vendor.defaultCurrency}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Payment Terms</dt>
                <dd className="text-[#1E1F22]">{vendor.paymentTerms || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Credit Period</dt>
                <dd className="text-[#1E1F22]">{vendor.creditPeriodDays} days</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Preferred Payment Method</dt>
                <dd className="text-[#1E1F22]">{vendor.preferredPaymentMethod || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">TDS Applicable</dt>
                <dd className="text-[#1E1F22]">{vendor.tdsApplicable ? 'Yes' : 'No'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5C5F66]">Tax Info</dt>
                <dd className="text-[#1E1F22]">{vendor.taxInfo || '—'}</dd>
              </div>
            </dl>
          </Card>

          <Card
            title="Banking Information"
            subtitle="Account numbers are masked unless authorized with bank_details.view"
            actions={
              canManageBank && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Landmark className="h-3.5 w-3.5" />}
                  onClick={() => setBankModalOpen(true)}
                >
                  Add Bank Account
                </Button>
              )
            }
          >
            {vendor.bankAccounts.length === 0 ? (
              <p className="text-sm text-[#5C5F66]">No bank accounts recorded.</p>
            ) : (
              <div className="divide-y divide-[#E5E2DA]">
                {vendor.bankAccounts.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold text-[#1E1F22]">
                        {b.bankName} · {b.accountHolderName}
                      </div>
                      <div className="font-mono text-xs text-[#5C5F66]">
                        A/C: {b.accountNumber} · IFSC: {b.ifscCode}
                      </div>
                    </div>
                    {canManageBank && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void deleteBankAccount.mutateAsync(b.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'documents' && (
        <Card
          title={`Vendor Documents (${vendor.documents.length})`}
          actions={
            canUploadDocs && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Document Category"
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value as VendorDocumentCategory)}
                  className="h-8 rounded-md border border-[#E5E2DA] bg-white px-2 text-xs"
                >
                  <option value="GST_CERTIFICATE">GST Certificate</option>
                  <option value="PAN_CARD">PAN Card</option>
                  <option value="MSME_CERTIFICATE">MSME Certificate</option>
                  <option value="COMPANY_REGISTRATION">Company Registration</option>
                  <option value="BANK_DETAILS">Bank Details</option>
                  <option value="OTHER">Other</option>
                </select>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#F5B800] px-3 py-1.5 text-xs font-semibold text-[#1E1F22] hover:bg-[#E0A800]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload</span>
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
            )
          }
        >
          {vendor.documents.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No documents uploaded yet.</p>
          ) : (
            <div className="divide-y divide-[#E5E2DA]">
              {vendor.documents.map((doc) => (
                <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-2.5">
                    <FileText className="h-4 w-4 text-[#5C5F66]" />
                    <div>
                      <div className="text-sm font-medium text-[#1E1F22]">
                        {doc.originalFileName}
                      </div>
                      <div className="text-xs text-[#5C5F66]">
                        {doc.documentCategory.replace(/_/g, ' ')} ·{' '}
                        {Math.round(doc.sizeBytes / 1024)} KB ·{' '}
                        {new Date(doc.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      onClick={() =>
                        void vendorsService.downloadDocument(doc.id, doc.originalFileName)
                      }
                    >
                      Download
                    </Button>
                    {canDeleteDocs && (
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => void deleteDocument.mutateAsync(doc.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'activity' && (
        <Card title="Audit & Activity History">
          {vendor.activityHistory.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No audit history recorded.</p>
          ) : (
            <div className="divide-y divide-[#E5E2DA]">
              {vendor.activityHistory.map((item) => (
                <div key={item.id} className="py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="gold">{item.action}</Badge>
                    <span className="font-medium text-[#1E1F22]">
                      {item.actorEmail || 'System'}
                    </span>
                    <span className="text-[#8E929B]">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <Modal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        title={vendor.status === 'ACTIVE' ? 'Deactivate Vendor' : 'Activate Vendor'}
      >
        <div className="space-y-4">
          <Input
            label="Reason (Optional)"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setStatusModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={vendor.status === 'ACTIVE' ? 'danger' : 'primary'}
              isLoading={statusMutation.isPending}
              onClick={() => void handleStatusConfirm()}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={contactModalOpen}
        onClose={() => {
          setContactErrors({});
          setContactModalOpen(false);
        }}
        title="Add Vendor Contact"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddContact();
          }}
          className="space-y-3"
          noValidate
        >
          <Input
            label="Contact Name *"
            value={contactName}
            error={contactErrors.name}
            onBlur={() =>
              setContactErrors((prev) => ({
                ...prev,
                name: contactName.trim() ? undefined : 'Contact name is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setContactName(val);
              if (contactErrors.name && val.trim()) {
                setContactErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
          />
          <Input
            label="Designation"
            value={contactDesignation}
            onChange={(e) => setContactDesignation(e.target.value)}
          />
          <Input
            label="Email"
            type="email"
            value={contactEmail}
            error={contactErrors.email}
            onChange={(e) => {
              setContactEmail(e.target.value);
              if (contactErrors.email) {
                setContactErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
          />
          <Input
            label="Mobile"
            value={contactMobile}
            onChange={(e) => setContactMobile(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={contactPrimary}
              onChange={(e) => setContactPrimary(e.target.checked)}
              className="h-4 w-4 accent-[#F5B800]"
            />
            Set as Primary Contact
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setContactErrors({});
                setContactModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={addContact.isPending}>
              Save Contact
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={addressModalOpen}
        onClose={() => {
          setAddressErrors({});
          setAddressModalOpen(false);
        }}
        title="Add Vendor Address"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddAddress();
          }}
          className="space-y-3"
          noValidate
        >
          <Select
            label="Address Type"
            value={addressType}
            onChange={(e) => setAddressType(e.target.value as VendorAddressType)}
            options={[
              { value: 'REGISTERED', label: 'Registered' },
              { value: 'BILLING', label: 'Billing' },
              { value: 'OFFICE', label: 'Office' },
              { value: 'OTHER', label: 'Other' },
            ]}
          />
          <Input
            label="Address Line 1 *"
            value={addressLine1}
            error={addressErrors.addressLine1}
            onBlur={() =>
              setAddressErrors((prev) => ({
                ...prev,
                addressLine1: addressLine1.trim() ? undefined : 'Address line 1 is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setAddressLine1(val);
              if (addressErrors.addressLine1 && val.trim()) {
                setAddressErrors((prev) => ({ ...prev, addressLine1: undefined }));
              }
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="City *"
              value={addressCity}
              error={addressErrors.city}
              onBlur={() =>
                setAddressErrors((prev) => ({
                  ...prev,
                  city: addressCity.trim() ? undefined : 'City is required',
                }))
              }
              onChange={(e) => {
                const val = e.target.value;
                setAddressCity(val);
                if (addressErrors.city && val.trim()) {
                  setAddressErrors((prev) => ({ ...prev, city: undefined }));
                }
              }}
            />
            <Input
              label="State *"
              value={addressState}
              error={addressErrors.state}
              onBlur={() =>
                setAddressErrors((prev) => ({
                  ...prev,
                  state: addressState.trim() ? undefined : 'State is required',
                }))
              }
              onChange={(e) => {
                const val = e.target.value;
                setAddressState(val);
                if (addressErrors.state && val.trim()) {
                  setAddressErrors((prev) => ({ ...prev, state: undefined }));
                }
              }}
            />
          </div>
          <Input
            label="PIN Code *"
            value={addressPin}
            error={addressErrors.pinCode}
            onBlur={() =>
              setAddressErrors((prev) => ({
                ...prev,
                pinCode: addressPin.trim() ? undefined : 'PIN code is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setAddressPin(val);
              if (addressErrors.pinCode && val.trim()) {
                setAddressErrors((prev) => ({ ...prev, pinCode: undefined }));
              }
            }}
          />
          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={addressDefault}
              onChange={(e) => setAddressDefault(e.target.checked)}
              className="h-4 w-4 accent-[#F5B800]"
            />
            Default for Address Type
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddressErrors({});
                setAddressModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={addAddress.isPending}>
              Save Address
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={bankModalOpen}
        onClose={() => {
          setBankErrors({});
          setBankModalOpen(false);
        }}
        title="Add Vendor Bank Account"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddBank();
          }}
          className="space-y-3"
          noValidate
        >
          <Input
            label="Bank Name *"
            value={bankName}
            error={bankErrors.bankName}
            onBlur={() =>
              setBankErrors((prev) => ({
                ...prev,
                bankName: bankName.trim() ? undefined : 'Bank name is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setBankName(val);
              if (bankErrors.bankName && val.trim()) {
                setBankErrors((prev) => ({ ...prev, bankName: undefined }));
              }
            }}
          />
          <Input
            label="Account Holder Name *"
            value={accountHolderName}
            error={bankErrors.accountHolderName}
            onBlur={() =>
              setBankErrors((prev) => ({
                ...prev,
                accountHolderName: accountHolderName.trim()
                  ? undefined
                  : 'Account holder name is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setAccountHolderName(val);
              if (bankErrors.accountHolderName && val.trim()) {
                setBankErrors((prev) => ({ ...prev, accountHolderName: undefined }));
              }
            }}
          />
          <Input
            label="Account Number *"
            value={accountNumber}
            error={bankErrors.accountNumber}
            onBlur={() =>
              setBankErrors((prev) => ({
                ...prev,
                accountNumber: accountNumber.trim() ? undefined : 'Account number is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value;
              setAccountNumber(val);
              if (bankErrors.accountNumber && val.trim()) {
                setBankErrors((prev) => ({ ...prev, accountNumber: undefined }));
              }
            }}
          />
          <Input
            label="IFSC Code *"
            placeholder="HDFC0001234"
            value={ifscCode}
            error={bankErrors.ifscCode}
            onBlur={() =>
              setBankErrors((prev) => ({
                ...prev,
                ifscCode: ifscCode.trim() ? undefined : 'IFSC code is required',
              }))
            }
            onChange={(e) => {
              const val = e.target.value.toUpperCase();
              setIfscCode(val);
              if (bankErrors.ifscCode && val.trim()) {
                setBankErrors((prev) => ({ ...prev, ifscCode: undefined }));
              }
            }}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setBankErrors({});
                setBankModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={addBankAccount.isPending}>
              Save Bank Account
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
