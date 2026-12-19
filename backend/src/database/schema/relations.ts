import { relations } from "drizzle-orm";
import { auditLogs } from "./auditLogs.schema.js";
import { storedDocuments } from "./documents.schema.js";
import {
  commercialActivities,
  commercialFollowups,
  enquiries,
  rfqItems,
  rfqs,
} from "./commercial.schema.js";
import { customerContacts, customers } from "./customers.schema.js";
import { commercialDocumentLinks, documents } from "./documents.schema.js";
import {
  costingEngineeringInvalidations,
  costingMaterialItems,
  costingProcessOperations,
  costingQuantityBreaks,
  costingSheets,
  costingToolingAndCharges,
} from "./costing.schema.js";
import {
  dfmObservations,
  dfmReviews,
  engineeringDrawingRevisions,
} from "./engineering.schema.js";
import { notifications } from "./notifications.schema.js";
import { organizations } from "./organization.schema.js";
import { organizationSettings } from "./organizationSettings.schema.js";
import {
  quotationDocuments,
  quotationHeaders,
  quotationItemCharges,
  quotationItems,
  quotationStatusHistory,
  quotationTerms,
} from "./quotation.schema.js";
import {
  salesOrderAmendments,
  salesOrderDeliverySchedules,
  salesOrderDocuments,
  salesOrderHeaders,
  salesOrderItemCharges,
  salesOrderItems,
  salesOrderRevisions,
  salesOrderStatusHistory,
  salesOrderTerms,
} from "./salesOrders.schema.js";
import {
  machineCategories,
  machines,
  machineStatusHistory,
} from "./machines.schema.js";
import {
  machineMaintenanceDocuments,
  machineMaintenanceOrderEvents,
  machineMaintenanceOrders,
  machineMaintenancePlans,
  machinePmPostponements,
} from "./maintenance.schema.js";
import {
  permissions,
  rolePermissions,
  roles,
  userRoles,
} from "./rbac.schema.js";
import { securityEvents } from "./securityEvents.schema.js";
import { refreshTokens, sessions } from "./sessions.schema.js";
import {
  shiftBreakIntervals,
  shiftDefinitionRevisions,
  shiftDefinitions,
} from "./shifts.schema.js";
import {
  shiftCalendarExceptions,
  shiftCalendarHolidays,
  shiftCalendarShiftSchedules,
  shiftCalendarWeeklyOffRules,
  shiftCalendars,
} from "./shiftCalendars.schema.js";
import { employeeShiftAssignments } from "./shiftAssignments.schema.js";
import {
  employeeSkillDocuments,
  employeeSkills,
  skillCategories,
  skillDefinitions,
  skillProficiencyLevels,
  skillProficiencyScales,
} from "./skills.schema.js";
import { employeeProfiles, users } from "./users.schema.js";
import {
  vendorAddresses,
  vendorBankAccounts,
  vendorCategories,
  vendorContacts,
  vendors,
} from "./vendors.schema.js";
import {
  parts,
  rawMaterialSizes,
  rawMaterialSuppliers,
  rawMaterials,
} from "./itemMaster.schema.js";
import { bomHeaders, bomLines, bomRevisions } from "./bom.schema.js";

export const usersRelations = relations(users, ({ one, many }) => ({
  employeeProfile: one(employeeProfiles, {
    fields: [users.id],
    references: [employeeProfiles.userId],
  }),
  userRoles: many(userRoles, { relationName: "userRoleTarget" }),
  assignedRoles: many(userRoles, { relationName: "userRoleAssigner" }),
  sessions: many(sessions),
  securityEvents: many(securityEvents),
  auditLogs: many(auditLogs),
  notifications: many(notifications),
  updatedSettings: many(organizationSettings),
}));

export const employeeProfilesRelations = relations(
  employeeProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [employeeProfiles.userId],
      references: [users.id],
    }),
    shiftAssignments: many(employeeShiftAssignments),
    skills: many(employeeSkills),
  }),
);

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
    relationName: "userRoleTarget",
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
  assignedByUser: one(users, {
    fields: [userRoles.assignedBy],
    references: [users.id],
    relationName: "userRoleAssigner",
  }),
}));

export const rolePermissionsRelations = relations(
  rolePermissions,
  ({ one }) => ({
    role: one(roles, {
      fields: [rolePermissions.roleId],
      references: [roles.id],
    }),
    permission: one(permissions, {
      fields: [rolePermissions.permissionId],
      references: [permissions.id],
    }),
  }),
);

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

export const organizationSettingsRelations = relations(
  organizationSettings,
  ({ one }) => ({
    updatedByUser: one(users, {
      fields: [organizationSettings.updatedBy],
      references: [users.id],
    }),
  }),
);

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

export const storedDocumentsRelations = relations(
  storedDocuments,
  ({ one }) => ({
    uploadedByUser: one(users, {
      fields: [storedDocuments.uploadedBy],
      references: [users.id],
    }),
  }),
);

