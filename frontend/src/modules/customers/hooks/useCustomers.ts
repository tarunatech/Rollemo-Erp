import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { customersService } from '../services/customers.service';
import type {
  CreateCustomerContactPayload,
  CreateCustomerPayload,
  CustomerContactListFilters,
  CustomerListFilters,
  UpdateCustomerContactPayload,
  UpdateCustomerPayload,
} from '../types/customers.types';

export function useCustomersListQuery(filters: CustomerListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.customers.list(filters as Record<string, unknown>),
    queryFn: () => customersService.listCustomers(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useCustomerDetailQuery(customerId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.customers.detail(customerId),
    queryFn: () => customersService.getCustomer(customerId),
    enabled: Boolean(customerId),
    staleTime: 0,
  });
}

export function useCreateCustomerMutation() {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: async ({
      customer,
      primaryContact,
    }: {
      customer: CreateCustomerPayload;
      primaryContact?: CreateCustomerContactPayload | null;
    }) => {
      const created = await customersService.createCustomer(customer);
      if (!primaryContact) {
        return { customer: created, contactWarning: null as string | null };
      }

      try {
        await customersService.createContact(created.id, primaryContact);
        return { customer: created, contactWarning: null as string | null };
      } catch {
        return {
          customer: created,
          contactWarning:
            'Customer created, but the optional primary contact could not be saved. Add it from the Contacts tab.',
        };
      }
    },
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.all });
      if (result.contactWarning) {
        toast.warning(result.contactWarning);
      } else {
        toast.success(`Customer ${result.customer.customerCode} created successfully`);
      }
    },
  });
}

export function useUpdateCustomerMutation(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: UpdateCustomerPayload) =>
      customersService.updateCustomer(customerId, payload),
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.detail(customerId) });
      toast.success(`Customer ${updated.customerCode} updated successfully`);
    },
  });
}

export function useCustomerContactsQuery(
  customerId: string,
  filters: CustomerContactListFilters = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.customers.contacts(customerId, filters as Record<string, unknown>),
    queryFn: () => customersService.listContacts(customerId, filters),
    enabled: Boolean(customerId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useCustomerContactMutations(customerId: string) {
  const qc = useQueryClient();
  const invalidateCustomerAndContacts = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.detail(customerId) });
    void qc.invalidateQueries({ queryKey: ['customers', 'contacts', customerId] });
  };

  const createContact = useMutation({
    mutationFn: (payload: CreateCustomerContactPayload) =>
      customersService.createContact(customerId, payload),
    onSuccess: () => {
      invalidateCustomerAndContacts();
      toast.success('Customer contact added');
    },
  });

  const updateContact = useMutation({
    mutationFn: ({
      contactId,
      payload,
    }: {
      contactId: string;
      payload: UpdateCustomerContactPayload;
    }) => customersService.updateContact(customerId, contactId, payload),
    onSuccess: () => {
      invalidateCustomerAndContacts();
      toast.success('Customer contact updated');
    },
  });

  const setPrimaryContact = useMutation({
    mutationFn: (contactId: string) => customersService.setPrimaryContact(customerId, contactId),
    onSuccess: () => {
      invalidateCustomerAndContacts();
      toast.success('Primary contact updated');
    },
  });

  const deactivateContact = useMutation({
    mutationFn: (contactId: string) => customersService.deactivateContact(customerId, contactId),
    onSuccess: () => {
      invalidateCustomerAndContacts();
      toast.success('Customer contact deactivated');
    },
  });

  return { createContact, updateContact, setPrimaryContact, deactivateContact };
}

export function useCustomerDocumentsQuery(
  customerId: string,
  options: { page?: number; limit?: number; enabled?: boolean } = {},
) {
  const page = options.page ?? 1;
  const limit = options.limit ?? 25;
  return useQuery({
    queryKey: QUERY_KEYS.customers.documents(customerId, { page, limit }),
    queryFn: () => customersService.listDocuments(customerId, { page, limit }),
    enabled: Boolean(customerId) && (options.enabled ?? true),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useCustomerDocumentMutations(customerId: string) {
  const qc = useQueryClient();
  const invalidateDocs = () =>
    qc.invalidateQueries({ queryKey: ['customers', 'documents', customerId] });

  const uploadDocument = useMutation({
    mutationFn: (file: File) => customersService.uploadDocument(customerId, file),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('Customer document uploaded');
    },
  });

  const deleteDocument = useMutation({
    mutationFn: (documentId: string) => customersService.deleteDocument(customerId, documentId),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('Customer document removed');
    },
  });

  return { uploadDocument, deleteDocument };
}

export function useCustomerRelatedRecordsQuery(
  customerId: string,
  permissions: {
    canReadEnquiries: boolean;
    canReadRfqs: boolean;
    canReadQuotations: boolean;
  },
) {
  return useQuery({
    queryKey: [
      ...QUERY_KEYS.customers.relatedCommercial(customerId),
      permissions.canReadEnquiries,
      permissions.canReadRfqs,
      permissions.canReadQuotations,
    ],
    queryFn: async () => {
      const [enquiriesRes, rfqsRes, quotationsRes] = await Promise.all([
        permissions.canReadEnquiries
          ? customersService.listRelatedEnquiries(customerId)
          : Promise.resolve(null),
        permissions.canReadRfqs
          ? customersService.listRelatedRfqs(customerId)
          : Promise.resolve(null),
        permissions.canReadQuotations
          ? customersService.listRelatedQuotations(customerId)
          : Promise.resolve(null),
      ]);

      return {
        enquiries: enquiriesRes,
        rfqs: rfqsRes,
        quotations: quotationsRes,
      };
    },
    enabled:
      Boolean(customerId) &&
      (permissions.canReadEnquiries ||
        permissions.canReadRfqs ||
        permissions.canReadQuotations),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}
