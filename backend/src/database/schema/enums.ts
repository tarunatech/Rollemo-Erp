import { pgEnum } from "drizzle-orm/pg-core";

export const userStatusEnum = pgEnum("user_status", [
  "ACTIVE",
  "DISABLED",
  "LOCKED",
]);

export const sessionStatusEnum = pgEnum("session_status", [
  "ACTIVE",
  "REVOKED",
  "EXPIRED",
]);

export const securityEventTypeEnum = pgEnum("security_event_type", [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "LOGOUT_ALL",
  "TOKEN_REFRESH",
  "TOKEN_REUSE_DETECTED",
  "SESSION_REVOKED",
  "ACCOUNT_LOCKED",
  "ACCOUNT_STATUS_CHANGED",
  "ROLE_ASSIGNED",
  "ROLE_REVOKED",
  "PERMISSION_CHANGED",
  "ACCESS_DENIED",
]);

export const employmentStatusEnum = pgEnum("employment_status", [
  "ACTIVE",
  "INACTIVE",
  "ON_LEAVE",
  "TERMINATED",
]);

export const settingCategoryEnum = pgEnum("setting_category", [
  "ORGANIZATION",
  "OPERATIONAL",
  "SECURITY",
  "FINANCIAL",
]);

export const documentResetCycleEnum = pgEnum("document_reset_cycle", [
  "FINANCIAL_YEAR",
  "CALENDAR_YEAR",
  "NONE",
]);

export const notificationCategoryEnum = pgEnum("notification_category", [
  "ADMIN",
  "SECURITY",
  "SYSTEM",
]);

export const vendorStatusEnum = pgEnum("vendor_status", ["ACTIVE", "INACTIVE"]);

export const vendorTypeEnum = pgEnum("vendor_type", [
  "MANUFACTURER",
  "DISTRIBUTOR",
  "SERVICE_PROVIDER",
  "JOB_WORK",
  "TRADER",
  "OTHER",
]);

export const vendorAddressTypeEnum = pgEnum("vendor_address_type", [
  "REGISTERED",
  "BILLING",
  "OFFICE",
  "OTHER",
]);

export const msmeCategoryEnum = pgEnum("msme_category", [
  "MICRO",
  "SMALL",
  "MEDIUM",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "NEFT",
  "RTGS",
  "IMPS",
  "CHEQUE",
  "UPI",
  "WIRE",
  "OTHER",
]);

export const customerTypeEnum = pgEnum("customer_type", [
  "PROSPECT",
  "ACTIVE_CUSTOMER",
]);

export const enquirySourceEnum = pgEnum("enquiry_source", [
  "EMAIL",
  "PHONE",
  "WEBSITE",
  "EXHIBITION",
  "REFERRAL",
  "DIRECT",
  "OTHER",
]);

export const enquiryPriorityEnum = pgEnum("enquiry_priority", [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
]);

export const enquiryStatusEnum = pgEnum("enquiry_status", [
  "NEW",
  "IN_REVIEW",
  "RFQ_CREATED",
  "DFM_PENDING",
  "COSTING_PENDING",
  "QUOTED",
  "WON",
  "LOST",
  "CLOSED",
  "CANCELLED",
]);

export const rfqStatusEnum = pgEnum("rfq_status", [
  "DRAFT",
  "RECEIVED",
  "UNDER_REVIEW",
  "FEASIBILITY_PENDING",
  "COSTING_READY",
  "QUOTED",
  "CLOSED",
  "CANCELLED",
]);

export const rfqItemStatusEnum = pgEnum("rfq_item_status", [
  "PENDING_REVIEW",
  "DFM_IN_PROGRESS",
  "DFM_APPROVED",
  "COSTED",
  "QUOTED",
  "CANCELLED",
]);

export const commercialActivityTypeEnum = pgEnum("commercial_activity_type", [
  "CALL",
  "EMAIL",
  "MEETING",
  "NOTE",
  "STATUS_CHANGE",
]);

export const followUpStatusEnum = pgEnum("follow_up_status", [
  "PENDING",
  "COMPLETED",
  "CANCELLED",
]);