export const vendorCategoriesRelations = relations(
  vendorCategories,
  ({ many }) => ({
    vendors: many(vendors),
  }),
);

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  category: one(vendorCategories, {
    fields: [vendors.categoryId],
    references: [vendorCategories.id],
  }),
  createdByUser: one(users, {
    fields: [vendors.createdBy],
    references: [users.id],
    relationName: "vendorCreatedBy",
  }),
  updatedByUser: one(users, {
    fields: [vendors.updatedBy],
    references: [users.id],
    relationName: "vendorUpdatedBy",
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

export const vendorAddressesRelations = relations(
  vendorAddresses,
  ({ one }) => ({
    vendor: one(vendors, {
      fields: [vendorAddresses.vendorId],
      references: [vendors.id],
    }),
  }),
);

export const vendorBankAccountsRelations = relations(
  vendorBankAccounts,
  ({ one }) => ({
    vendor: one(vendors, {
      fields: [vendorBankAccounts.vendorId],
      references: [vendors.id],
    }),
  }),
);

export const customersRelations = relations(customers, ({ one, many }) => ({
  contacts: many(customerContacts),
  enquiries: many(enquiries),
  rfqs: many(rfqs),
  documentLinks: many(commercialDocumentLinks),
  createdByUser: one(users, {
    fields: [customers.createdBy],
    references: [users.id],
    relationName: "customerCreator",
  }),
  updatedByUser: one(users, {
    fields: [customers.updatedBy],
    references: [users.id],
    relationName: "customerUpdater",
  }),
}));

export const customerContactsRelations = relations(
  customerContacts,
  ({ one, many }) => ({
    customer: one(customers, {
      fields: [customerContacts.customerId],
      references: [customers.id],
    }),
    enquiries: many(enquiries),
    rfqs: many(rfqs),
    createdByUser: one(users, {
      fields: [customerContacts.createdBy],
      references: [users.id],
      relationName: "contactCreator",
    }),
    updatedByUser: one(users, {
      fields: [customerContacts.updatedBy],
      references: [users.id],
      relationName: "contactUpdater",
    }),
  }),
);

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
    relationName: "enquiryAssignee",
  }),
  closedByUser: one(users, {
    fields: [enquiries.closedByUserId],
    references: [users.id],
    relationName: "enquiryCloser",
  }),
  createdByUser: one(users, {
    fields: [enquiries.createdBy],
    references: [users.id],
    relationName: "enquiryCreator",
  }),
  updatedByUser: one(users, {
    fields: [enquiries.updatedBy],
    references: [users.id],
    relationName: "enquiryUpdater",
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
    relationName: "rfqAssignee",
  }),
  createdByUser: one(users, {
    fields: [rfqs.createdBy],
    references: [users.id],
    relationName: "rfqCreator",
  }),
  updatedByUser: one(users, {
    fields: [rfqs.updatedBy],
    references: [users.id],
    relationName: "rfqUpdater",
  }),
  items: many(rfqItems),
  dfmReviews: many(dfmReviews),
  costingSheets: many(costingSheets),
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
  drawingRevisions: many(engineeringDrawingRevisions),
  dfmReviews: many(dfmReviews),
  dfmObservations: many(dfmObservations),
  costingSheets: many(costingSheets),
  costingEngineeringInvalidations: many(costingEngineeringInvalidations),
}));

export const commercialActivitiesRelations = relations(
  commercialActivities,
  ({ one }) => ({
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
      relationName: "commercialActivityCreator",
    }),
  }),
);

export const commercialFollowupsRelations = relations(
  commercialFollowups,
  ({ one }) => ({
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
      relationName: "followupAssignee",
    }),
    completedByUser: one(users, {
      fields: [commercialFollowups.completedByUserId],
      references: [users.id],
      relationName: "followupCompleter",
    }),
    createdByUser: one(users, {
      fields: [commercialFollowups.createdByUserId],
      references: [users.id],
      relationName: "followupCreator",
    }),
  }),
);

export const documentsRelations = relations(documents, ({ one, many }) => ({
  uploadedByUser: one(users, {
    fields: [documents.uploadedBy],
    references: [users.id],
    relationName: "documentUploader",
  }),
  deletedByUser: one(users, {
    fields: [documents.deletedBy],
    references: [users.id],
    relationName: "documentDeleter",
  }),
  commercialLinks: many(commercialDocumentLinks),
  drawingRevision: one(engineeringDrawingRevisions, {
    fields: [documents.id],
    references: [engineeringDrawingRevisions.documentId],
  }),
}));

export const commercialDocumentLinksRelations = relations(
  commercialDocumentLinks,
  ({ one }) => ({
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
      relationName: "commercialDocLinkCreator",
    }),
  }),
);

export const engineeringDrawingRevisionsRelations = relations(
  engineeringDrawingRevisions,
  ({ one, many }) => ({
    rfqItem: one(rfqItems, {
      fields: [engineeringDrawingRevisions.rfqItemId],
      references: [rfqItems.id],
    }),
    document: one(documents, {
      fields: [engineeringDrawingRevisions.documentId],
      references: [documents.id],
    }),
    supersededByRevision: one(engineeringDrawingRevisions, {
      fields: [engineeringDrawingRevisions.supersededByRevisionId],
      references: [engineeringDrawingRevisions.id],
      relationName: "drawingRevisionSupersession",
    }),
    createdByUser: one(users, {
      fields: [engineeringDrawingRevisions.createdBy],
      references: [users.id],
      relationName: "drawingRevisionCreator",
    }),
    updatedByUser: one(users, {
      fields: [engineeringDrawingRevisions.updatedBy],
      references: [users.id],
      relationName: "drawingRevisionUpdater",
    }),
    targetedByReviews: many(dfmReviews),
    observations: many(dfmObservations),
    costingSheets: many(costingSheets),
  }),
);

