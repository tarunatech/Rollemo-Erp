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
import { machineDowntimeLogs } from "./machineOutcomes.schema.js";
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
import {
  qcFinishedGoodsEligibility,
  qcProductionPhases,
  qcProductionWorkOrders,
  qualityInspections,
  qualityRejections,
} from "./quality.schema.js";
import {
  inventoryAdjustments,
  inventoryIssueAllocations,
  inventoryIssueReversalAllocations,
  inventoryIssueReversals,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLotQcApplications,
  inventoryLots,
  inventoryReceiptLines,
  inventoryReceiptReversalLines,
  inventoryReceiptReversals,
  inventoryReceipts,
  inventoryReservationAllocations,
  inventoryReservations,
  inventoryReturnAllocations,
  inventoryReturnReversalAllocations,
  inventoryReturnReversals,
  inventoryReturns,
  inventoryStockLedger,
  inventorySupplierReturnLines,
  inventorySupplierReturns,
  inventoryUomConversions,
} from "./inventory.schema.js";
import {
  routingHeaders,
  routingOperations,
  routingProductionSnapshots,
  routingRevisions,
} from "./routing.schema.js";
import {
  productionWorkOrders,
  workOrderDocuments,
  workOrderOperations,
  workOrderProductionEntries,
  workOrderStatusHistory,
} from "./production.schema.js";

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
    downtimeLogs: many(machineDowntimeLogs),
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

export const productionWorkOrdersRelations = relations(
  productionWorkOrders,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [productionWorkOrders.organizationId],
      references: [organizations.id],
    }),
    salesOrder: one(salesOrderHeaders, {
      fields: [productionWorkOrders.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    salesOrderItem: one(salesOrderItems, {
      fields: [productionWorkOrders.salesOrderItemId],
      references: [salesOrderItems.id],
    }),
    part: one(parts, {
      fields: [productionWorkOrders.partId],
      references: [parts.id],
    }),
    routing: one(routingHeaders, {
      fields: [productionWorkOrders.routingId],
      references: [routingHeaders.id],
    }),
    routingRevision: one(routingRevisions, {
      fields: [productionWorkOrders.routingRevisionId],
      references: [routingRevisions.id],
    }),
    qcWorkOrder: one(qcProductionWorkOrders, {
      fields: [productionWorkOrders.qcWorkOrderId],
      references: [qcProductionWorkOrders.id],
    }),
    routingSnapshot: one(routingProductionSnapshots, {
      fields: [productionWorkOrders.routingSnapshotId],
      references: [routingProductionSnapshots.id],
    }),
    operations: many(workOrderOperations),
    entries: many(workOrderProductionEntries),
    statusHistory: many(workOrderStatusHistory),
    documents: many(workOrderDocuments),
  }),
);

export const workOrderOperationsRelations = relations(
  workOrderOperations,
  ({ one, many }) => ({
    workOrder: one(productionWorkOrders, {
      fields: [workOrderOperations.workOrderId],
      references: [productionWorkOrders.id],
    }),
    routingOperation: one(routingOperations, {
      fields: [workOrderOperations.routingOperationId],
      references: [routingOperations.id],
    }),
    qcPhase: one(qcProductionPhases, {
      fields: [workOrderOperations.qcPhaseId],
      references: [qcProductionPhases.id],
    }),
    machineCategory: one(machineCategories, {
      fields: [workOrderOperations.machineCategoryId],
      references: [machineCategories.id],
    }),
    assignedMachine: one(machines, {
      fields: [workOrderOperations.assignedMachineId],
      references: [machines.id],
    }),
    assignedEmployee: one(employeeProfiles, {
      fields: [workOrderOperations.assignedEmployeeId],
      references: [employeeProfiles.id],
    }),
    entries: many(workOrderProductionEntries),
    documents: many(workOrderDocuments),
  }),
);

export const workOrderProductionEntriesRelations = relations(
  workOrderProductionEntries,
  ({ one }) => ({
    workOrder: one(productionWorkOrders, {
      fields: [workOrderProductionEntries.workOrderId],
      references: [productionWorkOrders.id],
    }),
    operation: one(workOrderOperations, {
      fields: [workOrderProductionEntries.operationId],
      references: [workOrderOperations.id],
    }),
    machine: one(machines, {
      fields: [workOrderProductionEntries.machineId],
      references: [machines.id],
    }),
    employee: one(employeeProfiles, {
      fields: [workOrderProductionEntries.employeeId],
      references: [employeeProfiles.id],
    }),
    shift: one(shiftDefinitions, {
      fields: [workOrderProductionEntries.shiftId],
      references: [shiftDefinitions.id],
    }),
  }),
);

