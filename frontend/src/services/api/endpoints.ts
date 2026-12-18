export const API_ENDPOINTS = {
  HEALTH: '/health',
  HEALTH_LIVE: '/health/live',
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
} as const;