export const dfmReviewsRelations = relations(dfmReviews, ({ one, many }) => ({
  rfq: one(rfqs, {
    fields: [dfmReviews.rfqId],
    references: [rfqs.id],
  }),
  rfqItem: one(rfqItems, {
    fields: [dfmReviews.rfqItemId],
    references: [rfqItems.id],
  }),
  targetRevision: one(engineeringDrawingRevisions, {
    fields: [dfmReviews.targetRevisionId],
    references: [engineeringDrawingRevisions.id],
  }),
  supersedesReview: one(dfmReviews, {
    fields: [dfmReviews.supersedesReviewId],
    references: [dfmReviews.id],
    relationName: "dfmReviewSupersession",
  }),
  assignedEngineer: one(users, {
    fields: [dfmReviews.assignedEngineerId],
    references: [users.id],
    relationName: "dfmReviewAssignee",
  }),
  submittedByUser: one(users, {
    fields: [dfmReviews.submittedBy],
    references: [users.id],
    relationName: "dfmReviewSubmitter",
  }),
  reviewedByUser: one(users, {
    fields: [dfmReviews.reviewedBy],
    references: [users.id],
    relationName: "dfmReviewReviewer",
  }),
  approvedByUser: one(users, {
    fields: [dfmReviews.approvedBy],
    references: [users.id],
    relationName: "dfmReviewApprover",
  }),
  createdByUser: one(users, {
    fields: [dfmReviews.createdBy],
    references: [users.id],
    relationName: "dfmReviewCreator",
  }),
  updatedByUser: one(users, {
    fields: [dfmReviews.updatedBy],
    references: [users.id],
    relationName: "dfmReviewUpdater",
  }),
  observations: many(dfmObservations),
  costingSheets: many(costingSheets),
}));

export const dfmObservationsRelations = relations(
  dfmObservations,
  ({ one }) => ({
    dfmReview: one(dfmReviews, {
      fields: [dfmObservations.dfmReviewId],
      references: [dfmReviews.id],
    }),
    rfqItem: one(rfqItems, {
      fields: [dfmObservations.rfqItemId],
      references: [rfqItems.id],
    }),
    drawingRevision: one(engineeringDrawingRevisions, {
      fields: [dfmObservations.drawingRevisionId],
      references: [engineeringDrawingRevisions.id],
    }),
    resolvedByUser: one(users, {
      fields: [dfmObservations.resolvedBy],
      references: [users.id],
      relationName: "dfmObservationResolver",
    }),
    createdByUser: one(users, {
      fields: [dfmObservations.createdBy],
      references: [users.id],
      relationName: "dfmObservationCreator",
    }),
    updatedByUser: one(users, {
      fields: [dfmObservations.updatedBy],
      references: [users.id],
      relationName: "dfmObservationUpdater",
    }),
  }),
);

export const costingSheetsRelations = relations(
  costingSheets,
  ({ one, many }) => ({
    rfq: one(rfqs, {
      fields: [costingSheets.rfqId],
      references: [rfqs.id],
    }),
    rfqItem: one(rfqItems, {
      fields: [costingSheets.rfqItemId],
      references: [rfqItems.id],
    }),
    dfmReview: one(dfmReviews, {
      fields: [costingSheets.dfmReviewId],
      references: [dfmReviews.id],
    }),
    drawingRevision: one(engineeringDrawingRevisions, {
      fields: [costingSheets.drawingRevisionId],
      references: [engineeringDrawingRevisions.id],
    }),
    supersedesCosting: one(costingSheets, {
      fields: [costingSheets.supersedesCostingId],
      references: [costingSheets.id],
      relationName: "costingSupersession",
    }),
    assignedToUser: one(users, {
      fields: [costingSheets.assignedToUserId],
      references: [users.id],
      relationName: "costingAssignee",
    }),
    calculatedByUser: one(users, {
      fields: [costingSheets.calculatedBy],
      references: [users.id],
      relationName: "costingCalculator",
    }),
    submittedByUser: one(users, {
      fields: [costingSheets.submittedBy],
      references: [users.id],
      relationName: "costingSubmitter",
    }),
    approvedByUser: one(users, {
      fields: [costingSheets.approvedBy],
      references: [users.id],
      relationName: "costingApprover",
    }),
    rejectedByUser: one(users, {
      fields: [costingSheets.rejectedBy],
      references: [users.id],
      relationName: "costingRejecter",
    }),
    cancelledByUser: one(users, {
      fields: [costingSheets.cancelledBy],
      references: [users.id],
      relationName: "costingCanceller",
    }),
    createdByUser: one(users, {
      fields: [costingSheets.createdBy],
      references: [users.id],
      relationName: "costingCreator",
    }),
    updatedByUser: one(users, {
      fields: [costingSheets.updatedBy],
      references: [users.id],
      relationName: "costingUpdater",
    }),
    materialItems: many(costingMaterialItems),
    processOperations: many(costingProcessOperations),
    toolingAndCharges: many(costingToolingAndCharges),
    quantityBreaks: many(costingQuantityBreaks),
    engineeringInvalidations: many(costingEngineeringInvalidations),
  }),
);

