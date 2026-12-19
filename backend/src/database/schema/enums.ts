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

export const dfmReviewStatusEnum = pgEnum("dfm_review_status", [
  "DRAFT",
  "IN_REVIEW",
  "CLARIFICATION_REQUIRED",
  "SUBMITTED_FOR_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "SUPERSEDED",
]);

export const dfmFeasibilityOutcomeEnum = pgEnum("dfm_feasibility_outcome", [
  "FEASIBLE",
  "FEASIBLE_WITH_CONDITIONS",
  "NOT_FEASIBLE",
]);

export const dfmRiskLevelEnum = pgEnum("dfm_risk_level", [
  "LOW",
  "MEDIUM",
  "HIGH",
]);

export const drawingRevisionStatusEnum = pgEnum("drawing_revision_status", [
  "ACTIVE",
  "SUPERSEDED",
  "VOIDED",
]);

export const drawingTypeEnum = pgEnum("drawing_type", [
  "2D_PDF",
  "2D_CAD",
  "3D_STEP",
  "SPEC_SHEET",
  "OTHER",
]);

export const dfmObservationCategoryEnum = pgEnum("dfm_observation_category", [
  "TOLERANCE",
  "MATERIAL",
  "TOOLING",
  "MACHINE_CAPABILITY",
  "SURFACE_FINISH",
  "CLARIFICATION",
  "GENERAL",
]);

export const dfmObservationSeverityEnum = pgEnum("dfm_observation_severity", [
  "INFO",
  "MINOR",
  "MAJOR",
  "CRITICAL",
]);

export const dfmObservationResolutionStatusEnum = pgEnum(
  "dfm_observation_resolution_status",
  ["OPEN", "ADDRESSED", "WAIVED", "CLOSED"],
);

export const costingStatusEnum = pgEnum("costing_status", [
  "DRAFT",
  "SUBMITTED_FOR_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "SUPERSEDED",
]);

export const costingPricingMethodEnum = pgEnum("costing_pricing_method", [
  "MARKUP_ON_COST",
  "GROSS_MARGIN_ON_PRICE",
]);

export const costingRoundingModeEnum = pgEnum("costing_rounding_mode", [
  "HALF_UP",
]);

export const costingMaterialInputBasisEnum = pgEnum("costing_material_input_basis", [
  "GROSS_AND_NET_WEIGHT",
  "NET_WEIGHT_AND_SCRAP_PCT",
]);

export const costingProcessCategoryEnum = pgEnum("costing_process_category", [
  "DIE_CASTING",
  "MACHINING",
  "DRILLING",
  "GRINDING",
  "SURFACE_TREATMENT",
  "HEAT_TREATMENT",
  "STAMPING",
  "EDM",
  "WIRE_CUT",
  "SUBCONTRACTING",
  "OTHER",
]);

export const costingLabourBasisEnum = pgEnum("costing_labour_basis", [
  "CYCLE_BASED",
  "DIRECT_HOURS",
]);

export const costingChargeDomainEnum = pgEnum("costing_charge_domain", [
  "TOOLING",
  "DIE_MOULD",
  "FIXTURE",
  "JIG",
  "DEVELOPMENT_NRE",
  "INDIRECT_LABOUR",
  "FACTORY_OVERHEAD",
  "UTILITIES",
  "PACKING",
  "INSPECTION_TESTING",
  "FREIGHT",
  "OTHER",
]);

export const costingChargeAllocationTypeEnum = pgEnum(
  "costing_charge_allocation_type",
  [
    "ONE_TIME",
    "AMORTIZED",
    "FIXED_PER_UNIT",
    "FIXED_PER_BATCH",
    "PERCENT_OF_MFG_COST",
    "PERCENT_OF_CONVERSION",
  ],
);

export const quotationStatusEnum = pgEnum("quotation_status", [
  "DRAFT",
  "SUBMITTED_FOR_APPROVAL",
  "APPROVED",
  "REJECTED",
  "ISSUED",
  "SENT",
  "ACCEPTED",
  "EXPIRED",
  "CANCELLED",
  "SUPERSEDED",
]);

export const quotationTaxRegimeEnum = pgEnum("quotation_tax_regime", [
  "GST",
  "VAT",
  "NONE",
]);

export const quotationGstSupplyTypeEnum = pgEnum("quotation_gst_supply_type", [
  "INTRA_STATE",
  "INTER_STATE",
  "EXPORT_ZERO_RATED",
  "EXEMPT",
]);

export const quotationDiscountTypeEnum = pgEnum("quotation_discount_type", [
  "NONE",
  "PERCENTAGE",
  "FIXED_AMOUNT",
]);

export const quotationTermCategoryEnum = pgEnum("quotation_term_category", [
  "PAYMENT",
  "DELIVERY",
  "WARRANTY",
  "PACKING",
  "INSPECTION",
  "FREIGHT",
  "VALIDITY",
  "TAX_STATUTORY",
  "GENERAL",
]);

export const quotationDocumentKindEnum = pgEnum("quotation_document_kind", [
  "QUOTATION_PDF",
  "COMMERCIAL_ANNEXURE",
]);

export const quotationChargeCategoryEnum = pgEnum("quotation_charge_category", [
  "TOOLING",
  "OTHER",
]);

export const quotationTaxTreatmentEnum = pgEnum("quotation_tax_treatment", [
  "TAXABLE",
  "EXEMPT",
  "EXPORT_ZERO_RATED",
]);

