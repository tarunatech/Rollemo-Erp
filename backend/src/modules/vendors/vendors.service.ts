import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { storedDocumentService } from '../documents/storedDocument.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import { DEFAULT_VENDOR_CATEGORIES, maskAccountNumber } from './vendors.constants.js';
import {
  vendorRepository,
  type MsmeCategory,
  type PaymentMethod,
  type VendorAddressType,
  type VendorBankAccountRecord,
  type VendorCategoryRecord,
  type VendorListFilters,
  type VendorRepositoryContract,
  type VendorStatus,
  type VendorType,
} from './vendors.repository.js';

export interface CreateVendorContactInput {
  name: string;
  designation?: string | null;
  department?: string | null;
  email?: string | null;
  mobile?: string | null;
  alternatePhone?: string | null;
  isPrimary?: boolean;
  remarks?: string | null;
}

export interface CreateVendorAddressInput {
  addressType: VendorAddressType;
  addressLine1: string;
  addressLine2?: string | null;
  country?: string;
  state: string;
  city: string;
  district?: string | null;
  pinCode: string;
  isDefault?: boolean;
}

export interface CreateVendorInput {
  legalName: string;
  displayName: string;
  categoryId: string;
  vendorType?: VendorType;
  description?: string | null;
  website?: string | null;
  registrationDate?: Date | null;
  remarks?: string | null;
  gstin?: string | null;
  pan?: string | null;
  cin?: string | null;
  msmeNumber?: string | null;
  msmeCategory?: MsmeCategory | null;
  otherRegistrations?: string | null;
  defaultCurrency?: string;
  paymentTerms?: string | null;
  creditPeriodDays?: number;
  preferredPaymentMethod?: PaymentMethod | null;
  taxInfo?: string | null;
  tdsApplicable?: boolean;
  commercialRemarks?: string | null;
  contacts?: CreateVendorContactInput[];
  addresses?: CreateVendorAddressInput[];
}

export type UpdateVendorInput = Partial<Omit<CreateVendorInput, 'contacts' | 'addresses'>>;

export interface CreateBankAccountInput {
  bankName: string;
  branchName?: string | null;
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  isPrimary?: boolean;
  isActive?: boolean;
}

