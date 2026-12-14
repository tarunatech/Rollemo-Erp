import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  customerRepository,
  type CreateCustomerContactInput,
  type CreateCustomerInput,
  type CustomerContactListFilters,
  type CustomerContactRecord,
  type CustomerDetailRecord,
  type CustomerListFilters,
  type CustomerRecord,
  type CustomerRepositoryContract,
  type UpdateCustomerContactInput,
  type UpdateCustomerInput,
} from './customer.repository.js';

export interface CustomerServiceDependencies {
  customerRepo?: CustomerRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function normalizeOptionalString(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeCreateCustomerInput(input: CreateCustomerInput): CreateCustomerInput {
  const customerCode = input.customerCode.trim().toUpperCase();
  if (!customerCode) {
    throw ApiError.badRequest('Customer code is required');
  }
  const name = input.name.trim();
  if (!name) {
    throw ApiError.badRequest('Customer name is required');
  }
  if (input.creditDays !== undefined && input.creditDays !== null && input.creditDays < 0) {
    throw ApiError.badRequest('Credit days cannot be negative');
  }

  return {
    ...input,
    customerCode,
    name,
    legalName: normalizeOptionalString(input.legalName),
    gstin: input.gstin ? input.gstin.trim().toUpperCase() : input.gstin,
    taxRegistrationNumber: normalizeOptionalString(input.taxRegistrationNumber),
    pan: input.pan ? input.pan.trim().toUpperCase() : input.pan,
    billingAddress: normalizeOptionalString(input.billingAddress),
    billingCity: normalizeOptionalString(input.billingCity),
    billingState: normalizeOptionalString(input.billingState),
    billingCountry: input.billingCountry ? input.billingCountry.trim() : 'India',
    billingPostalCode: normalizeOptionalString(input.billingPostalCode),
    shippingAddress: normalizeOptionalString(input.shippingAddress),
    shippingCity: normalizeOptionalString(input.shippingCity),
    shippingState: normalizeOptionalString(input.shippingState),
    shippingCountry: normalizeOptionalString(input.shippingCountry),
    shippingPostalCode: normalizeOptionalString(input.shippingPostalCode),
    currency: input.currency ? input.currency.trim().toUpperCase() : 'INR',
    paymentTerms: normalizeOptionalString(input.paymentTerms),
  };
}

function normalizeUpdateCustomerInput(input: UpdateCustomerInput): UpdateCustomerInput {
  const normalized: UpdateCustomerInput = {};
  if (input.customerCode !== undefined) {
    const code = input.customerCode.trim().toUpperCase();
    if (!code) {
      throw ApiError.badRequest('Customer code cannot be empty');
    }
    normalized.customerCode = code;
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw ApiError.badRequest('Customer name cannot be empty');
    }
    normalized.name = name;
  }
  if (input.legalName !== undefined) normalized.legalName = normalizeOptionalString(input.legalName);
  if (input.customerType !== undefined) normalized.customerType = input.customerType;
  if (input.gstin !== undefined) {
    normalized.gstin = input.gstin ? input.gstin.trim().toUpperCase() : null;
  }
  if (input.taxRegistrationNumber !== undefined) {
    normalized.taxRegistrationNumber = normalizeOptionalString(input.taxRegistrationNumber);
  }
  if (input.pan !== undefined) {
    normalized.pan = input.pan ? input.pan.trim().toUpperCase() : null;
  }
  if (input.billingAddress !== undefined) {
    normalized.billingAddress = normalizeOptionalString(input.billingAddress);
  }
  if (input.billingCity !== undefined) {
    normalized.billingCity = normalizeOptionalString(input.billingCity);
  }
  if (input.billingState !== undefined) {
    normalized.billingState = normalizeOptionalString(input.billingState);
  }
  if (input.billingCountry !== undefined) {
    const country = input.billingCountry.trim();
    if (!country) {
      throw ApiError.badRequest('Billing country cannot be empty');
    }
    normalized.billingCountry = country;
  }
  if (input.billingPostalCode !== undefined) {
    normalized.billingPostalCode = normalizeOptionalString(input.billingPostalCode);
  }
  if (input.shippingAddress !== undefined) {
    normalized.shippingAddress = normalizeOptionalString(input.shippingAddress);
  }
  if (input.shippingCity !== undefined) {
    normalized.shippingCity = normalizeOptionalString(input.shippingCity);
  }
  if (input.shippingState !== undefined) {
    normalized.shippingState = normalizeOptionalString(input.shippingState);
  }
  if (input.shippingCountry !== undefined) {
    normalized.shippingCountry = normalizeOptionalString(input.shippingCountry);
  }
  if (input.shippingPostalCode !== undefined) {
    normalized.shippingPostalCode = normalizeOptionalString(input.shippingPostalCode);
  }
  if (input.currency !== undefined) {
    const currency = input.currency.trim().toUpperCase();
    if (!currency) {
      throw ApiError.badRequest('Currency cannot be empty');
    }
    normalized.currency = currency;
  }
  if (input.paymentTerms !== undefined) {
    normalized.paymentTerms = normalizeOptionalString(input.paymentTerms);
  }
  if (input.creditDays !== undefined) {
    if (input.creditDays !== null && input.creditDays < 0) {
      throw ApiError.badRequest('Credit days cannot be negative');
    }
    normalized.creditDays = input.creditDays;
  }
  if (input.isActive !== undefined) normalized.isActive = input.isActive;

  return normalized;
}

function normalizeCreateContactInput(input: CreateCustomerContactInput): CreateCustomerContactInput {
  const name = input.name.trim();
  if (!name) {
    throw ApiError.badRequest('Contact name is required');
  }
  return {
    name,
    designation: normalizeOptionalString(input.designation),
    email: input.email ? input.email.trim().toLowerCase() : input.email,
    phone: normalizeOptionalString(input.phone),
    isPrimary: input.isPrimary ?? false,
    isActive: input.isActive ?? true,
  };
}

function normalizeUpdateContactInput(input: UpdateCustomerContactInput): UpdateCustomerContactInput {
  const normalized: UpdateCustomerContactInput = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw ApiError.badRequest('Contact name cannot be empty');
    }
    normalized.name = name;
  }
  if (input.designation !== undefined) {
    normalized.designation = normalizeOptionalString(input.designation);
  }
  if (input.email !== undefined) {
    normalized.email = input.email ? input.email.trim().toLowerCase() : null;
  }
  if (input.phone !== undefined) {
    normalized.phone = normalizeOptionalString(input.phone);
  }
  if (input.isPrimary !== undefined) normalized.isPrimary = input.isPrimary;
  if (input.isActive !== undefined) normalized.isActive = input.isActive;
  return normalized;
}

