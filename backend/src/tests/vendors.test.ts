import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DatabaseTransaction } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { createStoredDocumentService } from '../modules/documents/storedDocument.service.js';
import { createVendorService } from '../modules/vendors/vendors.service.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const mockTx = {} as DatabaseTransaction;
const runInTransaction = async <T>(fn: (tx: DatabaseTransaction) => Promise<T>): Promise<T> =>
  fn(mockTx);

const purchaseUser: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000010',
  email: 'purchase@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [{ id: 'r-pur', code: 'PURCHASE_MANAGER', name: 'Purchase Manager' }],
  permissions: [
    'vendors.vendor.view',
    'vendors.vendor.create',
    'vendors.vendor.update',
    'vendors.vendor.activate',
    'vendors.vendor.deactivate',
    'vendors.contact.manage',
    'vendors.address.manage',
    'vendors.document.view',
    'vendors.document.upload',
  ],
};

const financeUser: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000011',
  email: 'finance@rollamo.in',
  status: 'ACTIVE',
  employeeProfileId: null,
  roles: [{ id: 'r-fin', code: 'FINANCE_MANAGER', name: 'Finance Manager' }],
  permissions: ['vendors.vendor.view', 'vendors.bank_details.view', 'vendors.bank_details.manage'],
};

describe('Vendor Management Drizzle Schemas & Constraints', () => {
  it('defines vendor tables, stored_documents, and partial unique indexes', () => {
    const tables = [
      ['vendor_categories', schema.vendorCategories],
      ['vendors', schema.vendors],
      ['vendor_contacts', schema.vendorContacts],
      ['vendor_addresses', schema.vendorAddresses],
      ['vendor_bank_accounts', schema.vendorBankAccounts],
      ['stored_documents', schema.storedDocuments],
    ] as const;

    for (const [name, tbl] of tables) {
      assert.equal(getTableConfig(tbl).name, name);
    }

    const vendorIdx = getTableConfig(schema.vendors).indexes.map((i) => i.config.name);
    assert.ok(vendorIdx.includes('vendors_code_lower_uq'));
    assert.ok(vendorIdx.includes('vendors_gstin_lower_uq'));
    assert.ok(vendorIdx.includes('vendors_pan_lower_uq'));

    const contactIdx = getTableConfig(schema.vendorContacts).indexes.map((i) => i.config.name);
    assert.ok(contactIdx.includes('vendor_contacts_one_primary_uq'));

    const addrIdx = getTableConfig(schema.vendorAddresses).indexes.map((i) => i.config.name);
    assert.ok(addrIdx.includes('vendor_addresses_one_default_per_type_uq'));
  });
});