export const workOrderStatusHistoryRelations = relations(
  workOrderStatusHistory,
  ({ one }) => ({
    workOrder: one(productionWorkOrders, {
      fields: [workOrderStatusHistory.workOrderId],
      references: [productionWorkOrders.id],
    }),
    operation: one(workOrderOperations, {
      fields: [workOrderStatusHistory.operationId],
      references: [workOrderOperations.id],
    }),
  }),
);

export const workOrderDocumentsRelations = relations(
  workOrderDocuments,
  ({ one }) => ({
    workOrder: one(productionWorkOrders, {
      fields: [workOrderDocuments.workOrderId],
      references: [productionWorkOrders.id],
    }),
    operation: one(workOrderOperations, {
      fields: [workOrderDocuments.operationId],
      references: [workOrderOperations.id],
    }),
    document: one(documents, {
      fields: [workOrderDocuments.documentId],
      references: [documents.id],
    }),
  }),
);

export const machineDowntimeLogsRelations = relations(
  machineDowntimeLogs,
  ({ one }) => ({
    machine: one(machines, {
      fields: [machineDowntimeLogs.machineId],
      references: [machines.id],
    }),
    workOrder: one(productionWorkOrders, {
      fields: [machineDowntimeLogs.workOrderId],
      references: [productionWorkOrders.id],
    }),
    operation: one(workOrderOperations, {
      fields: [machineDowntimeLogs.operationId],
      references: [workOrderOperations.id],
    }),
    maintenanceOrder: one(machineMaintenanceOrders, {
      fields: [machineDowntimeLogs.maintenanceOrderId],
      references: [machineMaintenanceOrders.id],
    }),
    shift: one(shiftDefinitions, {
      fields: [machineDowntimeLogs.shiftId],
      references: [shiftDefinitions.id],
    }),
  }),
);

// Module 13 — Inventory & FIFO Relations
export const inventoryItemConfigsRelations = relations(
  inventoryItemConfigs,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryItemConfigs.organizationId],
      references: [organizations.id],
    }),
    part: one(parts, {
      fields: [inventoryItemConfigs.partId],
      references: [parts.id],
    }),
    rawMaterial: one(rawMaterials, {
      fields: [inventoryItemConfigs.rawMaterialId],
      references: [rawMaterials.id],
    }),
    rawMaterialSize: one(rawMaterialSizes, {
      fields: [inventoryItemConfigs.rawMaterialSizeId],
      references: [rawMaterialSizes.id],
    }),
    uomConversions: many(inventoryUomConversions),
    lots: many(inventoryLots),
    receiptLines: many(inventoryReceiptLines),
    reservations: many(inventoryReservations),
    issues: many(inventoryIssues),
    returns: many(inventoryReturns),
    adjustments: many(inventoryAdjustments),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryUomConversionsRelations = relations(
  inventoryUomConversions,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [inventoryUomConversions.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryUomConversions.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
  }),
);