export const costingMaterialItemsRelations = relations(
  costingMaterialItems,
  ({ one }) => ({
    costingSheet: one(costingSheets, {
      fields: [costingMaterialItems.costingSheetId],
      references: [costingSheets.id],
    }),
  }),
);

export const costingProcessOperationsRelations = relations(
  costingProcessOperations,
  ({ one }) => ({
    costingSheet: one(costingSheets, {
      fields: [costingProcessOperations.costingSheetId],
      references: [costingSheets.id],
    }),
  }),
);

export const costingToolingAndChargesRelations = relations(
  costingToolingAndCharges,
  ({ one }) => ({
    costingSheet: one(costingSheets, {
      fields: [costingToolingAndCharges.costingSheetId],
      references: [costingSheets.id],
    }),
  }),
);

export const costingQuantityBreaksRelations = relations(
  costingQuantityBreaks,
  ({ one }) => ({
    costingSheet: one(costingSheets, {
      fields: [costingQuantityBreaks.costingSheetId],
      references: [costingSheets.id],
    }),
  }),
);

export const costingEngineeringInvalidationsRelations = relations(
  costingEngineeringInvalidations,
  ({ one }) => ({
    costingSheet: one(costingSheets, {
      fields: [costingEngineeringInvalidations.costingSheetId],
      references: [costingSheets.id],
    }),
    rfqItem: one(rfqItems, {
      fields: [costingEngineeringInvalidations.rfqItemId],
      references: [rfqItems.id],
    }),
    supersededDfmReview: one(dfmReviews, {
      fields: [costingEngineeringInvalidations.supersededDfmReviewId],
      references: [dfmReviews.id],
      relationName: "invalidatedSupersededReview",
    }),
    reopenedDfmReview: one(dfmReviews, {
      fields: [costingEngineeringInvalidations.reopenedDfmReviewId],
      references: [dfmReviews.id],
      relationName: "invalidatedReopenedReview",
    }),
    supersededDrawingRevision: one(engineeringDrawingRevisions, {
      fields: [costingEngineeringInvalidations.supersededDrawingRevisionId],
      references: [engineeringDrawingRevisions.id],
      relationName: "invalidatedSupersededDrawing",
    }),
    newDrawingRevision: one(engineeringDrawingRevisions, {
      fields: [costingEngineeringInvalidations.newDrawingRevisionId],
      references: [engineeringDrawingRevisions.id],
      relationName: "invalidatedNewDrawing",
    }),
    invalidatedByUser: one(users, {
      fields: [costingEngineeringInvalidations.invalidatedBy],
      references: [users.id],
      relationName: "costingInvalidationActor",
    }),
    acknowledgedByUser: one(users, {
      fields: [costingEngineeringInvalidations.acknowledgedBy],
      references: [users.id],
      relationName: "costingInvalidationAcknowledger",
    }),
  }),
);

export const quotationHeadersRelations = relations(
  quotationHeaders,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [quotationHeaders.organizationId],
      references: [organizations.id],
    }),
    customer: one(customers, {
      fields: [quotationHeaders.customerId],
      references: [customers.id],
    }),
    contact: one(customerContacts, {
      fields: [quotationHeaders.contactId],
      references: [customerContacts.id],
    }),
    primaryRfq: one(rfqs, {
      fields: [quotationHeaders.primaryRfqId],
      references: [rfqs.id],
    }),
    supersedesQuotation: one(quotationHeaders, {
      fields: [quotationHeaders.supersedesQuotationId],
      references: [quotationHeaders.id],
      relationName: "quotationSupersession",
    }),
    calculatedByUser: one(users, {
      fields: [quotationHeaders.calculatedBy],
      references: [users.id],
      relationName: "quotationCalculator",
    }),
    submittedByUser: one(users, {
      fields: [quotationHeaders.submittedBy],
      references: [users.id],
      relationName: "quotationSubmitter",
    }),
    approvedByUser: one(users, {
      fields: [quotationHeaders.approvedBy],
      references: [users.id],
      relationName: "quotationApprover",
    }),
    rejectedByUser: one(users, {
      fields: [quotationHeaders.rejectedBy],
      references: [users.id],
      relationName: "quotationRejecter",
    }),
    issuedByUser: one(users, {
      fields: [quotationHeaders.issuedBy],
      references: [users.id],
      relationName: "quotationIssuer",
    }),
    sentByUser: one(users, {
      fields: [quotationHeaders.sentBy],
      references: [users.id],
      relationName: "quotationSender",
    }),
    acceptedByUser: one(users, {
      fields: [quotationHeaders.acceptedBy],
      references: [users.id],
      relationName: "quotationAcceptor",
    }),
    cancelledByUser: one(users, {
      fields: [quotationHeaders.cancelledBy],
      references: [users.id],
      relationName: "quotationCanceller",
    }),
    supersededByUser: one(users, {
      fields: [quotationHeaders.supersededBy],
      references: [users.id],
      relationName: "quotationSuperseder",
    }),
    createdByUser: one(users, {
      fields: [quotationHeaders.createdBy],
      references: [users.id],
      relationName: "quotationCreator",
    }),
    updatedByUser: one(users, {
      fields: [quotationHeaders.updatedBy],
      references: [users.id],
      relationName: "quotationUpdater",
    }),
    items: many(quotationItems),
    itemCharges: many(quotationItemCharges),
    terms: many(quotationTerms),
    statusHistory: many(quotationStatusHistory),
    documents: many(quotationDocuments),
  }),
);

