import { relations } from 'drizzle-orm';
import { auditLogs } from './auditLogs.schema.js';
import { storedDocuments } from './documents.schema.js';
import {
  commercialActivities,
  commercialFollowups,
  enquiries,
  rfqItems,
  rfqs,
} from './commercial.schema.js';
import { customerContacts, customers } from './customers.schema.js';
import { commercialDocumentLinks, documents } from './documents.schema.js';
import { notifications } from './notifications.schema.js';
import { organizationSettings } from './organizationSettings.schema.js';
import { permissions, rolePermissions, roles, userRoles } from './rbac.schema.js';
import { securityEvents } from './securityEvents.schema.js';
import { refreshTokens, sessions } from './sessions.schema.js';
import { employeeProfiles, users } from './users.schema.js';
import {
  vendorAddresses,
  vendorBankAccounts,
  vendorCategories,
  vendorContacts,
  vendors,
} from './vendors.schema.js';

export const usersRelations = relations(users, ({ one, many }) => ({
  employeeProfile: one(employeeProfiles, {
    fields: [users.id],
    references: [employeeProfiles.userId],
  }),
  userRoles: many(userRoles, { relationName: 'userRoleTarget' }),
  assignedRoles: many(userRoles, { relationName: 'userRoleAssigner' }),
  sessions: many(sessions),
  securityEvents: many(securityEvents),
  auditLogs: many(auditLogs),
  notifications: many(notifications),
  updatedSettings: many(organizationSettings),
}));

export const employeeProfilesRelations = relations(employeeProfiles, ({ one }) => ({
  user: one(users, {
    fields: [employeeProfiles.userId],
    references: [users.id],
  }),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  userRoles: many(userRoles),
  rolePermissions: many(rolePermissions),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
    relationName: 'userRoleTarget',
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
  assignedByUser: one(users, {
    fields: [userRoles.assignedBy],
    references: [users.id],
    relationName: 'userRoleAssigner',
  }),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id],
  }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
  refreshTokens: many(refreshTokens),
  securityEvents: many(securityEvents),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  session: one(sessions, {
    fields: [refreshTokens.sessionId],
    references: [sessions.id],
  }),
  replacedByToken: one(refreshTokens, {
    fields: [refreshTokens.replacedByTokenId],
    references: [refreshTokens.id],
  }),
}));

export const securityEventsRelations = relations(securityEvents, ({ one }) => ({
  user: one(users, {
    fields: [securityEvents.userId],
    references: [users.id],
  }),
  session: one(sessions, {
    fields: [securityEvents.sessionId],
    references: [sessions.id],
  }),
}));

export const organizationSettingsRelations = relations(organizationSettings, ({ one }) => ({
  updatedByUser: one(users, {
    fields: [organizationSettings.updatedBy],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actorUser: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  recipientUser: one(users, {
    fields: [notifications.recipientUserId],
    references: [users.id],
  }),
}));

export const storedDocumentsRelations = relations(storedDocuments, ({ one }) => ({
  uploadedByUser: one(users, {
    fields: [storedDocuments.uploadedBy],
    references: [users.id],
  }),
}));

export const vendorCategoriesRelations = relations(vendorCategories, ({ many }) => ({
  vendors: many(vendors),
}));

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  category: one(vendorCategories, {
    fields: [vendors.categoryId],
    references: [vendorCategories.id],
  }),
  createdByUser: one(users, {
    fields: [vendors.createdBy],
    references: [users.id],
    relationName: 'vendorCreatedBy',
  }),
  updatedByUser: one(users, {
    fields: [vendors.updatedBy],
    references: [users.id],
    relationName: 'vendorUpdatedBy',
  }),
  contacts: many(vendorContacts),
  addresses: many(vendorAddresses),
  bankAccounts: many(vendorBankAccounts),
}));

export const vendorContactsRelations = relations(vendorContacts, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorContacts.vendorId],
    references: [vendors.id],
  }),
}));

export const vendorAddressesRelations = relations(vendorAddresses, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorAddresses.vendorId],
    references: [vendors.id],
  }),
}));

export const vendorBankAccountsRelations = relations(vendorBankAccounts, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorBankAccounts.vendorId],
    references: [vendors.id],
  }),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  contacts: many(customerContacts),
  enquiries: many(enquiries),
  rfqs: many(rfqs),
  documentLinks: many(commercialDocumentLinks),
  createdByUser: one(users, {
    fields: [customers.createdBy],
    references: [users.id],
    relationName: 'customerCreator',
  }),
  updatedByUser: one(users, {
    fields: [customers.updatedBy],
    references: [users.id],
    relationName: 'customerUpdater',
  }),
}));

export const customerContactsRelations = relations(customerContacts, ({ one, many }) => ({
  customer: one(customers, {
    fields: [customerContacts.customerId],
    references: [customers.id],
  }),
  enquiries: many(enquiries),
  rfqs: many(rfqs),
  createdByUser: one(users, {
    fields: [customerContacts.createdBy],
    references: [users.id],
    relationName: 'contactCreator',
  }),
  updatedByUser: one(users, {
    fields: [customerContacts.updatedBy],
    references: [users.id],
    relationName: 'contactUpdater',
  }),
}));

