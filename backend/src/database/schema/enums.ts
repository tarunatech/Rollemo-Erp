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

export const workOrderStatusEnum = pgEnum("work_order_status", [
  "DRAFT",
  "RELEASED",
  "IN_PROGRESS",
  "ON_HOLD",
  "COMPLETED",
  "CANCELLED",
]);

export const workOrderPriorityEnum = pgEnum("work_order_priority", [
  "LOW",
  "NORMAL",
  "HIGH",
  "URGENT",
]);

export const workOrderSourceTypeEnum = pgEnum("work_order_source_type", [
  "SALES_ORDER",
  "STOCK_REPLENISHMENT",
  "REWORK",
  "TRIAL",
]);

export const workOrderOperationStatusEnum = pgEnum(
  "work_order_operation_status",
  [
    "LOCKED",
    "READY",
    "IN_PROGRESS",
    "PAUSED",
    "AWAITING_QC",
    "QC_PARTIALLY_RELEASED",
    "QC_RELEASED",
    "ON_HOLD",
    "CANCELLED",
  ],
);

export const machineDowntimeCategoryEnum = pgEnum(
  "machine_downtime_category",
  ["BREAKDOWN", "SETUP", "MATERIAL_WAIT", "REWORK", "MAINTENANCE", "OTHER"],
);

export const machineDowntimeStatusEnum = pgEnum(
  "machine_downtime_status",
  ["OPEN", "RESOLVED"],
);

// Module 13 — Inventory & FIFO Enums (15)
export const invItemKindEnum = pgEnum("inv_item_kind", [
  "PART",
  "RAW_MATERIAL_SIZE",
]);

export const invStockStageEnum = pgEnum("inv_stock_stage", [
  "RAW_MATERIAL",
  "BOUGHT_OUT",
  "WIP_COMPONENT",
  "FINISHED_GOOD",
  "TOOLING_SPARE",
]);

export const invReceiptTypeEnum = pgEnum("inv_receipt_type", [
  "OPENING_BALANCE",
  "MANUAL_RECEIPT",
  "PURCHASE_GRN_REF",
  "PRODUCTION_FG_RECEIPT",
  "SUBCONTRACT_RETURN_REF",
]);

export const invReceiptStatusEnum = pgEnum("inv_receipt_status", [
  "POSTED",
  "PARTIALLY_REVERSED",
  "REVERSED",
]);

export const invLotQcStatusEnum = pgEnum("inv_lot_qc_status", [
  "PENDING_QC",
  "PARTIALLY_ACCEPTED",
  "ACCEPTED",
  "QUARANTINED",
  "REJECTED",
]);

export const invQcAppActionEnum = pgEnum("inv_qc_app_action", [
  "INITIAL_INSPECTION_DISPOSITION",
  "REINSPECTION_HOLD",
  "REINSPECTION_RELEASE",
  "FG_ELIGIBILITY_RECEIPT",
]);

export const invReservationSourceTypeEnum = pgEnum(
  "inv_reservation_source_type",
  ["WORK_ORDER", "SALES_ORDER", "MATERIAL_REQUEST", "MANUAL"],
);

export const invReservationStatusEnum = pgEnum("inv_reservation_status", [
  "ACTIVE",
  "PARTIALLY_CONSUMED",
  "CONSUMED",
  "RELEASED",
  "CANCELLED",
]);

export const invIssueTypeEnum = pgEnum("inv_issue_type", [
  "FIFO_GENERAL",
  "RESERVATION_CONSUMPTION",
  "WORK_ORDER_ISSUE",
]);

export const invIssueStatusEnum = pgEnum("inv_issue_status", [
  "POSTED",
  "PARTIALLY_REVERSED",
  "REVERSED",
]);

export const invReturnStatusEnum = pgEnum("inv_return_status", [
  "POSTED",
  "PARTIALLY_REVERSED",
  "REVERSED",
]);

export const invAdjustmentTypeEnum = pgEnum("inv_adjustment_type", [
  "INCREASE",
  "DECREASE",
  "SCRAP_WRITE_OFF",
]);

export const invAdjustmentStatusEnum = pgEnum("inv_adjustment_status", [
  "POSTED",
  "REVERSED",
]);

export const invLedgerMovementTypeEnum = pgEnum("inv_ledger_movement_type", [
  "OPENING_RECEIPT",
  "MANUAL_RECEIPT",
  "PURCHASE_GRN_RECEIPT",
  "FG_RECEIPT",
  "SUBCONTRACT_RETURN_RECEIPT",
  "RECEIPT_REVERSAL",
  "QC_PARTIAL_ACCEPT",
  "QC_ACCEPT_RELEASE",
  "QC_QUARANTINE_HOLD",
  "QC_REJECT_SCRAP",
  "SUPPLIER_RETURN",
  "RESERVE",
  "RESERVATION_RELEASE",
  "RESERVATION_RELEASE_QUARANTINED",
  "FIFO_ISSUE",
  "WORK_ORDER_ISSUE",
  "RESERVATION_CONSUMPTION",
  "ISSUE_REVERSAL",
  "SHOP_FLOOR_RETURN",
  "SHOP_FLOOR_RETURN_REVERSAL",
  "ADJUSTMENT_IN",
  "ADJUSTMENT_OUT",
  "SCRAP_WRITE_OFF",
  "ADJUSTMENT_REVERSAL",
]);

