import { relations } from 'drizzle-orm';
import { auditLogs } from './auditLogs.schema.js';
import { storedDocuments } from './documents.schema.js';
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