export function createCustomerService(deps: CustomerServiceDependencies = {}) {
  const repo = deps.customerRepo ?? customerRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function requireCustomerExists(
    customerId: string,
    tx?: DatabaseTransaction,
  ): Promise<CustomerRecord> {
    const customer = await repo.findById(customerId, tx);
    if (!customer) {
      throw ApiError.notFound('Customer not found');
    }
    return customer;
  }

  async function requireCustomerForUpdate(
    customerId: string,
    tx: DatabaseTransaction,
  ): Promise<CustomerRecord> {
    const customer = await repo.findByIdForUpdate(customerId, tx);
    if (!customer) {
      throw ApiError.notFound('Customer not found');
    }
    return customer;
  }

  async function recordPrimarySwitchAudits(
    params: {
      customerId: string;
      promotedContactId: string;
      wasPrimary: boolean;
      demotedContacts: CustomerContactRecord[];
      actor: ActorContext;
    },
    tx: DatabaseTransaction,
  ): Promise<void> {
    const { customerId, promotedContactId, wasPrimary, demotedContacts, actor } = params;

    for (const demoted of demotedContacts) {
      await audit.record(
        {
          actorUserId: actor.userId,
          action: 'CUSTOMER_CONTACT_UPDATED',
          module: 'crm',
          entityType: 'customer_contact',
          entityId: demoted.id,
          previousValues: {
            ...demoted,
            isPrimary: true,
          } as unknown as Record<string, unknown>,
          updatedValues: demoted as unknown as Record<string, unknown>,
          metadata: {
            customerId,
            reason: 'demoted_by_primary_contact_switch',
            promotedPrimaryContactId: promotedContactId,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    }

    await audit.record(
      {
        actorUserId: actor.userId,
        action: 'CUSTOMER_PRIMARY_CONTACT_CHANGED',
        module: 'crm',
        entityType: 'customer_contact',
        entityId: promotedContactId,
        previousValues: {
          previousPrimaryContactId: demotedContacts[0]?.id ?? null,
          wasPrimary,
        },
        updatedValues: {
          primaryContactId: promotedContactId,
          isPrimary: true,
        },
        metadata: {
          customerId,
          demotedPrimaryContactIds: demotedContacts.map((c) => c.id),
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
      tx,
    );
  }

  return {
    async listCustomers(filters: CustomerListFilters) {
      return repo.list(filters);
    },

    async getCustomerById(customerId: string): Promise<CustomerDetailRecord> {
      const customer = await requireCustomerExists(customerId);
      const contacts = await repo.listContactsByCustomer(customerId);
      return {
        ...customer,
        contacts,
      };
    },

    async createCustomer(input: CreateCustomerInput, actor: ActorContext): Promise<CustomerRecord> {
      const normalized = normalizeCreateCustomerInput(input);

      return runTx(async (tx) => {
        const existingCode = await repo.findByCode(normalized.customerCode, tx);
        if (existingCode) {
          throw ApiError.conflict(`Customer code "${normalized.customerCode}" already exists`);
        }

        const created = await repo.create(normalized, actor.userId, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_CREATED',
            module: 'crm',
            entityType: 'customer',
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

    async updateCustomer(
      customerId: string,
      input: UpdateCustomerInput,
      actor: ActorContext,
    ): Promise<CustomerRecord> {
      const normalized = normalizeUpdateCustomerInput(input);

      return runTx(async (tx) => {
        const previous = await requireCustomerExists(customerId, tx);

        if (
          normalized.customerCode !== undefined &&
          normalized.customerCode.toLowerCase() !== previous.customerCode.toLowerCase()
        ) {
          const codeConflict = await repo.findByCode(normalized.customerCode, tx);
          if (codeConflict && codeConflict.id !== customerId) {
            throw ApiError.conflict(`Customer code "${normalized.customerCode}" already exists`);
          }
        }

        const updated = await repo.update(customerId, normalized, actor.userId, tx);
        if (!updated) {
          throw ApiError.notFound('Customer not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_UPDATED',
            module: 'crm',
            entityType: 'customer',
            entityId: customerId,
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

    async listCustomerContacts(
      customerId: string,
      filters: CustomerContactListFilters = {},
    ): Promise<CustomerContactRecord[]> {
      await requireCustomerExists(customerId);
      return repo.listContactsByCustomer(customerId, filters);
    },

    async getCustomerContact(
      customerId: string,
      contactId: string,
    ): Promise<CustomerContactRecord> {
      await requireCustomerExists(customerId);
      const contact = await repo.findContactByIdAndCustomer(customerId, contactId);
      if (!contact) {
        throw ApiError.notFound('Customer contact not found');
      }
      return contact;
    },

    async createCustomerContact(
      customerId: string,
      input: CreateCustomerContactInput,
      actor: ActorContext,
    ): Promise<CustomerContactRecord> {
      const normalized = normalizeCreateContactInput(input);
      if (normalized.isPrimary && normalized.isActive === false) {
        throw ApiError.badRequest('An inactive contact cannot be marked as primary');
      }

      return runTx(async (tx) => {
        await requireCustomerForUpdate(customerId, tx);

        let demotedContacts: CustomerContactRecord[] = [];
        if (normalized.isPrimary && normalized.isActive !== false) {
          demotedContacts = await repo.clearActivePrimaryContacts(
            customerId,
            null,
            actor.userId,
            tx,
          );
        }

        const created = await repo.createContact(customerId, normalized, actor.userId, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_CONTACT_CREATED',
            module: 'crm',
            entityType: 'customer_contact',
            entityId: created.id,
            updatedValues: created as unknown as Record<string, unknown>,
            metadata: {
              customerId,
              demotedPrimaryContactIds: demotedContacts.map((c) => c.id),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        if (created.isPrimary) {
          await recordPrimarySwitchAudits(
            {
              customerId,
              promotedContactId: created.id,
              wasPrimary: false,
              demotedContacts,
              actor,
            },
            tx,
          );
        }

        return created;
      });
    },

    async updateCustomerContact(
      customerId: string,
      contactId: string,
      input: UpdateCustomerContactInput,
      actor: ActorContext,
    ): Promise<CustomerContactRecord> {
      const normalized = normalizeUpdateContactInput(input);

      return runTx(async (tx) => {
        await requireCustomerForUpdate(customerId, tx);
        const previous = await repo.findContactByIdAndCustomer(customerId, contactId, tx);
        if (!previous) {
          throw ApiError.notFound('Customer contact not found');
        }

        const nextIsActive = normalized.isActive ?? previous.isActive;
        if (!nextIsActive && normalized.isPrimary === true) {
          throw ApiError.badRequest('An inactive contact cannot be marked as primary');
        }

        if (!nextIsActive && previous.isPrimary && normalized.isPrimary === undefined) {
          normalized.isPrimary = false;
        }

        const nextIsPrimary = normalized.isPrimary ?? previous.isPrimary;
        let demotedContacts: CustomerContactRecord[] = [];
        if (nextIsActive && nextIsPrimary && !previous.isPrimary) {
          demotedContacts = await repo.clearActivePrimaryContacts(
            customerId,
            contactId,
            actor.userId,
            tx,
          );
        }

        const updated = await repo.updateContact(
          customerId,
          contactId,
          normalized,
          actor.userId,
          tx,
        );
        if (!updated) {
          throw ApiError.notFound('Customer contact not found');
        }

        const action =
          previous.isActive && !updated.isActive
            ? 'CUSTOMER_CONTACT_DEACTIVATED'
            : 'CUSTOMER_CONTACT_UPDATED';

        await audit.record(
          {
            actorUserId: actor.userId,
            action,
            module: 'crm',
            entityType: 'customer_contact',
            entityId: contactId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            metadata: {
              customerId,
              demotedPrimaryContactIds: demotedContacts.map((c) => c.id),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        if (!previous.isPrimary && updated.isPrimary) {
          await recordPrimarySwitchAudits(
            {
              customerId,
              promotedContactId: contactId,
              wasPrimary: false,
              demotedContacts,
              actor,
            },
            tx,
          );
        }

        return updated;
      });
    },

    async setPrimaryContact(
      customerId: string,
      contactId: string,
      actor: ActorContext,
    ): Promise<CustomerContactRecord> {
      return runTx(async (tx) => {
        await requireCustomerForUpdate(customerId, tx);
        const previous = await repo.findContactByIdAndCustomer(customerId, contactId, tx);
        if (!previous) {
          throw ApiError.notFound('Customer contact not found');
        }
        if (!previous.isActive) {
          throw ApiError.badRequest('Inactive contact cannot be set as primary');
        }

        const demotedContacts = await repo.clearActivePrimaryContacts(
          customerId,
          contactId,
          actor.userId,
          tx,
        );

        const updated = previous.isPrimary
          ? previous
          : await repo.updateContact(
              customerId,
              contactId,
              { isPrimary: true },
              actor.userId,
              tx,
            );
        if (!updated) {
          throw ApiError.notFound('Customer contact not found');
        }

        if (!previous.isPrimary || demotedContacts.length > 0) {
          await recordPrimarySwitchAudits(
            {
              customerId,
              promotedContactId: contactId,
              wasPrimary: previous.isPrimary,
              demotedContacts,
              actor,
            },
            tx,
          );
        }

        return updated;
      });
    },

    async deactivateCustomerContact(
      customerId: string,
      contactId: string,
      actor: ActorContext,
    ): Promise<CustomerContactRecord> {
      return runTx(async (tx) => {
        await requireCustomerForUpdate(customerId, tx);
        const previous = await repo.findContactByIdAndCustomer(customerId, contactId, tx);
        if (!previous) {
          throw ApiError.notFound('Customer contact not found');
        }

        if (!previous.isActive && !previous.isPrimary) {
          return previous;
        }

        const updated = await repo.updateContact(
          customerId,
          contactId,
          { isActive: false, isPrimary: false },
          actor.userId,
          tx,
        );
        if (!updated) {
          throw ApiError.notFound('Customer contact not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_CONTACT_DEACTIVATED',
            module: 'crm',
            entityType: 'customer_contact',
            entityId: contactId,
            previousValues: previous as unknown as Record<string, unknown>,
            updatedValues: updated as unknown as Record<string, unknown>,
            metadata: { customerId },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },
  };
}

export const customerService = createCustomerService();