export const invStockBucketEnum = pgEnum("inv_stock_bucket", [
  "AVAILABLE",
  "RESERVED",
  "QUARANTINED",
  "CONSUMED",
  "REJECTED",
  "SUPPLIER_RETURNED",
  "RECEIPT_REVERSED",
  "RETURN_REVERSED",
]);

// Module 10 — Material Requirements Planning (MRP) Enums (4)
export const mrpPlanStatusEnum = pgEnum("mrp_plan_status", [
  "COMPLETED",
  "COMPLETED_WITH_WARNINGS",
  "SUPERSEDED",
  "FAILED",
]);

export const mrpDemandSourceTypeEnum = pgEnum("mrp_demand_source_type", [
  "SALES_ORDER",
  "WORK_ORDER",
]);

export const mrpSupplySourceTypeEnum = pgEnum("mrp_supply_source_type", [
  "INVENTORY_AVAILABLE",
  "INVENTORY_RESERVED",
  "INVENTORY_QUARANTINED",
  "INVENTORY_REJECTED",
  "INVENTORY_EXPIRED",
  "EXPECTED_RECEIPT_MANUAL",
]);

export const mrpShortageStatusEnum = pgEnum("mrp_shortage_status", [
  "OPEN",
  "MATERIAL_REQUEST_PENDING",
  "ACKNOWLEDGED",
  "RESOLVED",
]);

// Module 14 — Material Requests Enums (3)
export const materialRequestSourceTypeEnum = pgEnum("material_request_source_type", [
  "MANUAL",
  "WORK_ORDER",
  "MRP_SHORTAGE",
]);

export const materialRequestStatusEnum = pgEnum("material_request_status", [
  "DRAFT",
  "SUBMITTED",
  "PARTIALLY_APPROVED",
  "APPROVED",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "REJECTED",
  "CANCELLED",
]);

export const materialRequestLineStatusEnum = pgEnum("material_request_line_status", [
  "PENDING",
  "PARTIALLY_APPROVED",
  "APPROVED",
  "REJECTED",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "CANCELLED",
]);

// Module 15 — Procurement & GRN Enums (5)
export const purchaseOrderSourceTypeEnum = pgEnum("purchase_order_source_type", [
  "MANUAL",
  "MATERIAL_REQUEST",
]);

export const purchaseOrderStatusEnum = pgEnum("purchase_order_status", [
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "PARTIALLY_RECEIVED",
  "FULLY_RECEIVED",
  "CLOSED",
  "CANCELLED",
]);

export const purchaseOrderLineStatusEnum = pgEnum("purchase_order_line_status", [
  "OPEN",
  "PARTIALLY_RECEIVED",
  "FULLY_RECEIVED",
  "CANCELLED",
]);

export const grnStatusEnum = pgEnum("grn_status", [
  "QC_PENDING",
  "PARTIALLY_ACCEPTED",
  "ACCEPTED",
  "REJECTED",
  "REVERSED",
]);

export const grnQcStatusEnum = pgEnum("grn_qc_status", [
  "PENDING_QC",
  "PARTIALLY_ACCEPTED",
  "ACCEPTED",
  "REJECTED",
]);

export const salesInvoiceTypeEnum = pgEnum("sales_invoice_type", [
  "DOMESTIC_GST",
  "EXPORT_COMMERCIAL",
]);

export const salesInvoiceStatusEnum = pgEnum("sales_invoice_status", [
  "DRAFT",
  "SENT",
  "PARTIALLY_PAID",
  "PAID",
  "CANCELLED",
]);

export const exportTaxTreatmentEnum = pgEnum("export_tax_treatment", [
  "LUT_ZERO_RATED",
  "IGST_PAID",
]);

export const financeGstSupplyTypeEnum = pgEnum("finance_gst_supply_type", [
  "INTRA_STATE",
  "INTER_STATE",
  "EXPORT",
]);

export const purchaseInvoiceStatusEnum = pgEnum("purchase_invoice_status", [
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "PARTIALLY_PAID",
  "PAID",
  "CANCELLED",
]);

export const purchaseMatchStatusEnum = pgEnum("purchase_match_status", [
  "MATCHED",
  "MISMATCH_BLOCKED",
  "VARIANCE_APPROVED",
]);

export const financePaymentMethodEnum = pgEnum("finance_payment_method", [
  "RTGS",
  "NEFT",
  "IMPS",
  "UPI",
  "CHEQUE",
  "WIRE_TRANSFER",
  "OTHER",
]);

export const financePaymentStatusEnum = pgEnum("finance_payment_status", [
  "ACTIVE",
  "REVERSED",
]);

export const deliveryChallanStatusEnum = pgEnum("delivery_challan_status", [
  "DRAFT",
  "DISPATCHED",
  "PARTIALLY_DELIVERED",
  "DELIVERED",
  "CANCELLED",
]);
