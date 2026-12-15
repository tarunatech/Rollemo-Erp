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
} as const;