export const quotationItemsRelations = relations(
  quotationItems,
  ({ one, many }) => ({
    quotation: one(quotationHeaders, {
      fields: [quotationItems.quotationId],
      references: [quotationHeaders.id],
    }),
    rfq: one(rfqs, {
      fields: [quotationItems.rfqId],
      references: [rfqs.id],
    }),
    rfqItem: one(rfqItems, {
      fields: [quotationItems.rfqItemId],
      references: [rfqItems.id],
    }),
    costingSheet: one(costingSheets, {
      fields: [quotationItems.costingSheetId],
      references: [costingSheets.id],
    }),
    costingQuantityBreak: one(costingQuantityBreaks, {
      fields: [quotationItems.costingQuantityBreakId],
      references: [costingQuantityBreaks.id],
    }),
    dfmReview: one(dfmReviews, {
      fields: [quotationItems.dfmReviewId],
      references: [dfmReviews.id],
    }),
    drawingRevision: one(engineeringDrawingRevisions, {
      fields: [quotationItems.drawingRevisionId],
      references: [engineeringDrawingRevisions.id],
    }),
    sourceApprovedByUser: one(users, {
      fields: [quotationItems.sourceApprovedBy],
      references: [users.id],
      relationName: "quotationItemCostingApprover",
    }),
    charges: many(quotationItemCharges),
  }),
);

export const quotationItemChargesRelations = relations(
  quotationItemCharges,
  ({ one }) => ({
    quotation: one(quotationHeaders, {
      fields: [quotationItemCharges.quotationId],
      references: [quotationHeaders.id],
    }),
    quotationItem: one(quotationItems, {
      fields: [quotationItemCharges.quotationItemId],
      references: [quotationItems.id],
    }),
  }),
);

export const quotationTermsRelations = relations(quotationTerms, ({ one }) => ({
  quotation: one(quotationHeaders, {
    fields: [quotationTerms.quotationId],
    references: [quotationHeaders.id],
  }),
}));

export const quotationStatusHistoryRelations = relations(
  quotationStatusHistory,
  ({ one }) => ({
    quotation: one(quotationHeaders, {
      fields: [quotationStatusHistory.quotationId],
      references: [quotationHeaders.id],
    }),
    actorUser: one(users, {
      fields: [quotationStatusHistory.actorUserId],
      references: [users.id],
      relationName: "quotationStatusActor",
    }),
  }),
);

export const quotationDocumentsRelations = relations(
  quotationDocuments,
  ({ one }) => ({
    quotation: one(quotationHeaders, {
      fields: [quotationDocuments.quotationId],
      references: [quotationHeaders.id],
    }),
    document: one(documents, {
      fields: [quotationDocuments.documentId],
      references: [documents.id],
    }),
    generatedByUser: one(users, {
      fields: [quotationDocuments.generatedBy],
      references: [users.id],
      relationName: "quotationDocGenerator",
    }),
  }),
);

export const rawMaterialsRelations = relations(rawMaterials, ({ many }) => ({
  sizes: many(rawMaterialSizes),
  suppliers: many(rawMaterialSuppliers),
  parts: many(parts),
}));

export const rawMaterialSizesRelations = relations(
  rawMaterialSizes,
  ({ one, many }) => ({
    rawMaterial: one(rawMaterials, {
      fields: [rawMaterialSizes.rawMaterialId],
      references: [rawMaterials.id],
    }),
    suppliers: many(rawMaterialSuppliers),
    parts: many(parts),
  }),
);

export const rawMaterialSuppliersRelations = relations(
  rawMaterialSuppliers,
  ({ one }) => ({
    rawMaterial: one(rawMaterials, {
      fields: [rawMaterialSuppliers.rawMaterialId],
      references: [rawMaterials.id],
    }),
    rawMaterialSize: one(rawMaterialSizes, {
      fields: [rawMaterialSuppliers.rawMaterialSizeId],
      references: [rawMaterialSizes.id],
    }),
    vendor: one(vendors, {
      fields: [rawMaterialSuppliers.vendorId],
      references: [vendors.id],
    }),
  }),
);

export const partsRelations = relations(parts, ({ one }) => ({
  rawMaterial: one(rawMaterials, {
    fields: [parts.rawMaterialId],
    references: [rawMaterials.id],
  }),
  rawMaterialSize: one(rawMaterialSizes, {
    fields: [parts.rawMaterialSizeId],
    references: [rawMaterialSizes.id],
  }),
}));
export const salesOrderHeadersRelations = relations(
  salesOrderHeaders,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [salesOrderHeaders.organizationId],
      references: [organizations.id],
    }),
    customer: one(customers, {
      fields: [salesOrderHeaders.customerId],
      references: [customers.id],
    }),
    contact: one(customerContacts, {
      fields: [salesOrderHeaders.contactId],
      references: [customerContacts.id],
    }),
    quotation: one(quotationHeaders, {
      fields: [salesOrderHeaders.quotationId],
      references: [quotationHeaders.id],
    }),
    primaryRfq: one(rfqs, {
      fields: [salesOrderHeaders.primaryRfqId],
      references: [rfqs.id],
    }),
    items: many(salesOrderItems),
    itemCharges: many(salesOrderItemCharges),
    deliverySchedules: many(salesOrderDeliverySchedules),
    terms: many(salesOrderTerms),
    amendments: many(salesOrderAmendments),
    revisions: many(salesOrderRevisions),
    statusHistory: many(salesOrderStatusHistory),
    documents: many(salesOrderDocuments),
  }),
);