export const inventoryReceiptsRelations = relations(
  inventoryReceipts,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReceipts.organizationId],
      references: [organizations.id],
    }),
    vendor: one(vendors, {
      fields: [inventoryReceipts.vendorId],
      references: [vendors.id],
    }),
    workOrder: one(productionWorkOrders, {
      fields: [inventoryReceipts.workOrderId],
      references: [productionWorkOrders.id],
    }),
    receivedBy: one(users, {
      fields: [inventoryReceipts.receivedByUserId],
      references: [users.id],
    }),
    lines: many(inventoryReceiptLines),
    lots: many(inventoryLots),
    reversals: many(inventoryReceiptReversals),
    supplierReturns: many(inventorySupplierReturns),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryLotsRelations = relations(
  inventoryLots,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryLots.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryLots.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    receipt: one(inventoryReceipts, {
      fields: [inventoryLots.receiptId],
      references: [inventoryReceipts.id],
    }),
    vendor: one(vendors, {
      fields: [inventoryLots.vendorId],
      references: [vendors.id],
    }),
    millCertificateDocument: one(documents, {
      fields: [inventoryLots.millCertificateDocId],
      references: [documents.id],
    }),
    latestInspection: one(qualityInspections, {
      fields: [inventoryLots.latestInspectionId],
      references: [qualityInspections.id],
    }),
    receiptLine: one(inventoryReceiptLines, {
      fields: [inventoryLots.id],
      references: [inventoryReceiptLines.lotId],
    }),
    qcApplications: many(inventoryLotQcApplications),
    reservationAllocations: many(inventoryReservationAllocations),
    issueAllocations: many(inventoryIssueAllocations),
    issueReversalAllocations: many(inventoryIssueReversalAllocations),
    returnAllocations: many(inventoryReturnAllocations),
    returnReversalAllocations: many(inventoryReturnReversalAllocations),
    supplierReturnLines: many(inventorySupplierReturnLines),
    receiptReversalLines: many(inventoryReceiptReversalLines),
    adjustments: many(inventoryAdjustments),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReceiptLinesRelations = relations(
  inventoryReceiptLines,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReceiptLines.organizationId],
      references: [organizations.id],
    }),
    receipt: one(inventoryReceipts, {
      fields: [inventoryReceiptLines.receiptId],
      references: [inventoryReceipts.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryReceiptLines.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryReceiptLines.lotId],
      references: [inventoryLots.id],
    }),
    millCertificateDocument: one(documents, {
      fields: [inventoryReceiptLines.millCertificateDocId],
      references: [documents.id],
    }),
    qcEligibility: one(qcFinishedGoodsEligibility, {
      fields: [inventoryReceiptLines.qcEligibilityId],
      references: [qcFinishedGoodsEligibility.id],
    }),
    reversalLines: many(inventoryReceiptReversalLines),
  }),
);

export const inventoryReceiptReversalsRelations = relations(
  inventoryReceiptReversals,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReceiptReversals.organizationId],
      references: [organizations.id],
    }),
    receipt: one(inventoryReceipts, {
      fields: [inventoryReceiptReversals.receiptId],
      references: [inventoryReceipts.id],
    }),
    reversedBy: one(users, {
      fields: [inventoryReceiptReversals.reversedByUserId],
      references: [users.id],
    }),
    lines: many(inventoryReceiptReversalLines),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReceiptReversalLinesRelations = relations(
  inventoryReceiptReversalLines,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [inventoryReceiptReversalLines.organizationId],
      references: [organizations.id],
    }),
    receiptReversal: one(inventoryReceiptReversals, {
      fields: [inventoryReceiptReversalLines.receiptReversalId],
      references: [inventoryReceiptReversals.id],
    }),
    receiptLine: one(inventoryReceiptLines, {
      fields: [inventoryReceiptReversalLines.receiptLineId],
      references: [inventoryReceiptLines.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryReceiptReversalLines.lotId],
      references: [inventoryLots.id],
    }),
  }),
);

export const inventoryLotQcApplicationsRelations = relations(
  inventoryLotQcApplications,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryLotQcApplications.organizationId],
      references: [organizations.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryLotQcApplications.lotId],
      references: [inventoryLots.id],
    }),
    qualityInspection: one(qualityInspections, {
      fields: [inventoryLotQcApplications.qualityInspectionId],
      references: [qualityInspections.id],
    }),
    qcEligibility: one(qcFinishedGoodsEligibility, {
      fields: [inventoryLotQcApplications.qcEligibilityId],
      references: [qcFinishedGoodsEligibility.id],
    }),
    appliedBy: one(users, {
      fields: [inventoryLotQcApplications.appliedByUserId],
      references: [users.id],
    }),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReservationsRelations = relations(
  inventoryReservations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReservations.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryReservations.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    workOrder: one(productionWorkOrders, {
      fields: [inventoryReservations.workOrderId],
      references: [productionWorkOrders.id],
    }),
    salesOrder: one(salesOrderHeaders, {
      fields: [inventoryReservations.salesOrderId],
      references: [salesOrderHeaders.id],
    }),
    allocations: many(inventoryReservationAllocations),
    issues: many(inventoryIssues),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReservationAllocationsRelations = relations(
  inventoryReservationAllocations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReservationAllocations.organizationId],
      references: [organizations.id],
    }),
    reservation: one(inventoryReservations, {
      fields: [inventoryReservationAllocations.reservationId],
      references: [inventoryReservations.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryReservationAllocations.lotId],
      references: [inventoryLots.id],
    }),
    issueAllocations: many(inventoryIssueAllocations),
  }),
);

