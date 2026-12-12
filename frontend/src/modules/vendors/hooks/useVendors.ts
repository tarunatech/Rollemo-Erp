import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import {
  vendorsService,
  type CreateVendorPayload,
  type ListVendorsParams,
} from '../services/vendors.service';
import type { VendorDocumentCategory, VendorStatus } from '../types/vendors.types';

export function useVendorCategoriesQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.vendors.categories,
    queryFn: () => vendorsService.listCategories(),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useVendorsListQuery(params: ListVendorsParams) {
  return useQuery({
    queryKey: QUERY_KEYS.vendors.list(params as Record<string, unknown>),
    queryFn: () => vendorsService.listVendors(params),
  });
}

export function useVendorDetailQuery(vendorId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.vendors.detail(vendorId),
    queryFn: () => vendorsService.getVendor(vendorId),
    enabled: Boolean(vendorId),
  });
}

export function useCreateVendorMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateVendorPayload) => vendorsService.createVendor(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.all });
      toast.success('Vendor created successfully');
    },
  });
}

export function useUpdateVendorMutation(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<Omit<CreateVendorPayload, 'contacts' | 'addresses'>>) =>
      vendorsService.updateVendor(vendorId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });
      toast.success('Vendor updated');
    },
  });
}

export function useUpdateVendorStatusMutation(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ status, reason }: { status: VendorStatus; reason?: string | null }) =>
      vendorsService.updateVendorStatus(vendorId, status, reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });
      toast.success('Vendor status updated');
    },
  });
}

export function useVendorContactMutations(vendorId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });

  const addContact = useMutation({
    mutationFn: (payload: Parameters<typeof vendorsService.addContact>[1]) =>
      vendorsService.addContact(vendorId, payload),
    onSuccess: () => {
      void invalidate();
      toast.success('Contact added');
    },
  });

  const deleteContact = useMutation({
    mutationFn: (contactId: string) => vendorsService.deleteContact(vendorId, contactId),
    onSuccess: () => {
      void invalidate();
      toast.success('Contact removed');
    },
  });

  return { addContact, deleteContact };
}

export function useVendorAddressMutations(vendorId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });

  const addAddress = useMutation({
    mutationFn: (payload: Parameters<typeof vendorsService.addAddress>[1]) =>
      vendorsService.addAddress(vendorId, payload),
    onSuccess: () => {
      void invalidate();
      toast.success('Address added');
    },
  });

  const deleteAddress = useMutation({
    mutationFn: (addressId: string) => vendorsService.deleteAddress(vendorId, addressId),
    onSuccess: () => {
      void invalidate();
      toast.success('Address removed');
    },
  });

  return { addAddress, deleteAddress };
}

export function useVendorDocumentMutations(vendorId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });

  const uploadDocument = useMutation({
    mutationFn: (payload: {
      documentCategory: VendorDocumentCategory;
      fileName: string;
      mimeType: string;
      contentBase64: string;
    }) => vendorsService.uploadDocument(vendorId, payload),
    onSuccess: () => {
      void invalidate();
      toast.success('Document uploaded');
    },
  });

  const deleteDocument = useMutation({
    mutationFn: (documentId: string) => vendorsService.deleteDocument(vendorId, documentId),
    onSuccess: () => {
      void invalidate();
      toast.success('Document removed');
    },
  });

  return { uploadDocument, deleteDocument };
}

export function useVendorBankMutations(vendorId: string) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors.detail(vendorId) });

  const addBankAccount = useMutation({
    mutationFn: (payload: Parameters<typeof vendorsService.addBankAccount>[1]) =>
      vendorsService.addBankAccount(vendorId, payload),
    onSuccess: () => {
      void invalidate();
      toast.success('Bank account added');
    },
  });

  const deleteBankAccount = useMutation({
    mutationFn: (bankAccountId: string) =>
      vendorsService.deleteBankAccount(vendorId, bankAccountId),
    onSuccess: () => {
      void invalidate();
      toast.success('Bank account removed');
    },
  });

  return { addBankAccount, deleteBankAccount };
}