export const salesOrderItemsRelations = relations(
  salesOrderItems,
  ({ one, many }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderItems.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    quotationItem: one(quotationItems, {
      fields: [salesOrderItems.quotationItemId],
      references: [quotationItems.id],
    }),
    rfqItem: one(rfqItems, {
      fields: [salesOrderItems.rfqItemId],
      references: [rfqItems.id],
    }),
    charges: many(salesOrderItemCharges),
    deliverySchedules: many(salesOrderDeliverySchedules),
  }),
);

export const salesOrderItemChargesRelations = relations(
  salesOrderItemCharges,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderItemCharges.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    salesOrderItem: one(salesOrderItems, {
      fields: [salesOrderItemCharges.salesOrderItemId],
      references: [salesOrderItems.id],
    }),
    quotationItemCharge: one(quotationItemCharges, {
      fields: [salesOrderItemCharges.quotationItemChargeId],
      references: [quotationItemCharges.id],
    }),
  }),
);

export const salesOrderDeliverySchedulesRelations = relations(
  salesOrderDeliverySchedules,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderDeliverySchedules.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    salesOrderItem: one(salesOrderItems, {
      fields: [salesOrderDeliverySchedules.salesOrderItemId],
      references: [salesOrderItems.id],
    }),
  }),
);

export const salesOrderTermsRelations = relations(
  salesOrderTerms,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderTerms.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
  }),
);

export const salesOrderAmendmentsRelations = relations(
  salesOrderAmendments,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderAmendments.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
  }),
);

export const salesOrderRevisionsRelations = relations(
  salesOrderRevisions,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderRevisions.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    amendment: one(salesOrderAmendments, {
      fields: [salesOrderRevisions.amendmentId],
      references: [salesOrderAmendments.id],
    }),
  }),
);

export const salesOrderStatusHistoryRelations = relations(
  salesOrderStatusHistory,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderStatusHistory.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
  }),
);

