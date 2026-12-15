import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Mail, Phone, Plus, Search, Star, UserX } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import {
  useCustomerContactMutations,
  useCustomerContactsQuery,
} from '../hooks/useCustomers';
import {
  customerContactFormSchema,
  type CustomerContactFormValues,
} from '../schemas/customer.schema';
import type { CustomerContactRecord } from '../types/customers.types';
import { getSafeCustomerErrorMessage } from '../utils/customerApiError';

interface ContactModalFormProps {
  mode: 'create' | 'edit';
  initialValues: CustomerContactFormValues;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (values: CustomerContactFormValues) => Promise<void>;
}

function ContactModalForm({
  mode,
  initialValues,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: ContactModalFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CustomerContactFormValues>({
    resolver: zodResolver(customerContactFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  return (
    <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
      {serverError && (
        <div
          role="alert"
          className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {serverError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Contact Name *"
          maxLength={150}
          aria-invalid={Boolean(errors.name)}
          error={errors.name?.message}
          {...register('name')}
        />
        <Input
          label="Designation"
          maxLength={120}
          aria-invalid={Boolean(errors.designation)}
          error={errors.designation?.message}
          {...register('designation')}
        />
        <Input
          label="Email"
          type="email"
          maxLength={255}
          aria-invalid={Boolean(errors.email)}
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Phone"
          maxLength={40}
          aria-invalid={Boolean(errors.phone)}
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-1">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1E1F22]">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-[#E5E2DA] focus:ring-2 focus:ring-[#F5B800]"
            {...register('isPrimary')}
          />
          Set as Primary Contact
        </label>
        {mode === 'edit' && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-[#E5E2DA] focus:ring-2 focus:ring-[#F5B800]"
              {...register('isActive')}
            />
            Active Contact
          </label>
        )}
      </div>
      {errors.isPrimary && <p className="text-xs text-rose-600">{errors.isPrimary.message}</p>}

      <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
          {mode === 'create' ? 'Save Contact' : 'Save Changes'}
        </Button>
      </div>
    </form>
  );
}

interface CustomerContactsSectionProps {
  customerId: string;
  initialContacts: readonly CustomerContactRecord[];
  canCreate: boolean;
  canUpdate: boolean;
}

export function CustomerContactsSection({
  customerId,
  initialContacts,
  canCreate,
  canUpdate,
}: CustomerContactsSectionProps) {
  const [searchInput, setSearchInput] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const debouncedSearch = useDebounce(searchInput, 250);

  const isFiltering = Boolean(debouncedSearch) || activeFilter !== 'ALL';
  const {
    data: filteredContacts,
    isLoading,
    isError,
    error,
    refetch,
  } = useCustomerContactsQuery(customerId, {
    search: debouncedSearch || undefined,
    isActive: activeFilter === 'ALL' ? undefined : activeFilter === 'ACTIVE',
  });

  const contacts = filteredContacts ?? (isFiltering ? [] : initialContacts);

  const { createContact, updateContact, setPrimaryContact, deactivateContact } =
    useCustomerContactMutations(customerId);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<CustomerContactRecord | null>(null);
  const [deactivatingContact, setDeactivatingContact] = useState<CustomerContactRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const handleCreateSubmit = async (values: CustomerContactFormValues) => {
    setModalError(null);
    try {
      await createContact.mutateAsync({
        name: values.name.trim(),
        designation: values.designation.trim() || null,
        email: values.email.trim() ? values.email.trim().toLowerCase() : null,
        phone: values.phone.trim() || null,
        isPrimary: values.isPrimary,
        isActive: true,
      });
      setAddModalOpen(false);
    } catch (err) {
      setModalError(getSafeCustomerErrorMessage(err));
    }
  };

  const handleEditSubmit = async (values: CustomerContactFormValues) => {
    if (!editingContact) return;
    setModalError(null);
    try {
      await updateContact.mutateAsync({
        contactId: editingContact.id,
        payload: {
          name: values.name.trim(),
          designation: values.designation.trim() || null,
          email: values.email.trim() ? values.email.trim().toLowerCase() : null,
          phone: values.phone.trim() || null,
          isPrimary: values.isPrimary,
          isActive: values.isActive,
        },
      });
      setEditingContact(null);
    } catch (err) {
      setModalError(getSafeCustomerErrorMessage(err));
    }
  };

  const handleDeactivateConfirm = async () => {
    if (!deactivatingContact) return;
    await deactivateContact.mutateAsync(deactivatingContact.id);
    setDeactivatingContact(null);
  };

  return (
    <Card
      title="Customer Contacts"
      subtitle="Authorized commercial contacts; only one active contact can be primary."
      actions={
        canCreate && (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setModalError(null);
              setAddModalOpen(true);
            }}
          >
            Add Contact
          </Button>
        )
      }
    >
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
          <input
            type="text"
            aria-label="Search customer contacts"
            placeholder="Search contacts by name, email, phone, or designation..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>
        <Select
          aria-label="Filter contacts by status"
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
          options={[
            { value: 'ALL', label: 'All Contacts' },
            { value: 'ACTIVE', label: 'Active Only' },
            { value: 'INACTIVE', label: 'Inactive Only' },
          ]}
        />
      </div>

      {isLoading && contacts.length === 0 ? (
        <LoadingState label="Loading contacts..." />
      ) : isError ? (
        <ErrorState
          message={getSafeCustomerErrorMessage(error, 'Failed to load customer contacts')}
          onRetry={() => void refetch()}
        />
      ) : contacts.length === 0 ? (
        <EmptyState
          title="No customer contacts found"
          description={
            isFiltering
              ? 'Try clearing your search or status filter.'
              : 'Add a commercial or engineering contact for this customer.'
          }
        />
      ) : (
        <div className="divide-y divide-[#E5E2DA] rounded-md border border-[#E5E2DA]">
          {contacts.map((contact) => (
            <div
              key={contact.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#1E1F22]">{contact.name}</span>
                  {contact.isPrimary && (
                    <Badge tone="gold">
                      <Star className="h-3 w-3" />
                      Primary
                    </Badge>
                  )}
                  <Badge tone={contact.isActive ? 'success' : 'danger'}>
                    {contact.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                {contact.designation && (
                  <p className="text-xs font-medium text-[#5C5F66]">{contact.designation}</p>
                )}
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#5C5F66]">
                  {contact.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5" />
                      {contact.email}
                    </span>
                  )}
                  {contact.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3.5 w-3.5" />
                      {contact.phone}
                    </span>
                  )}
                </div>
              </div>

              {canUpdate && (
                <div className="flex flex-wrap items-center gap-2">
                  {contact.isActive && !contact.isPrimary && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={setPrimaryContact.isPending}
                      onClick={() => void setPrimaryContact.mutateAsync(contact.id)}
                    >
                      Set Primary
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setModalError(null);
                      setEditingContact(contact);
                    }}
                  >
                    Edit
                  </Button>
                  {contact.isActive && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<UserX className="h-3.5 w-3.5" />}
                      onClick={() => setDeactivatingContact(contact)}
                    >
                      Deactivate
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Customer Contact"
      >
        <ContactModalForm
          key="new-contact"
          mode="create"
          initialValues={{
            name: '',
            designation: '',
            email: '',
            phone: '',
            isPrimary: contacts.every((c) => !c.isPrimary || !c.isActive),
            isActive: true,
          }}
          isSubmitting={createContact.isPending}
          serverError={modalError}
          onClose={() => setAddModalOpen(false)}
          onSubmit={handleCreateSubmit}
        />
      </Modal>

      <Modal
        open={Boolean(editingContact)}
        onClose={() => setEditingContact(null)}
        title="Edit Customer Contact"
      >
        {editingContact && (
          <ContactModalForm
            key={`${editingContact.id}:${editingContact.updatedAt}`}
            mode="edit"
            initialValues={{
              name: editingContact.name,
              designation: editingContact.designation ?? '',
              email: editingContact.email ?? '',
              phone: editingContact.phone ?? '',
              isPrimary: editingContact.isPrimary,
              isActive: editingContact.isActive,
            }}
            isSubmitting={updateContact.isPending}
            serverError={modalError}
            onClose={() => setEditingContact(null)}
            onSubmit={handleEditSubmit}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(deactivatingContact)}
        onClose={() => setDeactivatingContact(null)}
        title="Deactivate Contact"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeactivatingContact(null)}
              disabled={deactivateContact.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              isLoading={deactivateContact.isPending}
              onClick={() => void handleDeactivateConfirm()}
            >
              Deactivate Contact
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#1E1F22]">
          Deactivate{' '}
          <span className="font-semibold">{deactivatingContact?.name}</span>? Inactive contacts
          cannot be assigned as primary contacts on future enquiries or RFQs.
        </p>
      </Modal>
    </Card>
  );
}