export const salesOrderStatusEnum = pgEnum("sales_order_status", [
  "DRAFT",
  "PENDING_APPROVAL",
  "CONFIRMED",
  "ON_HOLD",
  "PARTIALLY_COMPLETED",
  "COMPLETED",
  "CANCELLED",
]);

export const salesOrderScheduleStatusEnum = pgEnum(
  "sales_order_schedule_status",
  ["PENDING", "COMMITTED", "PARTIALLY_DISPATCHED", "DISPATCHED", "CANCELLED"],
);

export const salesOrderAmendmentStatusEnum = pgEnum(
  "sales_order_amendment_status",
  ["PENDING_APPROVAL", "APPROVED", "REJECTED"],
);

export const salesOrderDocumentKindEnum = pgEnum("sales_order_document_kind", [
  "CUSTOMER_PO",
  "SO_CONFIRMATION_PDF",
  "AMENDMENT_DOC",
  "COMMERCIAL_ANNEXURE",
]);

export const supplierMatchStatusEnum = pgEnum("supplier_match_status", [
  "VERIFIED",
  "NEEDS_REVIEW",
]);

export const partItemTypeEnum = pgEnum("part_item_type", [
  "MANUFACTURED",
  "BOUGHT_OUT",
  "ASSEMBLY",
  "SUBASSEMBLY",
  "FINISHED_GOOD",
]);

export const bomRevisionStatusEnum = pgEnum("bom_revision_status", [
  "DRAFT",
  "ACTIVE",
  "SUPERSEDED",
]);

export const bomComponentTypeEnum = pgEnum("bom_component_type", [
  "PART",
  "RAW_MATERIAL_SIZE",
]);

export const bomMakeBuyEnum = pgEnum("bom_make_buy", ["MAKE", "BUY"]);
export const machineOperationalStatusEnum = pgEnum(
  "machine_operational_status",
  ["RUNNING", "IDLE", "MAINTENANCE", "BREAKDOWN", "RETIRED"],
);

export const machineMaintenanceTypeEnum = pgEnum(
  "machine_maintenance_type",
  ["PREVENTIVE", "CORRECTIVE"],
);

export const machineMaintenanceSeverityEnum = pgEnum(
  "machine_maintenance_severity",
  ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
);

export const machinePmRecurrenceUnitEnum = pgEnum(
  "machine_pm_recurrence_unit",
  ["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMI_ANNUAL", "ANNUAL", "CUSTOM_DAYS"],
);

export const machinePmAnchorModeEnum = pgEnum(
  "machine_pm_anchor_mode",
  ["FIXED_CALENDAR"],
);

export const machineMaintenanceOrderStatusEnum = pgEnum(
  "machine_maintenance_order_status",
  [
    "SCHEDULED",
    "DUE",
    "OVERDUE",
    "REPORTED",
    "ASSIGNED",
    "IN_PROGRESS",
    "WORK_COMPLETED",
    "VERIFIED",
    "RELEASED",
    "CLOSED",
    "CANCELLED",
  ],
);

export const machineMaintenanceDocumentKindEnum = pgEnum(
  "machine_maintenance_document_kind",
  ["BREAKDOWN_PHOTO", "CHECKLIST_EVIDENCE", "REPAIR_REPORT", "VERIFICATION_EVIDENCE"],
);

export const shiftCategoryEnum = pgEnum("shift_category", [
  "GENERAL",
  "MORNING",
  "EVENING",
  "CUSTOM",
]);

export const shiftRevisionStatusEnum = pgEnum("shift_revision_status", [
  "ACTIVE",
  "SUPERSEDED",
]);

export const shiftProductionDateAnchorEnum = pgEnum("shift_production_date_anchor", [
  "SHIFT_START_DATE",
]);

export const shiftWeeklyOffRecurrenceEnum = pgEnum("shift_weekly_off_recurrence", [
  "EVERY_WEEK",
]);

export const shiftHolidayTypeEnum = pgEnum("shift_holiday_type", [
  "PUBLIC_HOLIDAY",
  "PLANT_HOLIDAY",
]);

export const shiftCalendarExceptionTypeEnum = pgEnum("shift_calendar_exception_type", [
  "WORKING_DAY_OVERRIDE",
  "NON_WORKING_DAY_OVERRIDE",
  "SHIFT_SUBSTITUTION",
  "SPECIAL_OPERATING_DAY",
]);

export const employeeShiftAssignmentStatusEnum = pgEnum(
  "employee_shift_assignment_status",
  ["ACTIVE", "CLOSED", "CANCELLED"],
);

export const employeeSkillStatusEnum = pgEnum("employee_skill_status", [
  "DRAFT",
  "PENDING_VERIFICATION",
  "VERIFIED",
  "REJECTED",
  "EXPIRED",
  "REVOKED",
  "SUPERSEDED",
]);

export const employeeSkillDocumentKindEnum = pgEnum(
  "employee_skill_document_kind",
  ["CERTIFICATE", "TRAINING_RECORD", "ASSESSMENT_EVIDENCE", "VERIFICATION_EVIDENCE"],
);

export const routingRevisionStatusEnum = pgEnum("routing_revision_status", [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "ACTIVE",
  "SUPERSEDED",
  "INACTIVE",
]);

export const routingTimeUnitEnum = pgEnum("routing_time_unit", [
  "SECONDS",
  "MINUTES",
  "HOURS",
]);

export const routingExpectedOutputBasisEnum = pgEnum("routing_expected_output_basis", [
  "PER_PIECE",
  "PER_CYCLE",
  "PER_BATCH",
]);