export const inventoryIssuesRelations = relations(
  inventoryIssues,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryIssues.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryIssues.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    reservation: one(inventoryReservations, {
      fields: [inventoryIssues.reservationId],
      references: [inventoryReservations.id],
    }),
    workOrder: one(productionWorkOrders, {
      fields: [inventoryIssues.workOrderId],
      references: [productionWorkOrders.id],
    }),
    issuedBy: one(users, {
      fields: [inventoryIssues.issuedByUserId],
      references: [users.id],
    }),
    allocations: many(inventoryIssueAllocations),
    reversals: many(inventoryIssueReversals),
    returns: many(inventoryReturns),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryIssueAllocationsRelations = relations(
  inventoryIssueAllocations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryIssueAllocations.organizationId],
      references: [organizations.id],
    }),
    issue: one(inventoryIssues, {
      fields: [inventoryIssueAllocations.issueId],
      references: [inventoryIssues.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryIssueAllocations.lotId],
      references: [inventoryLots.id],
    }),
    reservationAllocation: one(inventoryReservationAllocations, {
      fields: [inventoryIssueAllocations.reservationAllocationId],
      references: [inventoryReservationAllocations.id],
    }),
    reversalAllocations: many(inventoryIssueReversalAllocations),
    returnAllocations: many(inventoryReturnAllocations),
  }),
);

export const inventoryIssueReversalsRelations = relations(
  inventoryIssueReversals,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryIssueReversals.organizationId],
      references: [organizations.id],
    }),
    issue: one(inventoryIssues, {
      fields: [inventoryIssueReversals.issueId],
      references: [inventoryIssues.id],
    }),
    reversedBy: one(users, {
      fields: [inventoryIssueReversals.reversedByUserId],
      references: [users.id],
    }),
    allocations: many(inventoryIssueReversalAllocations),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryIssueReversalAllocationsRelations = relations(
  inventoryIssueReversalAllocations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [inventoryIssueReversalAllocations.organizationId],
      references: [organizations.id],
    }),
    issueReversal: one(inventoryIssueReversals, {
      fields: [inventoryIssueReversalAllocations.issueReversalId],
      references: [inventoryIssueReversals.id],
    }),
    issueAllocation: one(inventoryIssueAllocations, {
      fields: [inventoryIssueReversalAllocations.issueAllocationId],
      references: [inventoryIssueAllocations.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryIssueReversalAllocations.lotId],
      references: [inventoryLots.id],
    }),
  }),
);

export const inventoryReturnsRelations = relations(
  inventoryReturns,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReturns.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryReturns.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    issue: one(inventoryIssues, {
      fields: [inventoryReturns.issueId],
      references: [inventoryIssues.id],
    }),
    workOrder: one(productionWorkOrders, {
      fields: [inventoryReturns.workOrderId],
      references: [productionWorkOrders.id],
    }),
    returnedBy: one(users, {
      fields: [inventoryReturns.returnedByUserId],
      references: [users.id],
    }),
    allocations: many(inventoryReturnAllocations),
    reversals: many(inventoryReturnReversals),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReturnAllocationsRelations = relations(
  inventoryReturnAllocations,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReturnAllocations.organizationId],
      references: [organizations.id],
    }),
    returnHeader: one(inventoryReturns, {
      fields: [inventoryReturnAllocations.returnId],
      references: [inventoryReturns.id],
    }),
    issueAllocation: one(inventoryIssueAllocations, {
      fields: [inventoryReturnAllocations.issueAllocationId],
      references: [inventoryIssueAllocations.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryReturnAllocations.lotId],
      references: [inventoryLots.id],
    }),
    reversalAllocations: many(inventoryReturnReversalAllocations),
  }),
);

export const inventoryReturnReversalsRelations = relations(
  inventoryReturnReversals,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryReturnReversals.organizationId],
      references: [organizations.id],
    }),
    returnHeader: one(inventoryReturns, {
      fields: [inventoryReturnReversals.returnId],
      references: [inventoryReturns.id],
    }),
    reversedBy: one(users, {
      fields: [inventoryReturnReversals.reversedByUserId],
      references: [users.id],
    }),
    allocations: many(inventoryReturnReversalAllocations),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryReturnReversalAllocationsRelations = relations(
  inventoryReturnReversalAllocations,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [inventoryReturnReversalAllocations.organizationId],
      references: [organizations.id],
    }),
    returnReversal: one(inventoryReturnReversals, {
      fields: [inventoryReturnReversalAllocations.returnReversalId],
      references: [inventoryReturnReversals.id],
    }),
    returnAllocation: one(inventoryReturnAllocations, {
      fields: [inventoryReturnReversalAllocations.returnAllocationId],
      references: [inventoryReturnAllocations.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryReturnReversalAllocations.lotId],
      references: [inventoryLots.id],
    }),
  }),
);