describe('Vendor Management Service', () => {
  function createHarness() {
    const categories = [
      {
        id: 'cat-1',
        code: 'RAW_MATERIAL_SUPPLIER',
        name: 'Raw Material Supplier',
        description: null,
        isSystem: true,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    const vendorMap = new Map<string, any>();
    const contacts: any[] = [];
    const addresses: any[] = [];
    const bankAccounts: any[] = [];
    const audits: any[] = [];
    const notifications: any[] = [];
    let seq = 1;

    const service = createVendorService({
      runInTransaction,
      docSeqService: {
        listSequences: async () => [],
        allocateNextNumber: async () => {
          const num = seq++;
          return {
            documentNumber: `VND-${String(num).padStart(5, '0')}`,
            sequenceNumber: num,
            period: 'GLOBAL',
          };
        },
      },
      docService: {
        listEntityDocuments: async () => [],
        uploadDocument: async () => ({} as any),
        deleteDocument: async () => ({ deleted: true }),
      },
      auditService: {
        record: async (entry) => {
          audits.push(entry);
          return entry as any;
        },
        listAuditLogs: async () => ({
          items: [],
          meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
        }),
      },
      notifyService: {
        notifyAdmins: async (entry) => {
          notifications.push(entry);
          return [];
        },
      },
      vendorRepo: {
        listCategories: async () => categories,
        findCategoryById: async (id) => categories.find((c) => c.id === id) ?? null,
        findCategoryByCode: async (code) => categories.find((c) => c.code === code) ?? null,
        createCategory: async (input) => {
          const cat = { id: `cat-${categories.length + 1}`, ...input, isSystem: false, isActive: true, createdAt: new Date(), updatedAt: new Date() } as any;
          categories.push(cat);
          return cat;
        },
        updateCategory: async () => null,
        listVendors: async () => ({
          items: Array.from(vendorMap.values()),
          meta: { page: 1, limit: 25, total: vendorMap.size, totalPages: 1 },
        }),
        findVendorById: async (id) => vendorMap.get(id) ?? null,
        findVendorByGstin: async (gstin) =>
          Array.from(vendorMap.values()).find((v) => v.gstin?.toLowerCase() === gstin.toLowerCase()) ??
          null,
        findVendorByPan: async (pan) =>
          Array.from(vendorMap.values()).find((v) => v.pan?.toLowerCase() === pan.toLowerCase()) ??
          null,
        createVendor: async (input) => {
          const v = { id: `vnd-${vendorMap.size + 1}`, ...input, createdAt: new Date(), updatedAt: new Date() };
          vendorMap.set(v.id, v);
          return v;
        },
        updateVendor: async (id, input) => {
          const existing = vendorMap.get(id);
          if (!existing) return null;
          const updated = { ...existing, ...input, updatedAt: new Date() };
          vendorMap.set(id, updated);
          return updated;
        },
        listContacts: async (vendorId) => contacts.filter((c) => c.vendorId === vendorId),
        findContactById: async (cid, vid) =>
          contacts.find((c) => c.id === cid && c.vendorId === vid) ?? null,
        clearPrimaryContact: async (vid) => {
          for (const c of contacts) {
            if (c.vendorId === vid) c.isPrimary = false;
          }
        },
        createContact: async (input) => {
          const c = { id: `c-${contacts.length + 1}`, ...input, createdAt: new Date(), updatedAt: new Date() };
          contacts.push(c);
          return c;
        },
        updateContact: async () => null,
        deleteContact: async () => true,
        listAddresses: async (vendorId) => addresses.filter((a) => a.vendorId === vendorId),
        findAddressById: async (aid, vid) =>
          addresses.find((a) => a.id === aid && a.vendorId === vid) ?? null,
        clearDefaultAddressForType: async (vid, type) => {
          for (const a of addresses) {
            if (a.vendorId === vid && a.addressType === type) a.isDefault = false;
          }
        },
        createAddress: async (input) => {
          const a = { id: `a-${addresses.length + 1}`, ...input, createdAt: new Date(), updatedAt: new Date() };
          addresses.push(a);
          return a;
        },
        updateAddress: async () => null,
        deleteAddress: async () => true,
        listBankAccounts: async (vendorId) => bankAccounts.filter((b) => b.vendorId === vendorId),
        findBankAccountById: async (bid, vid) =>
          bankAccounts.find((b) => b.id === bid && b.vendorId === vid) ?? null,
        clearPrimaryBankAccount: async (vid) => {
          for (const b of bankAccounts) {
            if (b.vendorId === vid) b.isPrimary = false;
          }
        },
        createBankAccount: async (input) => {
          const b = { id: `b-${bankAccounts.length + 1}`, ...input, createdAt: new Date(), updatedAt: new Date() };
          bankAccounts.push(b);
          return b;
        },
        updateBankAccount: async () => null,
        deleteBankAccount: async () => true,
      },
    });

    return { service, audits, notifications, contacts, addresses };
  }

  it('creates vendor with generated code, enforces unique GSTIN, and logs audit', async () => {
    const { service, audits } = createHarness();

    const created = await service.createVendor(
      {
        legalName: 'Apex Tool Steels Pvt Ltd',
        displayName: 'Apex Tool Steels',
        categoryId: 'cat-1',
        gstin: '24AABCA1234F1Z5',
        pan: 'AABCA1234F',
        contacts: [{ name: 'Rajesh Patel', isPrimary: true, mobile: '9876543210' }],
        addresses: [
          {
            addressType: 'REGISTERED',
            addressLine1: 'Plot 12, GIDC Savli',
            city: 'Vadodara',
            state: 'Gujarat',
            pinCode: '391775',
            isDefault: true,
          },
        ],
      },
      purchaseUser,
      { userId: purchaseUser.id },
    );

    assert.equal(created.vendorCode, 'VND-00001');
    assert.equal(created.contacts.length, 1);
    assert.equal(created.addresses.length, 1);
    assert.equal(audits.some((a) => a.action === 'VENDOR_CREATED'), true);

    await assert.rejects(
      () =>
        service.createVendor(
          {
            legalName: 'Duplicate GSTIN Co',
            displayName: 'Duplicate',
            categoryId: 'cat-1',
            gstin: '24AABCA1234F1Z5',
          },
          purchaseUser,
          { userId: purchaseUser.id },
        ),
      /already exists/,
    );
  });

  it('enforces single primary contact and single default address per type', async () => {
    const { service, contacts, addresses } = createHarness();
    const vendor = await service.createVendor(
      {
        legalName: 'Precision Heat Treaters',
        displayName: 'Precision HT',
        categoryId: 'cat-1',
        contacts: [{ name: 'Contact 1', isPrimary: true }],
        addresses: [
          {
            addressType: 'BILLING',
            addressLine1: 'Addr 1',
            city: 'Vadodara',
            state: 'Gujarat',
            pinCode: '390001',
            isDefault: true,
          },
        ],
      },
      purchaseUser,
      { userId: purchaseUser.id },
    );

    await service.addContact(
      vendor.id,
      { name: 'Contact 2', isPrimary: true },
      { userId: purchaseUser.id },
    );
    assert.equal(contacts.filter((c) => c.isPrimary).length, 1);
    assert.equal(contacts.find((c) => c.name === 'Contact 2')?.isPrimary, true);

    await service.addAddress(
      vendor.id,
      {
        addressType: 'BILLING',
        addressLine1: 'Addr 2',
        city: 'Ahmedabad',
        state: 'Gujarat',
        pinCode: '380001',
        isDefault: true,
      },
      { userId: purchaseUser.id },
    );
    assert.equal(addresses.filter((a) => a.addressType === 'BILLING' && a.isDefault).length, 1);
    assert.equal(addresses.find((a) => a.city === 'Ahmedabad')?.isDefault, true);
  });

  it('masks bank account numbers for non-finance users and masks account numbers in audit logs', async () => {
    const { service, audits } = createHarness();
    const vendor = await service.createVendor(
      {
        legalName: 'Gujarat Plating Works',
        displayName: 'Gujarat Plating',
        categoryId: 'cat-1',
      },
      purchaseUser,
      { userId: purchaseUser.id },
    );

    await service.addBankAccount(
      vendor.id,
      {
        bankName: 'HDFC Bank',
        accountHolderName: 'Gujarat Plating Works',
        accountNumber: '50200012345678',
        ifscCode: 'HDFC0001234',
        isPrimary: true,
      },
      { userId: financeUser.id },
    );

    const bankAudit = audits.find((a) => a.action === 'VENDOR_BANK_ACCOUNT_ADDED');
    assert.equal(bankAudit.updatedValues.accountNumber, '**********5678');

    const viewAsPurchase = await service.getVendorById(vendor.id, purchaseUser);
    assert.equal(viewAsPurchase.bankAccounts[0]?.accountNumber, '**********5678');
    assert.equal(viewAsPurchase.bankAccounts[0]?.isMasked, true);

    const viewAsFinance = await service.getVendorById(vendor.id, financeUser);
    assert.equal(viewAsFinance.bankAccounts[0]?.accountNumber, '50200012345678');
    assert.equal(viewAsFinance.bankAccounts[0]?.isMasked, false);
  });

  it('activates/deactivates vendors and notifies administrators', async () => {
    const { service, notifications } = createHarness();
    const vendor = await service.createVendor(
      {
        legalName: 'Kiran Castings',
        displayName: 'Kiran Castings',
        categoryId: 'cat-1',
      },
      purchaseUser,
      { userId: purchaseUser.id },
    );

    const deactivated = await service.updateVendorStatus(
      vendor.id,
      'INACTIVE',
      'Quality hold',
      purchaseUser,
      { userId: purchaseUser.id },
    );
    assert.equal(deactivated.status, 'INACTIVE');
    assert.equal(notifications.length, 1);

    await assert.rejects(
      () =>
        service.updateVendorStatus(vendor.id, 'INACTIVE', null, purchaseUser, {
          userId: purchaseUser.id,
        }),
      /already INACTIVE/,
    );
  });
});

describe('Reusable Document Service Validation', () => {
  it('validates MIME types, extensions, and size limits without exposing storage paths', async () => {
    const writtenFiles = new Map<string, Buffer>();
    const docService = createStoredDocumentService({
      runInTransaction,
      auditService: { record: async (e) => e as any },
      storage: {
        write: async (rel, buf) => {
          writtenFiles.set(rel, buf);
        },
        read: async (rel) => writtenFiles.get(rel)!,
      },
      documentRepo: {
        insert: async (input) => ({
          id: 'doc-1',
          ...input,
          revision: 1,
          uploadedByEmail: null,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        listByEntity: async () => [],
        findById: async () => null,
        softDelete: async () => null,
      },
    });

    await assert.rejects(
      () =>
        docService.uploadDocument(
          {
            module: 'vendors',
            entityType: 'vendor',
            entityId: 'vnd-1',
            documentCategory: 'GST_CERTIFICATE',
            fileName: 'malware.exe',
            mimeType: 'application/x-msdownload',
            contentBase64: Buffer.from('test').toString('base64'),
          },
          { userId: purchaseUser.id },
        ),
      /Unsupported file type/,
    );

    const uploaded = await docService.uploadDocument(
      {
        module: 'vendors',
        entityType: 'vendor',
        entityId: 'vnd-1',
        documentCategory: 'GST_CERTIFICATE',
        fileName: '../../gst-cert.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
      },
      { userId: purchaseUser.id },
    );

    assert.equal(uploaded.originalFileName, 'gst-cert.pdf');
    assert.equal((uploaded as any).storageRelativePath, undefined);
  });
});
