import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { adminService } from '@/modules/admin/services/admin.service';
import { customersService } from '@/modules/customers/services/customers.service';
import { enquiriesService } from '../services/enquiries.service';
import type {
  AssignEnquiryPayload,
  CloseEnquiryPayload,
  ConvertEnquiryToRfqPayload,
  CreateEnquiryPayload,
  EnquiryActivityListFilters,
  EnquiryListFilters,
  UpdateEnquiryPayload,
  UpdateEnquiryStatusPayload,
} from '../types/enquiries.types';

export function useEnquiriesListQuery(filters: EnquiryListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.list(filters as Record<string, unknown>),
    queryFn: () => enquiriesService.listEnquiries(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryDetailQuery(enquiryId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.detail(enquiryId),
    queryFn: () => enquiriesService.getEnquiry(enquiryId),
    enabled: Boolean(enquiryId),
    staleTime: 0,
  });
}

export function useEnquiryActivitiesQuery(
  enquiryId: string,
  filters: EnquiryActivityListFilters = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.activities(enquiryId, filters as Record<string, unknown>),
    queryFn: () => enquiriesService.listActivities(enquiryId, filters),
    enabled: Boolean(enquiryId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryLinkedRfqsQuery(enquiryId: string, enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.linkedRfqs(enquiryId),
    queryFn: () => enquiriesService.listLinkedRfqs(enquiryId),
    enabled: Boolean(enquiryId) && enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryCustomerOptionsQuery(search: string, enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.customers.list({
      scope: 'enquiry-selector',
      search: search || undefined,
      isActive: true,
    }),
    queryFn: () =>
      customersService.listCustomers({
        page: 1,
        limit: 25,
        search: search || undefined,
        isActive: true,
        sortBy: 'name',
        sortOrder: 'asc',
      }),
    enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryCustomerContactsQuery(customerId: string, enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.customers.contacts(customerId, { isActive: true }),
    queryFn: () => customersService.listContacts(customerId, { isActive: true }),
    enabled: Boolean(customerId) && enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryAssigneeUsersQuery(enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.users.list({ scope: 'enquiry-assignees', status: 'ACTIVE', limit: 100 }),
    queryFn: () =>
      adminService.listUsers({
        page: 1,
        limit: 100,
        status: 'ACTIVE',
      }),
    enabled,
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useCreateEnquiryMutation() {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateEnquiryPayload) => enquiriesService.createEnquiry(payload),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.all });
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.customers.relatedCommercial(created.customerId),
      });
      toast.success(`Enquiry ${created.enquiryNumber} created successfully`);
    },
  });
}

export function useUpdateEnquiryMutation(enquiryId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: UpdateEnquiryPayload) =>
      enquiriesService.updateEnquiry(enquiryId, payload),
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.detail(enquiryId) });
      void qc.invalidateQueries({ queryKey: ['enquiries', 'activities', enquiryId] });
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.customers.relatedCommercial(updated.customerId),
      });
      toast.success(`Enquiry ${updated.enquiryNumber} updated successfully`);
    },
  });
}

export function useEnquiryLifecycleMutations(enquiryId: string) {
  const qc = useQueryClient();

  const invalidateEnquiry = (customerId?: string) => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.detail(enquiryId) });
    void qc.invalidateQueries({ queryKey: ['enquiries', 'activities', enquiryId] });
    if (customerId) {
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.customers.relatedCommercial(customerId),
      });
    } else {
      void qc.invalidateQueries({ queryKey: ['customers', 'related-commercial'] });
    }
  };

  const assignEnquiry = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: AssignEnquiryPayload) =>
      enquiriesService.assignEnquiry(enquiryId, payload),
    onSuccess: (updated) => {
      invalidateEnquiry();
      toast.success(
        updated.assignedTo
          ? `Assigned ${updated.enquiryNumber} to ${updated.assignedTo.email}`
          : `Unassigned ${updated.enquiryNumber}`,
      );
    },
  });

  const transitionStatus = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: UpdateEnquiryStatusPayload) =>
      enquiriesService.transitionStatus(enquiryId, payload),
    onSuccess: (updated) => {
      invalidateEnquiry(updated.customerId);
      toast.success(`Enquiry ${updated.enquiryNumber} moved to ${updated.status}`);
    },
  });

  const closeEnquiry = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CloseEnquiryPayload) => enquiriesService.closeEnquiry(enquiryId, payload),
    onSuccess: (updated) => {
      invalidateEnquiry(updated.customerId);
      toast.success(`Enquiry ${updated.enquiryNumber} closed as ${updated.status}`);
    },
  });

  const convertToRfq = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: ConvertEnquiryToRfqPayload) =>
      enquiriesService.convertToRfq(enquiryId, payload),
    onSuccess: (rfq) => {
      invalidateEnquiry();
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.linkedRfqs(enquiryId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.all });
      toast.success(`Converted to RFQ ${rfq.rfqNumber}`);
    },
  });

  return { assignEnquiry, transitionStatus, closeEnquiry, convertToRfq };
}

export function useEnquiryDocumentsQuery(
  enquiryId: string,
  options: { page?: number; limit?: number; enabled?: boolean } = {},
) {
  const page = options.page ?? 1;
  const limit = options.limit ?? 10;
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.documents(enquiryId, { page, limit }),
    queryFn: () => enquiriesService.listDocuments(enquiryId, { page, limit }),
    enabled: Boolean(enquiryId) && (options.enabled ?? true),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEnquiryDocumentMutations(enquiryId: string) {
  const qc = useQueryClient();
  const invalidateDocs = () =>
    qc.invalidateQueries({ queryKey: ['enquiries', 'documents', enquiryId] });

  const uploadDocument = useMutation({
    mutationFn: (file: File) => enquiriesService.uploadDocument(enquiryId, file),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('Enquiry document uploaded');
    },
  });

  const deleteDocument = useMutation({
    mutationFn: (documentId: string) => enquiriesService.deleteDocument(enquiryId, documentId),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('Enquiry document removed');
    },
  });

  return { uploadDocument, deleteDocument };
}