export const inventorySupplierReturnsRelations = relations(
  inventorySupplierReturns,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventorySupplierReturns.organizationId],
      references: [organizations.id],
    }),
    vendor: one(vendors, {
      fields: [inventorySupplierReturns.vendorId],
      references: [vendors.id],
    }),
    receipt: one(inventoryReceipts, {
      fields: [inventorySupplierReturns.receiptId],
      references: [inventoryReceipts.id],
    }),
    qualityRejection: one(qualityRejections, {
      fields: [inventorySupplierReturns.qualityRejectionId],
      references: [qualityRejections.id],
    }),
    returnedBy: one(users, {
      fields: [inventorySupplierReturns.returnedByUserId],
      references: [users.id],
    }),
    lines: many(inventorySupplierReturnLines),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventorySupplierReturnLinesRelations = relations(
  inventorySupplierReturnLines,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [inventorySupplierReturnLines.organizationId],
      references: [organizations.id],
    }),
    supplierReturn: one(inventorySupplierReturns, {
      fields: [inventorySupplierReturnLines.supplierReturnId],
      references: [inventorySupplierReturns.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventorySupplierReturnLines.lotId],
      references: [inventoryLots.id],
    }),
  }),
);

export const inventoryAdjustmentsRelations = relations(
  inventoryAdjustments,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryAdjustments.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryAdjustments.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryAdjustments.lotId],
      references: [inventoryLots.id],
    }),
    adjustedBy: one(users, {
      fields: [inventoryAdjustments.adjustedByUserId],
      references: [users.id],
    }),
    ledgerEntries: many(inventoryStockLedger),
  }),
);

export const inventoryStockLedgerRelations = relations(
  inventoryStockLedger,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [inventoryStockLedger.organizationId],
      references: [organizations.id],
    }),
    itemConfig: one(inventoryItemConfigs, {
      fields: [inventoryStockLedger.itemConfigId],
      references: [inventoryItemConfigs.id],
    }),
    lot: one(inventoryLots, {
      fields: [inventoryStockLedger.lotId],
      references: [inventoryLots.id],
    }),
    receipt: one(inventoryReceipts, {
      fields: [inventoryStockLedger.receiptId],
      references: [inventoryReceipts.id],
    }),
    receiptReversal: one(inventoryReceiptReversals, {
      fields: [inventoryStockLedger.receiptReversalId],
      references: [inventoryReceiptReversals.id],
    }),
    reservation: one(inventoryReservations, {
      fields: [inventoryStockLedger.reservationId],
      references: [inventoryReservations.id],
    }),
    issue: one(inventoryIssues, {
      fields: [inventoryStockLedger.issueId],
      references: [inventoryIssues.id],
    }),
    issueReversal: one(inventoryIssueReversals, {
      fields: [inventoryStockLedger.issueReversalId],
      references: [inventoryIssueReversals.id],
    }),
    returnHeader: one(inventoryReturns, {
      fields: [inventoryStockLedger.returnId],
      references: [inventoryReturns.id],
    }),
    returnReversal: one(inventoryReturnReversals, {
      fields: [inventoryStockLedger.returnReversalId],
      references: [inventoryReturnReversals.id],
    }),
    supplierReturn: one(inventorySupplierReturns, {
      fields: [inventoryStockLedger.supplierReturnId],
      references: [inventorySupplierReturns.id],
    }),
    adjustment: one(inventoryAdjustments, {
      fields: [inventoryStockLedger.adjustmentId],
      references: [inventoryAdjustments.id],
    }),
    qcApplication: one(inventoryLotQcApplications, {
      fields: [inventoryStockLedger.qcApplicationId],
      references: [inventoryLotQcApplications.id],
    }),
    reversesLedger: one(inventoryStockLedger, {
      fields: [inventoryStockLedger.reversesLedgerId],
      references: [inventoryStockLedger.id],
      relationName: 'inventoryLedgerReversal',
    }),
    reversedByLedgers: many(inventoryStockLedger, {
      relationName: 'inventoryLedgerReversal',
    }),
    actor: one(users, {
      fields: [inventoryStockLedger.actorUserId],
      references: [users.id],
    }),
  }),
);