export const salesOrderDocumentsRelations = relations(
  salesOrderDocuments,
  ({ one }) => ({
    salesOrder: one(salesOrderHeaders, {
      fields: [salesOrderDocuments.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    document: one(documents, {
      fields: [salesOrderDocuments.documentId],
      references: [documents.id],
    }),
  }),
);

export const bomHeadersRelations = relations(bomHeaders, ({ one, many }) => ({
  parentPart: one(parts, {
    fields: [bomHeaders.parentPartId],
    references: [parts.id],
  }),
  activeRevision: one(bomRevisions, {
    fields: [bomHeaders.activeRevisionId],
    references: [bomRevisions.id],
    relationName: "bomHeaderActiveRevision",
  }),
  revisions: many(bomRevisions, { relationName: "bomHeaderRevisions" }),
}));

export const bomRevisionsRelations = relations(bomRevisions, ({ one, many }) => ({
  bom: one(bomHeaders, {
    fields: [bomRevisions.bomId],
    references: [bomHeaders.id],
    relationName: "bomHeaderRevisions",
  }),
  lines: many(bomLines),
}));

export const bomLinesRelations = relations(bomLines, ({ one }) => ({
  revision: one(bomRevisions, {
    fields: [bomLines.bomRevisionId],
    references: [bomRevisions.id],
  }),
  componentPart: one(parts, {
    fields: [bomLines.componentPartId],
    references: [parts.id],
  }),
  rawMaterial: one(rawMaterials, {
    fields: [bomLines.rawMaterialId],
    references: [rawMaterials.id],
  }),
  rawMaterialSize: one(rawMaterialSizes, {
    fields: [bomLines.rawMaterialSizeId],
    references: [rawMaterialSizes.id],
  }),
}));
export const machineCategoriesRelations = relations(
  machineCategories,
  ({ many }) => ({
    machines: many(machines),
  }),
);

export const machinesRelations = relations(
  machines,
  ({ one, many }) => ({
    category: one(machineCategories, {
      fields: [machines.categoryId],
      references: [machineCategories.id],
    }),
    statusHistory: many(machineStatusHistory),
    maintenancePlans: many(machineMaintenancePlans),
    maintenanceOrders: many(machineMaintenanceOrders),
    createdByUser: one(users, {
      fields: [machines.createdBy],
      references: [users.id],
      relationName: "machineCreatedBy",
    }),
    updatedByUser: one(users, {
      fields: [machines.updatedBy],
      references: [users.id],
      relationName: "machineUpdatedBy",
    }),
  }),
);

export const machineStatusHistoryRelations = relations(
  machineStatusHistory,
  ({ one }) => ({
    machine: one(machines, {
      fields: [machineStatusHistory.machineId],
      references: [machines.id],
    }),
    changedByUser: one(users, {
      fields: [machineStatusHistory.changedBy],
      references: [users.id],
      relationName: "machineStatusChangedBy",
    }),
  }),
);

export const machineMaintenancePlansRelations = relations(
  machineMaintenancePlans,
  ({ one, many }) => ({
    machine: one(machines, {
      fields: [machineMaintenancePlans.machineId],
      references: [machines.id],
    }),
    orders: many(machineMaintenanceOrders),
    postponements: many(machinePmPostponements),
    createdByUser: one(users, {
      fields: [machineMaintenancePlans.createdBy],
      references: [users.id],
      relationName: "pmPlanCreatedBy",
    }),
    updatedByUser: one(users, {
      fields: [machineMaintenancePlans.updatedBy],
      references: [users.id],
      relationName: "pmPlanUpdatedBy",
    }),
  }),
);

export const machineMaintenanceOrdersRelations = relations(
  machineMaintenanceOrders,
  ({ one, many }) => ({
    machine: one(machines, {
      fields: [machineMaintenanceOrders.machineId],
      references: [machines.id],
    }),
    plan: one(machineMaintenancePlans, {
      fields: [machineMaintenanceOrders.planId],
      references: [machineMaintenancePlans.id],
    }),
    assignedEmployee: one(employeeProfiles, {
      fields: [machineMaintenanceOrders.assignedEmployeeId],
      references: [employeeProfiles.id],
    }),
    postponements: many(machinePmPostponements),
    documents: many(machineMaintenanceDocuments),
    events: many(machineMaintenanceOrderEvents),
  }),
);

export const machinePmPostponementsRelations = relations(
  machinePmPostponements,
  ({ one }) => ({
    plan: one(machineMaintenancePlans, {
      fields: [machinePmPostponements.planId],
      references: [machineMaintenancePlans.id],
    }),
    maintenanceOrder: one(machineMaintenanceOrders, {
      fields: [machinePmPostponements.maintenanceOrderId],
      references: [machineMaintenanceOrders.id],
    }),
  }),
);

export const machineMaintenanceDocumentsRelations = relations(
  machineMaintenanceDocuments,
  ({ one }) => ({
    maintenanceOrder: one(machineMaintenanceOrders, {
      fields: [machineMaintenanceDocuments.maintenanceOrderId],
      references: [machineMaintenanceOrders.id],
    }),
    document: one(documents, {
      fields: [machineMaintenanceDocuments.documentId],
      references: [documents.id],
    }),
  }),
);

export const machineMaintenanceOrderEventsRelations = relations(
  machineMaintenanceOrderEvents,
  ({ one }) => ({
    maintenanceOrder: one(machineMaintenanceOrders, {
      fields: [machineMaintenanceOrderEvents.maintenanceOrderId],
      references: [machineMaintenanceOrders.id],
    }),
  }),
);

export const shiftDefinitionsRelations = relations(
  shiftDefinitions,
  ({ one, many }) => ({
    currentRevision: one(shiftDefinitionRevisions, {
      fields: [shiftDefinitions.currentRevisionId],
      references: [shiftDefinitionRevisions.id],
      relationName: "shiftDefinitionCurrentRevision",
    }),
    revisions: many(shiftDefinitionRevisions, {
      relationName: "shiftDefinitionRevisions",
    }),
    createdByUser: one(users, {
      fields: [shiftDefinitions.createdBy],
      references: [users.id],
      relationName: "shiftDefinitionCreatedBy",
    }),
    updatedByUser: one(users, {
      fields: [shiftDefinitions.updatedBy],
      references: [users.id],
      relationName: "shiftDefinitionUpdatedBy",
    }),
    deactivatedByUser: one(users, {
      fields: [shiftDefinitions.deactivatedBy],
      references: [users.id],
      relationName: "shiftDefinitionDeactivatedBy",
    }),
  }),
);

export const shiftDefinitionRevisionsRelations = relations(
  shiftDefinitionRevisions,
  ({ one, many }) => ({
    shiftDefinition: one(shiftDefinitions, {
      fields: [shiftDefinitionRevisions.shiftDefinitionId],
      references: [shiftDefinitions.id],
      relationName: "shiftDefinitionRevisions",
    }),
    breaks: many(shiftBreakIntervals),
    createdByUser: one(users, {
      fields: [shiftDefinitionRevisions.createdBy],
      references: [users.id],
      relationName: "shiftRevisionCreatedBy",
    }),
    supersededByUser: one(users, {
      fields: [shiftDefinitionRevisions.supersededBy],
      references: [users.id],
      relationName: "shiftRevisionSupersededBy",
    }),
  }),
);

export const shiftBreakIntervalsRelations = relations(
  shiftBreakIntervals,
  ({ one }) => ({
    revision: one(shiftDefinitionRevisions, {
      fields: [shiftBreakIntervals.shiftRevisionId],
      references: [shiftDefinitionRevisions.id],
    }),
  }),
);

export const shiftCalendarsRelations = relations(shiftCalendars, ({ many }) => ({
  weeklyOffRules: many(shiftCalendarWeeklyOffRules),
  shiftSchedules: many(shiftCalendarShiftSchedules),
  holidays: many(shiftCalendarHolidays),
  exceptions: many(shiftCalendarExceptions),
}));

export const shiftCalendarWeeklyOffRulesRelations = relations(
  shiftCalendarWeeklyOffRules,
  ({ one }) => ({
    calendar: one(shiftCalendars, {
      fields: [shiftCalendarWeeklyOffRules.calendarId],
      references: [shiftCalendars.id],
    }),
    shiftDefinition: one(shiftDefinitions, {
      fields: [shiftCalendarWeeklyOffRules.shiftDefinitionId],
      references: [shiftDefinitions.id],
    }),
  }),
);

export const shiftCalendarShiftSchedulesRelations = relations(
  shiftCalendarShiftSchedules,
  ({ one }) => ({
    calendar: one(shiftCalendars, {
      fields: [shiftCalendarShiftSchedules.calendarId],
      references: [shiftCalendars.id],
    }),
    shiftDefinition: one(shiftDefinitions, {
      fields: [shiftCalendarShiftSchedules.shiftDefinitionId],
      references: [shiftDefinitions.id],
    }),
  }),
);

export const shiftCalendarHolidaysRelations = relations(
  shiftCalendarHolidays,
  ({ one }) => ({
    calendar: one(shiftCalendars, {
      fields: [shiftCalendarHolidays.calendarId],
      references: [shiftCalendars.id],
    }),
    shiftDefinition: one(shiftDefinitions, {
      fields: [shiftCalendarHolidays.shiftDefinitionId],
      references: [shiftDefinitions.id],
    }),
  }),
);

export const shiftCalendarExceptionsRelations = relations(
  shiftCalendarExceptions,
  ({ one }) => ({
    calendar: one(shiftCalendars, {
      fields: [shiftCalendarExceptions.calendarId],
      references: [shiftCalendars.id],
    }),
    targetShiftDefinition: one(shiftDefinitions, {
      fields: [shiftCalendarExceptions.targetShiftDefinitionId],
      references: [shiftDefinitions.id],
      relationName: "shiftCalExceptionTarget",
    }),
    substituteShiftDefinition: one(shiftDefinitions, {
      fields: [shiftCalendarExceptions.substituteShiftDefinitionId],
      references: [shiftDefinitions.id],
      relationName: "shiftCalExceptionSubstitute",
    }),
  }),
);

export const employeeShiftAssignmentsRelations = relations(
  employeeShiftAssignments,
  ({ one }) => ({
    employee: one(employeeProfiles, {
      fields: [employeeShiftAssignments.employeeId],
      references: [employeeProfiles.id],
    }),
    shiftDefinition: one(shiftDefinitions, {
      fields: [employeeShiftAssignments.shiftDefinitionId],
      references: [shiftDefinitions.id],
    }),
    calendar: one(shiftCalendars, {
      fields: [employeeShiftAssignments.calendarId],
      references: [shiftCalendars.id],
    }),
    supersededByAssignment: one(employeeShiftAssignments, {
      fields: [employeeShiftAssignments.supersededByAssignmentId],
      references: [employeeShiftAssignments.id],
      relationName: "shiftAssignmentSupersession",
    }),
  }),
);

export const skillCategoriesRelations = relations(skillCategories, ({ many }) => ({
  skills: many(skillDefinitions),
}));

export const skillProficiencyScalesRelations = relations(
  skillProficiencyScales,
  ({ many }) => ({
    levels: many(skillProficiencyLevels),
    skills: many(skillDefinitions),
  }),
);

export const skillProficiencyLevelsRelations = relations(
  skillProficiencyLevels,
  ({ one }) => ({
    scale: one(skillProficiencyScales, {
      fields: [skillProficiencyLevels.scaleId],
      references: [skillProficiencyScales.id],
    }),
  }),
);

export const skillDefinitionsRelations = relations(
  skillDefinitions,
  ({ one, many }) => ({
    category: one(skillCategories, {
      fields: [skillDefinitions.categoryId],
      references: [skillCategories.id],
    }),
    proficiencyScale: one(skillProficiencyScales, {
      fields: [skillDefinitions.proficiencyScaleId],
      references: [skillProficiencyScales.id],
    }),
    employeeSkills: many(employeeSkills),
  }),
);

export const employeeSkillsRelations = relations(
  employeeSkills,
  ({ one, many }) => ({
    employee: one(employeeProfiles, {
      fields: [employeeSkills.employeeId],
      references: [employeeProfiles.id],
    }),
    skill: one(skillDefinitions, {
      fields: [employeeSkills.skillId],
      references: [skillDefinitions.id],
    }),
    proficiencyLevel: one(skillProficiencyLevels, {
      fields: [employeeSkills.proficiencyLevelId],
      references: [skillProficiencyLevels.id],
    }),
    supersedesRecord: one(employeeSkills, {
      fields: [employeeSkills.supersedesRecordId],
      references: [employeeSkills.id],
      relationName: "employeeSkillSupersession",
    }),
    documents: many(employeeSkillDocuments),
  }),
);

export const employeeSkillDocumentsRelations = relations(
  employeeSkillDocuments,
  ({ one }) => ({
    employeeSkill: one(employeeSkills, {
      fields: [employeeSkillDocuments.employeeSkillId],
      references: [employeeSkills.id],
    }),
    document: one(documents, {
      fields: [employeeSkillDocuments.documentId],
      references: [documents.id],
    }),
  }),
);
