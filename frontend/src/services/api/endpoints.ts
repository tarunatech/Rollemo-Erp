export const API_ENDPOINTS = {
  HEALTH: '/health',
  HEALTH_LIVE: '/health/live',
  DASHBOARD: {
    COCKPIT: '/dashboard/cockpit',
  },
  AUTH: {
    LOGIN: '/auth/login',
    REFRESH: '/auth/refresh',
    LOGOUT: '/auth/logout',
    LOGOUT_ALL: '/auth/logout-all',
    ME: '/auth/me',
    SESSIONS: '/auth/sessions',
    revokeSession: (sessionId: string) => `/auth/sessions/${encodeURIComponent(sessionId)}`,
  },
  NOTIFICATIONS: {
    LIST: '/notifications',
    UNREAD_COUNT: '/notifications/unread-count',
    markRead: (id: string) => `/notifications/${encodeURIComponent(id)}/read`,
    READ_ALL: '/notifications/read-all',
  },
  ADMIN: {
    ORGANIZATION: '/admin/organization',
    SETTINGS: '/admin/settings',
    USERS: '/admin/users',
    userDetail: (id: string) => `/admin/users/${encodeURIComponent(id)}`,
    userRoles: (id: string) => `/admin/users/${encodeURIComponent(id)}/roles`,
    userSessions: (id: string) => `/admin/users/${encodeURIComponent(id)}/sessions`,
    revokeUserSession: (userId: string, sessionId: string) =>
      `/admin/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`,
    resetUserPassword: (id: string) => `/admin/users/${encodeURIComponent(id)}/reset-password`,
    EMPLOYEES: '/admin/employees',
    employeeDetail: (id: string) => `/admin/employees/${encodeURIComponent(id)}`,
    ROLES: '/admin/roles',
    roleDetail: (id: string) => `/admin/roles/${encodeURIComponent(id)}`,
    rolePermissions: (id: string) => `/admin/roles/${encodeURIComponent(id)}/permissions`,
    PERMISSIONS: '/admin/permissions',
    DOCUMENT_SEQUENCES: '/admin/document-sequences',
    AUDIT_LOGS: '/admin/audit-logs',
  },
  SETTINGS: {
    OVERVIEW: '/settings/overview',
    CONFIG: '/settings/config',
    CONFIG_HISTORY: '/settings/config/history',
    SYSTEM_INFO: '/settings/config/system-info',
    ORGANIZATION: '/settings/organization',
    DOCUMENT_SEQUENCES: '/settings/document-sequences',
    USERS: '/settings/users',
    ROLES: '/settings/roles',
    PERMISSIONS: '/settings/permissions',
    RBAC_SYNC_PREVIEW: '/settings/permissions/sync/preview',
    RBAC_SYNC_EXECUTE: '/settings/permissions/sync',
    AUDIT_LEDGER: '/settings/audit-ledger',
  },
  DOCUMENTS: {
    download: (documentId: string) => `/documents/${encodeURIComponent(documentId)}/download`,
    enquiries: (enquiryId: string) => `/documents/enquiries/${encodeURIComponent(enquiryId)}`,
    enquiryDetail: (enquiryId: string, documentId: string) =>
      `/documents/enquiries/${encodeURIComponent(enquiryId)}/${encodeURIComponent(documentId)}`,
    enquiryDownload: (enquiryId: string, documentId: string) =>
      `/documents/enquiries/${encodeURIComponent(enquiryId)}/${encodeURIComponent(documentId)}/download`,
    rfqs: (rfqId: string) => `/documents/rfqs/${encodeURIComponent(rfqId)}`,
    rfqDetail: (rfqId: string, documentId: string) =>
      `/documents/rfqs/${encodeURIComponent(rfqId)}/${encodeURIComponent(documentId)}`,
    rfqDownload: (rfqId: string, documentId: string) =>
      `/documents/rfqs/${encodeURIComponent(rfqId)}/${encodeURIComponent(documentId)}/download`,
    rfqItems: (rfqItemId: string) => `/documents/rfq-items/${encodeURIComponent(rfqItemId)}`,
  },
  CUSTOMERS: {
    LIST: '/customers',
    detail: (customerId: string) => `/customers/${encodeURIComponent(customerId)}`,
    contacts: (customerId: string) => `/customers/${encodeURIComponent(customerId)}/contacts`,
    contactDetail: (customerId: string, contactId: string) =>
      `/customers/${encodeURIComponent(customerId)}/contacts/${encodeURIComponent(contactId)}`,
    setPrimaryContact: (customerId: string, contactId: string) =>
      `/customers/${encodeURIComponent(customerId)}/contacts/${encodeURIComponent(contactId)}/primary`,
    deactivateContact: (customerId: string, contactId: string) =>
      `/customers/${encodeURIComponent(customerId)}/contacts/${encodeURIComponent(contactId)}/deactivate`,
    documents: (customerId: string) => `/customers/${encodeURIComponent(customerId)}/documents`,
    documentDetail: (customerId: string, documentId: string) =>
      `/customers/${encodeURIComponent(customerId)}/documents/${encodeURIComponent(documentId)}`,
    documentDownload: (customerId: string, documentId: string) =>
      `/customers/${encodeURIComponent(customerId)}/documents/${encodeURIComponent(documentId)}/download`,
  },
  ENQUIRIES: {
    LIST: '/enquiries',
    detail: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}`,
    assign: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/assignee`,
    status: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/status`,
    close: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/close`,
    convertToRfq: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/convert-to-rfq`,
    activities: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/activities`,
  },
  RFQS: {
    LIST: '/rfqs',
    detail: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}`,
    assign: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}/assignee`,
    status: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}/status`,
    items: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}/items`,
    itemDetail: (rfqId: string, itemId: string) =>
      `/rfqs/${encodeURIComponent(rfqId)}/items/${encodeURIComponent(itemId)}`,
    cancelItem: (rfqId: string, itemId: string) =>
      `/rfqs/${encodeURIComponent(rfqId)}/items/${encodeURIComponent(itemId)}/cancel`,
    activities: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}/activities`,
  },
  ENGINEERING: {
    DFM_QUEUE: '/engineering/dfm/queue',
    itemContext: (rfqItemId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/dfm-context`,
    itemReviews: (rfqItemId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/dfm-reviews`,
    itemDrawingRevisions: (rfqItemId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/drawing-revisions`,
    itemDrawingRevisionsUpload: (rfqItemId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/drawing-revisions/upload`,
    drawingRevisionDownload: (rfqItemId: string, revisionId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/drawing-revisions/${encodeURIComponent(revisionId)}/download`,
    voidDrawingRevision: (rfqItemId: string, revisionId: string) =>
      `/engineering/items/${encodeURIComponent(rfqItemId)}/drawing-revisions/${encodeURIComponent(revisionId)}/void`,
    reviewDetail: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}`,
    reviewAssignee: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/assignee`,
    reviewAssessment: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/assessment`,
    startReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/start-review`,
    requestClarification: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/request-clarification`,
    resumeReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/resume-review`,
    submitReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/submit`,
    approveReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/approve`,
    rejectReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/reject`,
    cancelReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/cancel`,
    reopenReview: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/reopen`,
    observations: (reviewId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/observations`,
    observationDetail: (reviewId: string, observationId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/observations/${encodeURIComponent(observationId)}`,
    resolveObservation: (reviewId: string, observationId: string) =>
      `/engineering/dfm-reviews/${encodeURIComponent(reviewId)}/observations/${encodeURIComponent(observationId)}/resolve`,
  },
  COSTING: {
    SHEETS: '/costing/sheets',
    sheetDetail: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}`,
    reviseSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/revise`,
    assignSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/assign`,
    calculateSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/calculate`,
    submitSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/submit`,
    approveSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/approve`,
    rejectSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/reject`,
    cancelSheet: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/cancel`,
    acknowledgeInvalidation: (costingSheetId: string, invalidationId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/invalidations/${encodeURIComponent(invalidationId)}/acknowledge`,
    materials: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/materials`,
    materialDetail: (costingSheetId: string, materialItemId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/materials/${encodeURIComponent(materialItemId)}`,
    operations: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/operations`,
    operationDetail: (costingSheetId: string, operationId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/operations/${encodeURIComponent(operationId)}`,
    charges: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/charges`,
    chargeDetail: (costingSheetId: string, chargeId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/charges/${encodeURIComponent(chargeId)}`,
    quantityBreaks: (costingSheetId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/quantity-breaks`,
    quantityBreakDetail: (costingSheetId: string, quantityBreakId: string) =>
      `/costing/sheets/${encodeURIComponent(costingSheetId)}/quantity-breaks/${encodeURIComponent(quantityBreakId)}`,
    rfqSummary: (rfqId: string) => `/costing/rfqs/${encodeURIComponent(rfqId)}/summary`,
    rfqItemSheets: (rfqItemId: string) =>
      `/costing/rfq-items/${encodeURIComponent(rfqItemId)}/sheets`,
  },
  QUOTATIONS: {
    LIST: '/quotations',
    detail: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}`,
    revisions: (quotationId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/revisions`,
    revise: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/revise`,
    history: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/history`,
    submit: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/submit`,
    approve: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/approve`,
    reject: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/reject`,
    returnToDraft: (quotationId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/return-to-draft`,
    issue: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/issue`,
    send: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/send`,
    accept: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/accept`,
    expire: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/expire`,
    cancel: (quotationId: string) => `/quotations/${encodeURIComponent(quotationId)}/cancel`,
    pdfPreview: (quotationId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/pdf/preview`,
    generateAnnexure: (quotationId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/documents/annexure`,
    documents: (quotationId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/documents`,
    documentDownload: (quotationId: string, documentId: string) =>
      `/quotations/${encodeURIComponent(quotationId)}/documents/${encodeURIComponent(documentId)}/download`,
  },
  SALES_ORDERS: {
    list: '/sales-orders',
    create: '/sales-orders',
    detail: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}`,
    updateDraft: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}`,
    items: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/items`,
    itemDeliverySchedules: (salesOrderId: string, salesOrderItemId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/items/${encodeURIComponent(salesOrderItemId)}/delivery-schedules`,
    submit: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/submit`,
    approve: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/approve`,
    reject: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/reject`,
    confirm: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/confirm`,
    hold: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/hold`,
    resume: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/resume`,
    cancel: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/cancel`,
    amendments: (salesOrderId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/amendments`,
    approveAmendment: (salesOrderId: string, amendmentId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/amendments/${encodeURIComponent(amendmentId)}/approve`,
    rejectAmendment: (salesOrderId: string, amendmentId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/amendments/${encodeURIComponent(amendmentId)}/reject`,
    revisions: (salesOrderId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/revisions`,
    history: (salesOrderId: string) => `/sales-orders/${encodeURIComponent(salesOrderId)}/history`,
    pdfPreview: (salesOrderId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/pdf/preview`,
    documents: (salesOrderId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/documents`,
    documentMetadata: (salesOrderId: string, documentId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/documents/${encodeURIComponent(documentId)}`,
    documentDownload: (salesOrderId: string, documentId: string) =>
      `/sales-orders/${encodeURIComponent(salesOrderId)}/documents/${encodeURIComponent(documentId)}/download`,
  },
  VENDORS: {
    LIST: '/vendors',
    CATEGORIES: '/vendors/categories',
    categoryDetail: (id: string) => `/vendors/categories/${encodeURIComponent(id)}`,
    detail: (id: string) => `/vendors/${encodeURIComponent(id)}`,
    status: (id: string) => `/vendors/${encodeURIComponent(id)}/status`,
    contacts: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}/contacts`,
    contactDetail: (vendorId: string, contactId: string) =>
      `/vendors/${encodeURIComponent(vendorId)}/contacts/${encodeURIComponent(contactId)}`,
    addresses: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}/addresses`,
    addressDetail: (vendorId: string, addressId: string) =>
      `/vendors/${encodeURIComponent(vendorId)}/addresses/${encodeURIComponent(addressId)}`,
    bankAccounts: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}/bank-accounts`,
    bankAccountDetail: (vendorId: string, bankAccountId: string) =>
      `/vendors/${encodeURIComponent(vendorId)}/bank-accounts/${encodeURIComponent(bankAccountId)}`,
    documents: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}/documents`,
    documentDetail: (vendorId: string, documentId: string) =>
      `/vendors/${encodeURIComponent(vendorId)}/documents/${encodeURIComponent(documentId)}`,
  },
  ITEM_MASTER: {
    RAW_MATERIALS: '/item-master/raw-materials',
    rawMaterialDetail: (id: string) => `/item-master/raw-materials/${encodeURIComponent(id)}`,
    rawMaterialSizes: (id: string) =>
      `/item-master/raw-materials/${encodeURIComponent(id)}/sizes`,
    rawMaterialSizeDetail: (id: string, sizeId: string) =>
      `/item-master/raw-materials/${encodeURIComponent(id)}/sizes/${encodeURIComponent(sizeId)}`,
    rawMaterialSuppliers: (id: string) =>
      `/item-master/raw-materials/${encodeURIComponent(id)}/suppliers`,
    rawMaterialSupplierDetail: (id: string, supplierId: string) =>
      `/item-master/raw-materials/${encodeURIComponent(id)}/suppliers/${encodeURIComponent(supplierId)}`,
    PARTS: '/item-master/parts',
    partDetail: (id: string) => `/item-master/parts/${encodeURIComponent(id)}`,
    IMPORT_PREVIEW: '/item-master/import/preview',
    importPreviewSlice: (token: string) =>
      `/item-master/import/preview/${encodeURIComponent(token)}`,
    importPreviewDecisions: (token: string) =>
      `/item-master/import/preview/${encodeURIComponent(token)}/decisions`,
    IMPORT_COMMIT: '/item-master/import/commit',
  },
  BOMS: {
    LIST: '/boms',
    detail: (bomId: string) => `/boms/${encodeURIComponent(bomId)}`,
    status: (bomId: string) => `/boms/${encodeURIComponent(bomId)}/status`,
    revisions: (bomId: string) => `/boms/${encodeURIComponent(bomId)}/revisions`,
    revisionDetail: (bomId: string, revisionId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}`,
    revisionActivate: (bomId: string, revisionId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}/activate`,
    lines: (bomId: string, revisionId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}/lines`,
    lineDetail: (bomId: string, revisionId: string, lineId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}/lines/${encodeURIComponent(lineId)}`,
    tree: (bomId: string, revisionId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}/tree`,
    explosion: (bomId: string, revisionId: string) =>
      `/boms/${encodeURIComponent(bomId)}/revisions/${encodeURIComponent(revisionId)}/explosion`,
    whereUsedPart: (partId: string) => `/boms/where-used/parts/${encodeURIComponent(partId)}`,
    whereUsedMaterialSize: (sizeId: string) =>
      `/boms/where-used/raw-material-sizes/${encodeURIComponent(sizeId)}`,
  },
  MACHINES: {
    CATEGORIES: '/machines/categories',
    LIST: '/machines',
    create: '/machines',
    detail: (machineId: string) => `/machines/${encodeURIComponent(machineId)}`,
    update: (machineId: string) => `/machines/${encodeURIComponent(machineId)}`,
    status: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/status`,
    deactivate: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/deactivate`,
    reactivate: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/reactivate`,
    retire: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/retire`,
    outcomes: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/outcomes`,
    downtime: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/downtime`,
    downtimeResolve: (machineId: string, downtimeId: string) =>
      `/machines/${encodeURIComponent(machineId)}/downtime/${encodeURIComponent(downtimeId)}/resolve`,
    MAINTENANCE_PLANS: '/machines/maintenance-plans',
    maintenancePlanDetail: (planId: string) =>
      `/machines/maintenance-plans/${encodeURIComponent(planId)}`,
    maintenancePlanDeactivate: (planId: string) =>
      `/machines/maintenance-plans/${encodeURIComponent(planId)}/deactivate`,
    maintenancePlanPostpone: (planId: string) =>
      `/machines/maintenance-plans/${encodeURIComponent(planId)}/postpone`,
    GENERATE_PM_SCHEDULES: '/machines/maintenance-plans/generate-schedules',
    MAINTENANCE_ORDERS: '/machines/maintenance-orders',
    maintenanceOrderDetail: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}`,
    maintenanceOrderAssign: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/assign`,
    maintenanceOrderStart: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/start`,
    maintenanceOrderComplete: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/complete`,
    maintenanceOrderVerify: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/verify`,
    maintenanceOrderRelease: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/release`,
    maintenanceOrderClose: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/close`,
    maintenanceOrderCancel: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/cancel`,
    maintenanceOrderDocuments: (orderId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/documents`,
    maintenanceOrderDocumentDownload: (orderId: string, documentId: string) =>
      `/machines/maintenance-orders/${encodeURIComponent(orderId)}/documents/${encodeURIComponent(documentId)}/download`,
  },
  PEOPLE: {
    EMPLOYEES: '/people/employees',
    employeeDetail: (employeeId: string) => `/people/employees/${encodeURIComponent(employeeId)}`,
    OPERATIONAL_EMPLOYEES: '/people/operational-employees',
    SHIFTS: '/people/shifts',
    shiftDetail: (shiftId: string) => `/people/shifts/${encodeURIComponent(shiftId)}`,
    shiftRevisions: (shiftId: string) => `/people/shifts/${encodeURIComponent(shiftId)}/revisions`,
    shiftActivate: (shiftId: string) => `/people/shifts/${encodeURIComponent(shiftId)}/activate`,
    shiftDeactivate: (shiftId: string) => `/people/shifts/${encodeURIComponent(shiftId)}/deactivate`,
    SHIFT_CALENDARS: '/people/shift-calendars',
    shiftCalendarDetail: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}`,
    shiftCalendarActivate: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/activate`,
    shiftCalendarDeactivate: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/deactivate`,
    shiftCalendarWeeklyOffs: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/weekly-offs`,
    shiftCalendarCloseWeeklyOff: (calendarId: string, ruleId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/weekly-offs/${encodeURIComponent(ruleId)}/close`,
    shiftCalendarSchedules: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/shift-schedules`,
    shiftCalendarCloseSchedule: (calendarId: string, scheduleId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/shift-schedules/${encodeURIComponent(scheduleId)}/close`,
    shiftCalendarHolidays: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/holidays`,
    shiftCalendarCancelHoliday: (calendarId: string, holidayId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/holidays/${encodeURIComponent(holidayId)}/cancel`,
    shiftCalendarExceptions: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/exceptions`,
    shiftCalendarRevokeException: (calendarId: string, exceptionId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/exceptions/${encodeURIComponent(exceptionId)}/revoke`,
    shiftCalendarResolve: (calendarId: string) =>
      `/people/shift-calendars/${encodeURIComponent(calendarId)}/resolve`,
    SHIFT_ASSIGNMENTS: '/people/shift-assignments',
    SHIFT_ASSIGNMENTS_BULK: '/people/shift-assignments/bulk',
    SHIFT_ASSIGNMENTS_RESOLVE: '/people/shift-assignments/resolve',
    shiftAssignmentDetail: (assignmentId: string) =>
      `/people/shift-assignments/${encodeURIComponent(assignmentId)}`,
    shiftAssignmentSupersede: (assignmentId: string) =>
      `/people/shift-assignments/${encodeURIComponent(assignmentId)}/supersede`,
    shiftAssignmentClose: (assignmentId: string) =>
      `/people/shift-assignments/${encodeURIComponent(assignmentId)}/close`,
    shiftAssignmentCancel: (assignmentId: string) =>
      `/people/shift-assignments/${encodeURIComponent(assignmentId)}/cancel`,
    shiftAssignmentsByEmployee: (employeeId: string) =>
      `/people/shift-assignments/by-employee/${encodeURIComponent(employeeId)}`,
    shiftAssignmentsByShift: (shiftId: string) =>
      `/people/shift-assignments/by-shift/${encodeURIComponent(shiftId)}`,
    MY_SHIFT_ASSIGNMENTS: '/people/my/shift-assignments',
    MY_SHIFT_ASSIGNMENTS_RESOLVE: '/people/my/shift-assignments/resolve',
    MY_SKILLS: '/people/my/skills',
    SKILL_CATEGORIES: '/people/skills/categories',
    skillCategoryDetail: (categoryId: string) =>
      `/people/skills/categories/${encodeURIComponent(categoryId)}`,
    skillCategoryDeactivate: (categoryId: string) =>
      `/people/skills/categories/${encodeURIComponent(categoryId)}/deactivate`,
    SKILL_SCALES: '/people/skills/proficiency-scales',
    skillScaleDetail: (scaleId: string) =>
      `/people/skills/proficiency-scales/${encodeURIComponent(scaleId)}`,
    SKILL_DEFINITIONS: '/people/skills/definitions',
    skillDefinitionDetail: (skillId: string) =>
      `/people/skills/definitions/${encodeURIComponent(skillId)}`,
    skillDefinitionActivate: (skillId: string) =>
      `/people/skills/definitions/${encodeURIComponent(skillId)}/activate`,
    skillDefinitionDeactivate: (skillId: string) =>
      `/people/skills/definitions/${encodeURIComponent(skillId)}/deactivate`,
    SKILL_MATRIX: '/people/skills/matrix',
    SKILL_REPORT_EXPIRING: '/people/skills/reports/expiring',
    SKILL_REPORT_MISSING: '/people/skills/reports/missing',
    SKILL_VERIFICATION_QUEUE: '/people/skills/verification-queue',
    EMPLOYEE_SKILLS: '/people/skills/employee-skills',
    employeeSkillDetail: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}`,
    employeeSkillSubmit: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/submit`,
    employeeSkillVerify: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/verify`,
    employeeSkillRenew: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/renew`,
    employeeSkillRevoke: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/revoke`,
    employeeSkillDocuments: (recordId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/documents`,
    employeeSkillDocumentDownload: (recordId: string, documentId: string) =>
      `/people/skills/employee-skills/${encodeURIComponent(recordId)}/documents/${encodeURIComponent(documentId)}/download`,
  },
  REPORTS: {
    catalog: '/reports/catalog',
    filterOptions: '/reports/filter-options',
    executive: '/reports/executive',
    categorySummary: (category: string) => `/reports/categories/${encodeURIComponent(category)}`,
    detail: (reportKey: string) => `/reports/views/${encodeURIComponent(reportKey)}`,
    exportReport: (reportKey: string) => `/reports/views/${encodeURIComponent(reportKey)}/export`,
  },
  QUALITY: {
    DASHBOARD: '/quality/dashboard',
    PLANS: '/quality/plans',
    GATES: '/quality/gates',
    EQUIPMENT: '/quality/equipment',
    equipmentDetail: (equipmentId: string) => `/quality/equipment/${encodeURIComponent(equipmentId)}`,
    equipmentCalibrations: (equipmentId: string) =>
      `/quality/equipment/${encodeURIComponent(equipmentId)}/calibrations`,
    equipmentFlagStatus: (equipmentId: string) =>
      `/quality/equipment/${encodeURIComponent(equipmentId)}/flag-status`,
    IMPACT_REVIEWS: '/quality/calibration/impact-reviews',
    resolveImpactReview: (impactReviewId: string) =>
      `/quality/calibration/impact-reviews/${encodeURIComponent(impactReviewId)}/resolve`,
    WORK_ORDERS: '/quality/work-orders',
    workOrderDetail: (workOrderId: string) => `/quality/work-orders/${encodeURIComponent(workOrderId)}`,
    startStage: (workOrderId: string, phaseId: string, stageId: string) =>
      `/quality/work-orders/${encodeURIComponent(workOrderId)}/phases/${encodeURIComponent(phaseId)}/stages/${encodeURIComponent(stageId)}/start`,
    completeStage: (workOrderId: string, phaseId: string, stageId: string) =>
      `/quality/work-orders/${encodeURIComponent(workOrderId)}/phases/${encodeURIComponent(phaseId)}/stages/${encodeURIComponent(stageId)}/complete`,
    resolveHeldQty: (workOrderId: string, phaseId: string) =>
      `/quality/work-orders/${encodeURIComponent(workOrderId)}/phases/${encodeURIComponent(phaseId)}/resolve-held`,
    HANDOVERS: '/quality/handovers',
    INSPECTIONS: '/quality/inspections',
    inspectionDetail: (inspectionId: string) => `/quality/inspections/${encodeURIComponent(inspectionId)}`,
    inspectionMeasurements: (inspectionId: string) =>
      `/quality/inspections/${encodeURIComponent(inspectionId)}/measurements`,
    inspectionSubmit: (inspectionId: string) =>
      `/quality/inspections/${encodeURIComponent(inspectionId)}/submit`,
    inspectionDisposition: (inspectionId: string) =>
      `/quality/inspections/${encodeURIComponent(inspectionId)}/disposition`,
    REWORK_ORDERS: '/quality/rework-orders',
    startRework: (reworkOrderId: string) =>
      `/quality/rework-orders/${encodeURIComponent(reworkOrderId)}/start`,
    completeRework: (reworkOrderId: string) =>
      `/quality/rework-orders/${encodeURIComponent(reworkOrderId)}/complete`,
    REJECTIONS: '/quality/rejections',
    VENDOR_SCORECARDS: '/quality/vendor-scorecards',
    NCRS: '/quality/ncrs',
    ncrDetail: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}`,
    ncrContainment: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}/containment`,
    ncrFiveWhy: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}/5why`,
    ncrRootCause: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}/root-cause`,
    ncrClose: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}/close`,
    CAPAS: '/quality/capas',
    completeCapa: (capaId: string) => `/quality/capas/${encodeURIComponent(capaId)}/complete`,
    verifyCapa: (capaId: string) => `/quality/capas/${encodeURIComponent(capaId)}/verify`,
    CERTIFICATES: '/quality/certificates',
    certificatePdf: (certificateId: string) =>
      `/quality/certificates/${encodeURIComponent(certificateId)}/pdf`,
    FINISHED_GOODS_ELIGIBILITY: '/quality/finished-goods-eligibility',
    DISPATCH_AUTHORIZE: '/quality/dispatch-authorize',
  },
  ROUTINGS: {
    LOOKUPS: '/routings/lookups',
    LIST: '/routings',
    detail: (routingId: string, revisionId?: string) =>
      revisionId
        ? `/routings/${encodeURIComponent(routingId)}?revisionId=${encodeURIComponent(revisionId)}`
        : `/routings/${encodeURIComponent(routingId)}`,
    updateHeader: (routingId: string) => `/routings/${encodeURIComponent(routingId)}`,
    compareRevisions: (routingId: string, baseRevisionId: string, targetRevisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/compare?baseRevisionId=${encodeURIComponent(baseRevisionId)}&targetRevisionId=${encodeURIComponent(targetRevisionId)}`,
    revisions: (routingId: string) => `/routings/${encodeURIComponent(routingId)}/revisions`,
    revisionDetail: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}`,
    submitRevision: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/submit`,
    rejectRevision: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/reject`,
    approveRevision: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/approve`,
    activateRevision: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/activate`,
    deactivateRevision: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/deactivate`,
    operations: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/operations`,
    operationDetail: (routingId: string, revisionId: string, operationId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/operations/${encodeURIComponent(operationId)}`,
    reorderOperations: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/operations/reorder`,
    documents: (routingId: string, revisionId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/documents`,
    documentDetail: (routingId: string, revisionId: string, documentLinkId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/documents/${encodeURIComponent(documentLinkId)}`,
    documentDownload: (routingId: string, revisionId: string, documentLinkId: string) =>
      `/routings/${encodeURIComponent(routingId)}/revisions/${encodeURIComponent(revisionId)}/documents/${encodeURIComponent(documentLinkId)}/download`,
    instantiateProduction: (routingId: string) =>
      `/routings/${encodeURIComponent(routingId)}/instantiate-production`,
  },
  PRODUCTION: {
    LOOKUPS: '/production/lookups',
    WORK_ORDERS: '/production/work-orders',
    workOrderDetail: (workOrderId: string) => `/production/work-orders/${encodeURIComponent(workOrderId)}`,
    releaseWorkOrder: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/release`,
    holdWorkOrder: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/hold`,
    resumeWorkOrder: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/resume`,
    cancelWorkOrder: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/cancel`,
    completeWorkOrder: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/complete`,
    assignOperation: (workOrderId: string, operationId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/operations/${encodeURIComponent(operationId)}/assign`,
    startOperation: (workOrderId: string, operationId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/operations/${encodeURIComponent(operationId)}/start`,
    pauseOperation: (workOrderId: string, operationId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/operations/${encodeURIComponent(operationId)}/pause`,
    logOperationEntry: (workOrderId: string, operationId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/operations/${encodeURIComponent(operationId)}/entries`,
    submitOperationQc: (workOrderId: string, operationId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/operations/${encodeURIComponent(operationId)}/submit-qc`,
    documents: (workOrderId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/documents`,
    documentDownload: (workOrderId: string, documentLinkId: string) =>
      `/production/work-orders/${encodeURIComponent(workOrderId)}/documents/${encodeURIComponent(documentLinkId)}/download`,
  },
  INVENTORY: {
    DASHBOARD: '/inventory/dashboard',
    LOOKUPS: '/inventory/lookups',
    ITEMS: '/inventory/items',
    itemDetail: (id: string) => `/inventory/items/${encodeURIComponent(id)}`,
    itemUomConversions: (id: string) => `/inventory/items/${encodeURIComponent(id)}/uom-conversions`,
    toggleUomConversion: (id: string, conversionId: string) =>
      `/inventory/items/${encodeURIComponent(id)}/uom-conversions/${encodeURIComponent(conversionId)}`,
    LOTS: '/inventory/lots',
    lotDetail: (id: string) => `/inventory/lots/${encodeURIComponent(id)}`,
    lotQcDisposition: (id: string) => `/inventory/lots/${encodeURIComponent(id)}/qc-disposition`,
    lotExpiryQuarantine: (id: string) => `/inventory/lots/${encodeURIComponent(id)}/expiry-quarantine`,
    RECEIPTS: '/inventory/receipts',
    reverseReceipt: (id: string) => `/inventory/receipts/${encodeURIComponent(id)}/reverse`,
    RESERVATIONS: '/inventory/reservations',
    releaseReservation: (id: string) => `/inventory/reservations/${encodeURIComponent(id)}/release`,
    cancelReservation: (id: string) => `/inventory/reservations/${encodeURIComponent(id)}/cancel`,
    ISSUES: '/inventory/issues',
    reverseIssue: (id: string) => `/inventory/issues/${encodeURIComponent(id)}/reverse`,
    TRANSACTIONS_SUMMARY: '/inventory/transactions-summary',
    RETURNS: '/inventory/returns',
    reverseReturn: (id: string) => `/inventory/returns/${encodeURIComponent(id)}/reverse`,
    SUPPLIER_RETURNS: '/inventory/supplier-returns',
    ADJUSTMENTS: '/inventory/adjustments',
    approveAdjustment: (id: string) => `/inventory/adjustments/${encodeURIComponent(id)}/approve`,
    reverseAdjustment: (id: string) => `/inventory/adjustments/${encodeURIComponent(id)}/reverse`,
    LEDGER: '/inventory/ledger',
    workOrderMaterials: (workOrderId: string) =>
      `/inventory/work-orders/${encodeURIComponent(workOrderId)}/material-requirements`,
  },
  MRP: {
    DASHBOARD: '/mrp/dashboard',
    LOOKUPS: '/mrp/lookups',
    PLANS: '/mrp/plans',
    planDetail: (planId: string, runId?: string) =>
      runId
        ? `/mrp/plans/${encodeURIComponent(planId)}?runId=${encodeURIComponent(runId)}`
        : `/mrp/plans/${encodeURIComponent(planId)}`,
    planRuns: (planId: string) => `/mrp/plans/${encodeURIComponent(planId)}/runs`,
    recalculatePlan: (planId: string) => `/mrp/plans/${encodeURIComponent(planId)}/recalculate`,
    comparePlanRuns: (planId: string, params?: { fromRunId?: string; toRunId?: string }) => {
      const qs = new URLSearchParams();
      if (params?.fromRunId) qs.set('fromRunId', params.fromRunId);
      if (params?.toRunId) qs.set('toRunId', params.toRunId);
      const s = qs.toString();
      return s
        ? `/mrp/plans/${encodeURIComponent(planId)}/compare?${s}`
        : `/mrp/plans/${encodeURIComponent(planId)}/compare`;
    },
    SHORTAGES: '/mrp/shortages',
    acknowledgeShortage: (shortageId: string) =>
      `/mrp/shortages/${encodeURIComponent(shortageId)}/acknowledge`,
  },
  MATERIAL_REQUESTS: {
    DASHBOARD: '/material-requests/dashboard',
    LOOKUPS: '/material-requests/lookups',
    LIST: '/material-requests',
    FROM_MRP: '/material-requests/from-mrp',
    detail: (id: string) => `/material-requests/${encodeURIComponent(id)}`,
    submit: (id: string) => `/material-requests/${encodeURIComponent(id)}/submit`,
    review: (id: string) => `/material-requests/${encodeURIComponent(id)}/review`,
    cancel: (id: string) => `/material-requests/${encodeURIComponent(id)}/cancel`,
    fulfill: (id: string) => `/material-requests/${encodeURIComponent(id)}/fulfill`,
  },
  PROCUREMENT: {
    DASHBOARD: '/procurement/dashboard',
    LOOKUPS: '/procurement/lookups',
    PO_LIST: '/procurement/purchase-orders',
    poDetail: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}`,
    poSubmit: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}/submit`,
    poApprove: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}/approve`,
    poReject: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}/reject`,
    poCancel: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}/cancel`,
    poClose: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}/close`,
    GRN_LIST: '/procurement/grns',
    grnDetail: (id: string) => `/procurement/grns/${encodeURIComponent(id)}`,
    grnQcResult: (id: string) => `/procurement/grns/${encodeURIComponent(id)}/qc-result`,
    grnReverse: (id: string) => `/procurement/grns/${encodeURIComponent(id)}/reverse`,
  },
  FINANCE: {
    DASHBOARD: '/finance/dashboard',
    LOOKUPS: '/finance/lookups',
    eligibleSalesOrderLines: (id: string) =>
      `/finance/sales-orders/${encodeURIComponent(id)}/eligible-lines`,
    eligiblePurchaseOrderLines: (id: string) =>
      `/finance/purchase-orders/${encodeURIComponent(id)}/eligible-lines`,
    SALES_INVOICES: '/finance/sales-invoices',
    salesInvoiceDetail: (id: string) => `/finance/sales-invoices/${encodeURIComponent(id)}`,
    salesInvoiceSend: (id: string) => `/finance/sales-invoices/${encodeURIComponent(id)}/send`,
    salesInvoiceCancel: (id: string) => `/finance/sales-invoices/${encodeURIComponent(id)}/cancel`,
    salesInvoicePdf: (id: string) => `/finance/sales-invoices/${encodeURIComponent(id)}/pdf`,
    PURCHASE_INVOICES: '/finance/purchase-invoices',
    purchaseInvoiceDetail: (id: string) => `/finance/purchase-invoices/${encodeURIComponent(id)}`,
    purchaseInvoiceSubmit: (id: string) => `/finance/purchase-invoices/${encodeURIComponent(id)}/submit`,
    purchaseInvoiceApprove: (id: string) => `/finance/purchase-invoices/${encodeURIComponent(id)}/approve`,
    purchaseInvoiceCancel: (id: string) => `/finance/purchase-invoices/${encodeURIComponent(id)}/cancel`,
    purchaseInvoicePdf: (id: string) => `/finance/purchase-invoices/${encodeURIComponent(id)}/pdf`,
    SALES_PAYMENTS: '/finance/sales-payments',
    salesPaymentReverse: (id: string) => `/finance/sales-payments/${encodeURIComponent(id)}/reverse`,
    VENDOR_PAYMENTS: '/finance/vendor-payments',
    vendorPaymentReverse: (id: string) => `/finance/vendor-payments/${encodeURIComponent(id)}/reverse`,
    RECEIVABLES: '/finance/receivables',
    PAYABLES: '/finance/payables',
  },
  DISPATCH: {
    LOOKUPS: '/dispatch/lookups',
    salesOrderContext: (salesOrderId: string) =>
      `/dispatch/sales-orders/${encodeURIComponent(salesOrderId)}`,
    CHALLANS: '/dispatch/challans',
    challanDetail: (id: string) => `/dispatch/challans/${encodeURIComponent(id)}`,
    challanDispatch: (id: string) => `/dispatch/challans/${encodeURIComponent(id)}/dispatch`,
    challanDeliver: (id: string) => `/dispatch/challans/${encodeURIComponent(id)}/deliver`,
    challanCancel: (id: string) => `/dispatch/challans/${encodeURIComponent(id)}/cancel`,
    challanPdf: (id: string) => `/dispatch/challans/${encodeURIComponent(id)}/pdf`,
  },
} as const;
