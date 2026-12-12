# Rollamo-Eng ERP — Vendor Management Module Documentation

## 1. Module Overview
The Vendor Management module provides a centralized, single-location vendor directory for **Rollamo Die & Tool Pvt. Ltd.** It manages suppliers, job-work partners, and subcontracting vendors independently of product/material master data.

## 2. Vendor Lifecycle
1. **Listing & Search (`/vendors`)**: Authorized users browse, search (code, legal/display name, GSTIN), and filter by category, status, city, or state.
2. **Creation (`/vendors/new`)**: Users create a vendor with Basic Info, Contacts, Addresses, Tax & Registration, and Commercial Details. A unique `VENDOR` code (`VND-00001`) is generated transactionally via `documentSequenceService`.
3. **Details & Sub-Resources (`/vendors/:vendorId`)**: View and manage Contacts (single primary enforced), Addresses (single default per address type enforced), Tax & Registration, Commercial & Banking details (account numbers masked unless `vendors.bank_details.view`), Private Documents, and Activity History.
4. **Editing (`/vendors/:vendorId/edit`)**: Safe partial updates preserving immutable `vendorCode` and untouched fields.
5. **Activation / Deactivation (`PATCH /api/v1/vendors/:vendorId/status`)**: Soft status management (`ACTIVE` / `INACTIVE`) preserving historical references and notifying administrators.

## 3. Database Entities & Relationships
- `vendor_categories`: Extensible category master (`RAW_MATERIAL_SUPPLIER`, `CASTING_SUPPLIER`, `PLATING_SUPPLIER`, `HEAT_TREATMENT_SUPPLIER`, `SURFACE_TREATMENT_SUPPLIER`, `TOOLING_SUPPLIER`, `OUTSIDE_JOB_WORK_PARTNER`, `GENERAL_SUPPLIER`).
- `vendors`: Core vendor record with unique `vendor_code` (`vendors_code_lower_uq`), partial unique `gstin` (`vendors_gstin_lower_uq`) & `pan` (`vendors_pan_lower_uq`), and `created_by`/`updated_by` references to `users`.
- `vendor_contacts`: 1-to-many contacts with DB-enforced single primary (`vendor_contacts_one_primary_uq`).
- `vendor_addresses`: 1-to-many addresses (`REGISTERED`, `BILLING`, `OFFICE`, `OTHER`) with DB-enforced single default per type (`vendor_addresses_one_default_per_type_uq`).
- `vendor_bank_accounts`: 1-to-many banking records with masked output for unauthorized viewers.
- `stored_documents`: Reusable private document metadata table (`module: 'vendors'`, `entityType: 'vendor'`, `entityId: vendorId`).

## 4. API Endpoints
Base path: `/api/v1/vendors` and `/api/v1/documents`:
- `GET /vendors/categories`, `POST /vendors/categories`, `PATCH /vendors/categories/:categoryId`
- `GET /vendors`, `POST /vendors`, `GET /vendors/:vendorId`, `PATCH /vendors/:vendorId`, `PATCH /vendors/:vendorId/status`
- `POST /vendors/:vendorId/contacts`, `PATCH /vendors/:vendorId/contacts/:contactId`, `DELETE /vendors/:vendorId/contacts/:contactId`
- `POST /vendors/:vendorId/addresses`, `PATCH /vendors/:vendorId/addresses/:addressId`, `DELETE /vendors/:vendorId/addresses/:addressId`
- `POST /vendors/:vendorId/bank-accounts`, `DELETE /vendors/:vendorId/bank-accounts/:bankAccountId`
- `POST /vendors/:vendorId/documents`, `DELETE /vendors/:vendorId/documents/:documentId`
- `GET /documents/:documentId/download`

## 5. Request & Response Examples
**Create Vendor (`POST /api/v1/vendors`):**
```json
{
  "legalName": "Apex Tool Steels Pvt. Ltd.",
  "displayName": "Apex Tool Steels",
  "categoryId": "<category-uuid>",
  "vendorType": "MANUFACTURER",
  "gstin": "24AABCA1234F1Z5",
  "pan": "AABCA1234F",
  "defaultCurrency": "INR",
  "paymentTerms": "Net 30 Days",
  "creditPeriodDays": 30,
  "tdsApplicable": false,
  "contacts": [{ "name": "Rajesh Patel", "mobile": "9876543210", "isPrimary": true }],
  "addresses": [{ "addressType": "REGISTERED", "addressLine1": "Plot 12, GIDC", "city": "Vadodara", "state": "Gujarat", "pinCode": "391775", "isDefault": true }]
}
```
Response (`201 Created`): `{ "success": true, "data": { "id": "...", "vendorCode": "VND-00001", ... } }`

## 6. Permission Requirements
- `vendors.vendor.view` (or `purchase.vendors.read`), `vendors.vendor.create` (`purchase.vendors.create`), `vendors.vendor.update` (`purchase.vendors.update`)
- `vendors.vendor.activate`, `vendors.vendor.deactivate`
- `vendors.contact.manage`, `vendors.address.manage`
- `vendors.document.view` (`documents.files.read`), `vendors.document.upload` (`documents.files.upload`), `vendors.document.delete` (`documents.files.delete`)
- `vendors.category.manage`, `vendors.bank_details.view`, `vendors.bank_details.manage`

## 7. Validation Rules
- GSTIN: 15-char Indian GSTIN regex; PAN: 10-char PAN regex; CIN: 21-char CIN regex; IFSC: 11-char IFSC regex.
- Unique `vendor_code`, unique `gstin` (when present), unique `pan` (when present).
- Credit period >= 0 days.

## 8. Audit Behavior
All mutations (`VENDOR_CREATED`, `VENDOR_UPDATED`, `VENDOR_ACTIVATED`, `VENDOR_DEACTIVATED`, `VENDOR_CONTACT_*`, `VENDOR_ADDRESS_*`, `VENDOR_BANK_ACCOUNT_*`, `DOCUMENT_UPLOADED`, `DOCUMENT_DELETED`) are persisted to `audit_logs` inside the mutation's PostgreSQL transaction. Bank account numbers are masked (`******1234`) before auditing.

## 9. Document Handling
Files are validated against an explicit MIME & extension allowlist (`pdf`, `png`, `jpg`, `webp`, `csv`, `xls`, `xlsx`) and a 5 MB max size, stored with UUID filenames in `storage/private-documents/` outside any public web root, and downloaded only through RBAC-authorized `GET /api/v1/documents/:documentId/download` with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

## 10. Setup & Migration Instructions
```bash
cd backend
npm run db:migrate
npm run db:seed
```

## 11. Future Integration Points
Future **Purchase Orders**, **Goods Receipt (GRN)**, **Subcontracting**, **Outside Job Work**, **Accounts & Payments**, and **Vendor Performance** modules should reference `vendors.id` via foreign key (`ON DELETE RESTRICT`) and filter selectable vendors by `status = 'ACTIVE'` while keeping historical `INACTIVE` vendors visible in past transactions.