export interface VendorServiceDependencies {
  vendorRepo?: VendorRepositoryContract;
  docSeqService?: Pick<typeof documentSequenceService, 'listSequences' | 'allocateNextNumber'>;
  docService?: Pick<
    typeof storedDocumentService,
    'listEntityDocuments' | 'uploadDocument' | 'deleteDocument'
  >;
  auditService?: Pick<typeof auditLogService, 'record' | 'listAuditLogs'>;
  notifyService?: Pick<typeof notificationService, 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createVendorService(deps: VendorServiceDependencies = {}) {
  const repo = deps.vendorRepo ?? vendorRepository;
  const docSeq = deps.docSeqService ?? documentSequenceService;
  const docs = deps.docService ?? storedDocumentService;
  const audit = deps.auditService ?? auditLogService;
  const notify = deps.notifyService ?? notificationService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function ensureCategoriesSeeded(): Promise<VendorCategoryRecord[]> {
    const existing = await repo.listCategories();
    if (existing.length > 0) {
      return existing;
    }

    await runTx(async (tx) => {
      for (const cat of DEFAULT_VENDOR_CATEGORIES) {
        const found = await repo.findCategoryByCode(cat.code, tx);
        if (!found) {
          await repo.createCategory(cat, tx);
        }
      }
    });

    return repo.listCategories();
  }

  async function ensureUniqueTaxIdentifiers(
    gstin: string | null | undefined,
    pan: string | null | undefined,
    excludeVendorId: string | undefined,
    tx: DatabaseTransaction,
  ) {
    if (gstin) {
      const existing = await repo.findVendorByGstin(gstin, tx);
      if (existing && existing.id !== excludeVendorId) {
        throw ApiError.conflict(`A vendor with GSTIN "${gstin}" already exists (${existing.vendorCode})`);
      }
    }
    if (pan) {
      const existing = await repo.findVendorByPan(pan, tx);
      if (existing && existing.id !== excludeVendorId) {
        throw ApiError.conflict(`A vendor with PAN "${pan}" already exists (${existing.vendorCode})`);
      }
    }
  }

  function formatBankAccountForViewer(
    account: VendorBankAccountRecord,
    canViewFullBankDetails: boolean,
  ) {
    return {
      ...account,
      accountNumber: canViewFullBankDetails
        ? account.accountNumber
        : maskAccountNumber(account.accountNumber),
      isMasked: !canViewFullBankDetails,
    };
  }

  return {
    async listCategories() {
      return ensureCategoriesSeeded();
    },

    async createCategory(
      input: { code: string; name: string; description?: string | null },
      actor: ActorContext,
    ) {
      return runTx(async (tx) => {
        const existing = await repo.findCategoryByCode(input.code, tx);
        if (existing) {
          throw ApiError.conflict(`Vendor category "${input.code}" already exists`);
        }
        const created = await repo.createCategory(input, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CATEGORY_CREATED',
            module: 'vendors',
            entityType: 'vendor_category',
            entityId: created.id,
            updatedValues: created as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return created;
      });
    },

    async updateCategory(
      categoryId: string,
      input: { name?: string; description?: string | null; isActive?: boolean },
      actor: ActorContext,
    ) {
      return runTx(async (tx) => {
        const previous = await repo.findCategoryById(categoryId, tx);
        if (!previous) {
          throw ApiError.notFound('Vendor category not found');
        }
        const updated = await repo.updateCategory(categoryId, input, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CATEGORY_UPDATED',
            module: 'vendors',
            entityType: 'vendor_category',
            entityId: categoryId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return updated;
      });
    },

    async listVendors(filters: VendorListFilters) {
      return repo.listVendors(filters);
    },

    async getVendorById(vendorId: string, viewer: AuthenticatedUser) {
      const vendor = await repo.findVendorById(vendorId);
      if (!vendor) {
        throw ApiError.notFound('Vendor not found');
      }

      const canViewBankDetails =
        viewer.permissions.includes('*') || viewer.permissions.includes('vendors.bank_details.view');
      const canViewDocuments =
        viewer.permissions.includes('*') ||
        viewer.permissions.includes('vendors.document.view') ||
        viewer.permissions.includes('documents.files.read');
      const canReadPo =
        viewer.permissions.includes('*') || viewer.permissions.includes('purchase.orders.read');
      const canReadGrn =
        viewer.permissions.includes('*') || viewer.permissions.includes('purchase.grn.read');

      const orgId =
        (canReadPo || canReadGrn) && repo.getProcurementSummary
          ? await (repo.resolveOrganizationScope
              ? repo.resolveOrganizationScope(
                  (viewer as { organizationId?: string | null }).organizationId ?? null,
                )
              : Promise.resolve(null))
          : null;

      const [category, contacts, addresses, bankAccounts, documents, auditResult, procurementSummary] =
        await Promise.all([
          repo.findCategoryById(vendor.categoryId),
          repo.listContacts(vendorId),
          repo.listAddresses(vendorId),
          repo.listBankAccounts(vendorId),
          canViewDocuments
            ? docs.listEntityDocuments('vendors', 'vendor', vendorId)
            : Promise.resolve([]),
          audit.listAuditLogs({
            page: 1,
            limit: 20,
            module: 'vendors',
            search: vendorId,
          }),
          (canReadPo || canReadGrn) && orgId && repo.getProcurementSummary
            ? repo.getProcurementSummary(vendorId, {
                organizationId: orgId,
                canReadPo,
                canReadGrn,
              })
            : Promise.resolve(null),
        ]);

      return {
        ...vendor,
        category,
        contacts,
        addresses,
        bankAccounts: bankAccounts.map((b) => formatBankAccountForViewer(b, canViewBankDetails)),
        documents,
        activityHistory: auditResult.items.filter((a) => a.entityId === vendorId),
        procurementSummary,
      };
    },

    async createVendor(input: CreateVendorInput, viewer: AuthenticatedUser, actor: ActorContext) {
      // Ensure VENDOR document sequence & categories exist before transaction
      await ensureCategoriesSeeded();
      await docSeq.listSequences();

      const createdId = await runTx(async (tx) => {
        const category = await repo.findCategoryById(input.categoryId, tx);
        if (!category || !category.isActive) {
          throw ApiError.badRequest('Selected vendor category is invalid or inactive');
        }

        await ensureUniqueTaxIdentifiers(input.gstin, input.pan, undefined, tx);

        const allocated = await docSeq.allocateNextNumber('VENDOR', { tx });

        const vendor = await repo.createVendor(
          {
            vendorCode: allocated.documentNumber,
            legalName: input.legalName,
            displayName: input.displayName,
            categoryId: input.categoryId,
            vendorType: input.vendorType ?? 'MANUFACTURER',
            description: input.description ?? null,
            website: input.website ?? null,
            registrationDate: input.registrationDate ?? new Date(),
            status: 'ACTIVE',
            statusReason: null,
            remarks: input.remarks ?? null,
            gstin: input.gstin ?? null,
            pan: input.pan ?? null,
            cin: input.cin ?? null,
            msmeNumber: input.msmeNumber ?? null,
            msmeCategory: input.msmeCategory ?? null,
            otherRegistrations: input.otherRegistrations ?? null,
            defaultCurrency: input.defaultCurrency ?? 'INR',
            paymentTerms: input.paymentTerms ?? null,
            creditPeriodDays: input.creditPeriodDays ?? 0,
            preferredPaymentMethod: input.preferredPaymentMethod ?? null,
            taxInfo: input.taxInfo ?? null,
            tdsApplicable: input.tdsApplicable ?? false,
            commercialRemarks: input.commercialRemarks ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          },
          tx,
        );

        const contactsInput = input.contacts ?? [];
        let primaryAssigned = false;
        for (let i = 0; i < contactsInput.length; i++) {
          const c = contactsInput[i]!;
          const isPrimary = Boolean(c.isPrimary && !primaryAssigned);
          if (isPrimary) primaryAssigned = true;
          await repo.createContact(
            {
              vendorId: vendor.id,
              name: c.name,
              designation: c.designation ?? null,
              department: c.department ?? null,
              email: c.email ?? null,
              mobile: c.mobile ?? null,
              alternatePhone: c.alternatePhone ?? null,
              isPrimary,
              remarks: c.remarks ?? null,
            },
            tx,
          );
        }

        const addressesInput = input.addresses ?? [];
        const defaultTypesAssigned = new Set<VendorAddressType>();
        for (const a of addressesInput) {
          const isDefault = Boolean(a.isDefault && !defaultTypesAssigned.has(a.addressType));
          if (isDefault) defaultTypesAssigned.add(a.addressType);
          await repo.createAddress(
            {
              vendorId: vendor.id,
              addressType: a.addressType,
              addressLine1: a.addressLine1,
              addressLine2: a.addressLine2 ?? null,
              country: a.country ?? 'India',
              state: a.state,
              city: a.city,
              district: a.district ?? null,
              pinCode: a.pinCode,
              isDefault,
            },
            tx,
          );
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CREATED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendor.id,
            updatedValues: {
              vendorCode: vendor.vendorCode,
              legalName: vendor.legalName,
              displayName: vendor.displayName,
              categoryId: vendor.categoryId,
              gstin: vendor.gstin,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return vendor.id;
      });

      return this.getVendorById(createdId, viewer);
    },

    async updateVendor(
      vendorId: string,
      input: UpdateVendorInput,
      viewer: AuthenticatedUser,
      actor: ActorContext,
    ) {
      await runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findVendorById(vendorId, tx);
        if (!previous) {
          throw ApiError.notFound('Vendor not found');
        }

        if (input.categoryId) {
          const category = await repo.findCategoryById(input.categoryId, tx);
          if (!category || !category.isActive) {
            throw ApiError.badRequest('Selected vendor category is invalid or inactive');
          }
        }

        await ensureUniqueTaxIdentifiers(input.gstin, input.pan, vendorId, tx);

        const updated = await repo.updateVendor(
          vendorId,
          {
            ...input,
            updatedBy: actor.userId,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_UPDATED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });

      return this.getVendorById(vendorId, viewer);
    },

    async updateVendorStatus(
      vendorId: string,
      status: VendorStatus,
      reason: string | null | undefined,
      viewer: AuthenticatedUser,
      actor: ActorContext,
    ) {
      const vendor = await runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findVendorById(vendorId, tx);
        if (!previous) {
          throw ApiError.notFound('Vendor not found');
        }
        if (previous.status === status) {
          throw ApiError.badRequest(`Vendor is already ${status}`);
        }

        const updated = await repo.updateVendor(
          vendorId,
          {
            status,
            statusReason: reason ?? null,
            updatedBy: actor.userId,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: status === 'ACTIVE' ? 'VENDOR_ACTIVATED' : 'VENDOR_DEACTIVATED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: { status: previous.status, statusReason: previous.statusReason },
            updatedValues: { status, statusReason: reason ?? null },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated!;
      });

      await notify
        .notifyAdmins({
          category: 'ADMIN',
          title: `Vendor ${status === 'ACTIVE' ? 'Activated' : 'Deactivated'}`,
          message: `Vendor ${vendor.displayName} (${vendor.vendorCode}) was marked ${status}.`,
          entityType: 'vendor',
          entityId: vendorId,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return this.getVendorById(vendorId, viewer);
    },

    // Contacts
    async addContact(vendorId: string, input: CreateVendorContactInput, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const vendor = await repo.findVendorById(vendorId, tx);
        if (!vendor) throw ApiError.notFound('Vendor not found');

        if (input.isPrimary) {
          await repo.clearPrimaryContact(vendorId, tx);
        }

        const created = await repo.createContact(
          {
            vendorId,
            name: input.name,
            designation: input.designation ?? null,
            department: input.department ?? null,
            email: input.email ?? null,
            mobile: input.mobile ?? null,
            alternatePhone: input.alternatePhone ?? null,
            isPrimary: Boolean(input.isPrimary),
            remarks: input.remarks ?? null,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CONTACT_ADDED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            updatedValues: created as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async updateContact(
      vendorId: string,
      contactId: string,
      input: Partial<CreateVendorContactInput>,
      actor: ActorContext,
    ) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findContactById(contactId, vendorId, tx);
        if (!previous) throw ApiError.notFound('Vendor contact not found');

        if (input.isPrimary) {
          await repo.clearPrimaryContact(vendorId, tx);
        }

        const updated = await repo.updateContact(contactId, vendorId, input, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CONTACT_UPDATED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return updated;
      });
    },

    async deleteContact(vendorId: string, contactId: string, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findContactById(contactId, vendorId, tx);
        if (!previous) throw ApiError.notFound('Vendor contact not found');

        await repo.deleteContact(contactId, vendorId, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_CONTACT_REMOVED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: previous as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return { deleted: true };
      });
    },

    // Addresses
    async addAddress(vendorId: string, input: CreateVendorAddressInput, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const vendor = await repo.findVendorById(vendorId, tx);
        if (!vendor) throw ApiError.notFound('Vendor not found');

        if (input.isDefault) {
          await repo.clearDefaultAddressForType(vendorId, input.addressType, tx);
        }

        const created = await repo.createAddress(
          {
            vendorId,
            addressType: input.addressType,
            addressLine1: input.addressLine1,
            addressLine2: input.addressLine2 ?? null,
            country: input.country ?? 'India',
            state: input.state,
            city: input.city,
            district: input.district ?? null,
            pinCode: input.pinCode,
            isDefault: Boolean(input.isDefault),
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_ADDRESS_ADDED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            updatedValues: created as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async updateAddress(
      vendorId: string,
      addressId: string,
      input: Partial<CreateVendorAddressInput>,
      actor: ActorContext,
    ) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findAddressById(addressId, vendorId, tx);
        if (!previous) throw ApiError.notFound('Vendor address not found');

        if (input.isDefault) {
          await repo.clearDefaultAddressForType(
            vendorId,
            input.addressType ?? previous.addressType,
            tx,
          );
        }

        const updated = await repo.updateAddress(addressId, vendorId, input, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_ADDRESS_UPDATED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return updated;
      });
    },

    async deleteAddress(vendorId: string, addressId: string, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findAddressById(addressId, vendorId, tx);
        if (!previous) throw ApiError.notFound('Vendor address not found');

        await repo.deleteAddress(addressId, vendorId, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_ADDRESS_REMOVED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: previous as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return { deleted: true };
      });
    },

    // Bank Accounts (never log raw account numbers)
    async addBankAccount(vendorId: string, input: CreateBankAccountInput, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const vendor = await repo.findVendorById(vendorId, tx);
        if (!vendor) throw ApiError.notFound('Vendor not found');

        if (input.isPrimary) {
          await repo.clearPrimaryBankAccount(vendorId, tx);
        }

        const created = await repo.createBankAccount(
          {
            vendorId,
            bankName: input.bankName,
            branchName: input.branchName ?? null,
            accountHolderName: input.accountHolderName,
            accountNumber: input.accountNumber,
            ifscCode: input.ifscCode.toUpperCase(),
            isPrimary: Boolean(input.isPrimary),
            isActive: input.isActive ?? true,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_BANK_ACCOUNT_ADDED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            updatedValues: {
              id: created.id,
              bankName: created.bankName,
              ifscCode: created.ifscCode,
              accountNumber: maskAccountNumber(created.accountNumber),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created;
      });
    },

    async deleteBankAccount(vendorId: string, bankAccountId: string, actor: ActorContext) {
      return runTx(async (tx) => {
        await repo.acquireVendorLock?.(vendorId, tx);
        const previous = await repo.findBankAccountById(bankAccountId, vendorId, tx);
        if (!previous) throw ApiError.notFound('Vendor bank account not found');

        await repo.deleteBankAccount(bankAccountId, vendorId, tx);
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_BANK_ACCOUNT_REMOVED',
            module: 'vendors',
            entityType: 'vendor',
            entityId: vendorId,
            previousValues: {
              id: previous.id,
              bankName: previous.bankName,
              accountNumber: maskAccountNumber(previous.accountNumber),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return { deleted: true };
      });
    },

    // Documents
    async uploadDocument(
      vendorId: string,
      input: {
        documentCategory: string;
        fileName: string;
        mimeType: string;
        contentBase64: string;
      },
      actor: ActorContext,
    ) {
      const vendor = await repo.findVendorById(vendorId);
      if (!vendor) throw ApiError.notFound('Vendor not found');

      return docs.uploadDocument(
        {
          module: 'vendors',
          entityType: 'vendor',
          entityId: vendorId,
          documentCategory: input.documentCategory,
          fileName: input.fileName,
          mimeType: input.mimeType,
          contentBase64: input.contentBase64,
        },
        actor,
      );
    },

    async deleteDocument(vendorId: string, documentId: string, actor: ActorContext) {
      const vendor = await repo.findVendorById(vendorId);
      if (!vendor) throw ApiError.notFound('Vendor not found');

      return docs.deleteDocument(documentId, actor, {
        module: 'vendors',
        entityType: 'vendor',
        entityId: vendorId,
      });
    },
  };
}

export const vendorService = createVendorService();