export const enquiriesRelations = relations(enquiries, ({ one, many }) => ({
  customer: one(customers, {
    fields: [enquiries.customerId],
    references: [customers.id],
  }),
  contact: one(customerContacts, {
    fields: [enquiries.contactId],
    references: [customerContacts.id],
  }),
  assignedToUser: one(users, {
    fields: [enquiries.assignedToUserId],
    references: [users.id],
    relationName: 'enquiryAssignee',
  }),
  closedByUser: one(users, {
    fields: [enquiries.closedByUserId],
    references: [users.id],
    relationName: 'enquiryCloser',
  }),
  createdByUser: one(users, {
    fields: [enquiries.createdBy],
    references: [users.id],
    relationName: 'enquiryCreator',
  }),
  updatedByUser: one(users, {
    fields: [enquiries.updatedBy],
    references: [users.id],
    relationName: 'enquiryUpdater',
  }),
  rfqs: many(rfqs),
  activities: many(commercialActivities),
  followups: many(commercialFollowups),
  documentLinks: many(commercialDocumentLinks),
}));

export const rfqsRelations = relations(rfqs, ({ one, many }) => ({
  customer: one(customers, {
    fields: [rfqs.customerId],
    references: [customers.id],
  }),
  enquiry: one(enquiries, {
    fields: [rfqs.enquiryId],
    references: [enquiries.id],
  }),
  contact: one(customerContacts, {
    fields: [rfqs.contactId],
    references: [customerContacts.id],
  }),
  assignedToUser: one(users, {
    fields: [rfqs.assignedToUserId],
    references: [users.id],
    relationName: 'rfqAssignee',
  }),
  createdByUser: one(users, {
    fields: [rfqs.createdBy],
    references: [users.id],
    relationName: 'rfqCreator',
  }),
  updatedByUser: one(users, {
    fields: [rfqs.updatedBy],
    references: [users.id],
    relationName: 'rfqUpdater',
  }),
  items: many(rfqItems),
  activities: many(commercialActivities),
  followups: many(commercialFollowups),
  documentLinks: many(commercialDocumentLinks),
}));

export const rfqItemsRelations = relations(rfqItems, ({ one, many }) => ({
  rfq: one(rfqs, {
    fields: [rfqItems.rfqId],
    references: [rfqs.id],
  }),
  documentLinks: many(commercialDocumentLinks),
}));

export const commercialActivitiesRelations = relations(commercialActivities, ({ one }) => ({
  enquiry: one(enquiries, {
    fields: [commercialActivities.enquiryId],
    references: [enquiries.id],
  }),
  rfq: one(rfqs, {
    fields: [commercialActivities.rfqId],
    references: [rfqs.id],
  }),
  createdByUser: one(users, {
    fields: [commercialActivities.createdByUserId],
    references: [users.id],
    relationName: 'commercialActivityCreator',
  }),
}));

export const commercialFollowupsRelations = relations(commercialFollowups, ({ one }) => ({
  enquiry: one(enquiries, {
    fields: [commercialFollowups.enquiryId],
    references: [enquiries.id],
  }),
  rfq: one(rfqs, {
    fields: [commercialFollowups.rfqId],
    references: [rfqs.id],
  }),
  assignedToUser: one(users, {
    fields: [commercialFollowups.assignedToUserId],
    references: [users.id],
    relationName: 'followupAssignee',
  }),
  completedByUser: one(users, {
    fields: [commercialFollowups.completedByUserId],
    references: [users.id],
    relationName: 'followupCompleter',
  }),
  createdByUser: one(users, {
    fields: [commercialFollowups.createdByUserId],
    references: [users.id],
    relationName: 'followupCreator',
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  uploadedByUser: one(users, {
    fields: [documents.uploadedBy],
    references: [users.id],
    relationName: 'documentUploader',
  }),
  deletedByUser: one(users, {
    fields: [documents.deletedBy],
    references: [users.id],
    relationName: 'documentDeleter',
  }),
  commercialLinks: many(commercialDocumentLinks),
}));

export const commercialDocumentLinksRelations = relations(commercialDocumentLinks, ({ one }) => ({
  document: one(documents, {
    fields: [commercialDocumentLinks.documentId],
    references: [documents.id],
  }),
  customer: one(customers, {
    fields: [commercialDocumentLinks.customerId],
    references: [customers.id],
  }),
  enquiry: one(enquiries, {
    fields: [commercialDocumentLinks.enquiryId],
    references: [enquiries.id],
  }),
  rfq: one(rfqs, {
    fields: [commercialDocumentLinks.rfqId],
    references: [rfqs.id],
  }),
  rfqItem: one(rfqItems, {
    fields: [commercialDocumentLinks.rfqItemId],
    references: [rfqItems.id],
  }),
  createdByUser: one(users, {
    fields: [commercialDocumentLinks.createdBy],
    references: [users.id],
    relationName: 'commercialDocLinkCreator',
  }),
}));
