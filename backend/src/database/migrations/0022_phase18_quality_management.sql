CREATE TYPE "public"."qc_auto_evaluation" AS ENUM('INCOMPLETE', 'PASS', 'FAIL');--> statement-breakpoint
CREATE TYPE "public"."qc_calibration_impact_status" AS ENUM('PENDING_REVIEW', 'CONTAINED', 'CLEARED', 'REINSPECTED');--> statement-breakpoint
CREATE TYPE "public"."qc_calibration_result" AS ENUM('PASS', 'FAIL', 'LIMITED');--> statement-breakpoint
CREATE TYPE "public"."qc_capa_status" AS ENUM('OPEN', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED_EFFECTIVE', 'INEFFECTIVE', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."qc_capa_type" AS ENUM('CORRECTIVE', 'PREVENTIVE');--> statement-breakpoint
CREATE TYPE "public"."qc_certificate_status" AS ENUM('ISSUED', 'SUPERSEDED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."qc_characteristic_criticality" AS ENUM('CRITICAL', 'MAJOR', 'MINOR');--> statement-breakpoint
CREATE TYPE "public"."qc_characteristic_data_type" AS ENUM('NUMERIC', 'PASS_FAIL');--> statement-breakpoint
CREATE TYPE "public"."qc_checkpoint_type" AS ENUM('INCOMING_RAW_MATERIAL', 'CASTING_RECEIPT', 'PLATED_PART_RECEIPT', 'FIRST_PIECE', 'IN_PROCESS_PHASE', 'SUBCONTRACT_RETURN', 'POLISHING_COMPLETION', 'FINISHING_COMPLETION', 'FINAL_CMM');--> statement-breakpoint
CREATE TYPE "public"."qc_disposition_decision" AS ENUM('PASS', 'FAIL', 'PARTIAL_ACCEPT', 'REWORK', 'SCRAP');--> statement-breakpoint
CREATE TYPE "public"."qc_equipment_category" AS ENUM('BRIDGE_CMM', 'FARO_ARM', 'AIR_GAUGE', 'BORE_GAUGE', 'MICROMETER', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."qc_equipment_status" AS ENUM('ACTIVE', 'CALIBRATION_DUE', 'OVERDUE', 'OUT_OF_TOLERANCE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."qc_finished_goods_status" AS ENUM('ELIGIBLE', 'HOLD', 'DISPATCHED');--> statement-breakpoint
CREATE TYPE "public"."qc_fishbone_category" AS ENUM('MAN', 'MACHINE', 'METHOD', 'MATERIAL', 'MEASUREMENT', 'ENVIRONMENT');--> statement-breakpoint
CREATE TYPE "public"."qc_handover_status" AS ENUM('PENDING_QC', 'IN_INSPECTION', 'PASSED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."qc_inspection_status" AS ENUM('PENDING', 'IN_PROGRESS', 'SUBMITTED', 'PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."qc_inspection_type" AS ENUM('PHASE_GATE', 'INCOMING_RAW_MATERIAL', 'CASTING_RECEIPT', 'PLATED_PART_RECEIPT', 'FIRST_PIECE', 'SUBCONTRACT_RETURN', 'POLISHING_COMPLETION', 'FINISHING_COMPLETION', 'FINAL_CMM', 'REINSPECTION');--> statement-breakpoint
CREATE TYPE "public"."qc_ncr_severity" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."qc_ncr_status" AS ENUM('OPEN', 'CONTAINED', 'ROOT_CAUSE_ANALYSIS', 'CAPA_IN_PROGRESS', 'PENDING_VERIFICATION', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."qc_phase_status" AS ENUM('LOCKED', 'RELEASED_TO_PRODUCTION', 'IN_PROGRESS', 'AWAITING_QC', 'PARTIALLY_RELEASED', 'REWORK_IN_PROGRESS', 'QC_PASSED', 'QC_FAILED');--> statement-breakpoint
CREATE TYPE "public"."qc_rejection_disposition" AS ENUM('SCRAP', 'RETURN_TO_VENDOR', 'REWORK_SCRAP');--> statement-breakpoint
CREATE TYPE "public"."qc_rejection_source" AS ENUM('RAW_MATERIAL', 'CASTING', 'PLATING', 'SUBCONTRACT_RETURN', 'IN_PROCESS', 'FINAL');--> statement-breakpoint
CREATE TYPE "public"."qc_rework_status" AS ENUM('OPEN', 'IN_PROGRESS', 'COMPLETED_AWAITING_REINSPECTION', 'REINSPECTED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."qc_stage_status" AS ENUM('PENDING', 'IN_PROGRESS', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."qc_work_order_status" AS ENUM('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "qc_finished_goods_eligibility" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"final_inspection_id" uuid NOT NULL,
	"certificate_id" uuid,
	"eligible_qty" numeric(14, 3) NOT NULL,
	"dispatched_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"status" "qc_finished_goods_status" DEFAULT 'ELIGIBLE' NOT NULL,
	"verified_by_user_id" uuid NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_fg_elig_wo_insp_uq" UNIQUE("work_order_id","final_inspection_id"),
	CONSTRAINT "qc_fg_elig_qty_nonneg_chk" CHECK ("qc_finished_goods_eligibility"."eligible_qty" >= 0 AND "qc_finished_goods_eligibility"."dispatched_qty" >= 0),
	CONSTRAINT "qc_fg_elig_dispatch_le_elig_chk" CHECK ("qc_finished_goods_eligibility"."dispatched_qty" <= "qc_finished_goods_eligibility"."eligible_qty")
);
--> statement-breakpoint
CREATE TABLE "qc_phase_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"handover_number" varchar(64) NOT NULL,
	"work_order_id" uuid NOT NULL,
	"phase_id" uuid NOT NULL,
	"next_phase_id" uuid,
	"handover_qty" numeric(14, 3) NOT NULL,
	"released_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rejected_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"status" "qc_handover_status" DEFAULT 'PENDING_QC' NOT NULL,
	"handed_over_by_user_id" uuid NOT NULL,
	"handed_over_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_by_user_id" uuid,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_handovers_org_number_uq" UNIQUE("organization_id","handover_number"),
	CONSTRAINT "qc_handovers_phase_uq" UNIQUE("phase_id"),
	CONSTRAINT "qc_handovers_qty_pos_chk" CHECK ("qc_phase_handovers"."handover_qty" > 0),
	CONSTRAINT "qc_handovers_balance_chk" CHECK ("qc_phase_handovers"."released_qty" >= 0 AND "qc_phase_handovers"."rework_qty" >= 0 AND "qc_phase_handovers"."rejected_qty" >= 0 AND ("qc_phase_handovers"."released_qty" + "qc_phase_handovers"."rework_qty" + "qc_phase_handovers"."rejected_qty") <= "qc_phase_handovers"."handover_qty")
);
--> statement-breakpoint
CREATE TABLE "qc_production_phases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"phase_number" integer NOT NULL,
	"phase_code" varchar(64) NOT NULL,
	"phase_name" varchar(160) NOT NULL,
	"machine_id" uuid,
	"quality_gate_id" uuid,
	"checkpoint_type" "qc_checkpoint_type" DEFAULT 'IN_PROCESS_PHASE' NOT NULL,
	"inspection_plan_snapshot_json" jsonb,
	"eligible_input_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"completed_good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"operator_rejected_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_released_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"status" "qc_phase_status" DEFAULT 'LOCKED' NOT NULL,
	"is_final_phase" boolean DEFAULT false NOT NULL,
	"locked_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_phases_wo_phase_number_uq" UNIQUE("work_order_id","phase_number"),
	CONSTRAINT "qc_phases_number_min_chk" CHECK ("qc_production_phases"."phase_number" >= 10),
	CONSTRAINT "qc_phases_eligible_nonneg_chk" CHECK ("qc_production_phases"."eligible_input_qty" >= 0),
	CONSTRAINT "qc_phases_completed_nonneg_chk" CHECK ("qc_production_phases"."completed_good_qty" >= 0),
	CONSTRAINT "qc_phases_qc_released_nonneg_chk" CHECK ("qc_production_phases"."qc_released_qty" >= 0),
	CONSTRAINT "qc_phases_qc_rework_nonneg_chk" CHECK ("qc_production_phases"."qc_rework_qty" >= 0),
	CONSTRAINT "qc_phases_qc_scrap_nonneg_chk" CHECK ("qc_production_phases"."qc_scrap_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qc_production_stage_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"phase_id" uuid NOT NULL,
	"stage_order" integer NOT NULL,
	"stage_code" varchar(64) NOT NULL,
	"stage_name" varchar(160) NOT NULL,
	"is_final_stage" boolean DEFAULT false NOT NULL,
	"machine_id" uuid,
	"operator_user_id" uuid,
	"employee_id" uuid,
	"shift_id" uuid,
	"shift_code_snapshot" varchar(40),
	"shift_production_date" date,
	"status" "qc_stage_status" DEFAULT 'PENDING' NOT NULL,
	"input_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"output_good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"operator_scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_stages_phase_order_uq" UNIQUE("phase_id","stage_order"),
	CONSTRAINT "qc_stages_order_pos_chk" CHECK ("qc_production_stage_logs"."stage_order" >= 1),
	CONSTRAINT "qc_stages_input_nonneg_chk" CHECK ("qc_production_stage_logs"."input_qty" >= 0),
	CONSTRAINT "qc_stages_output_nonneg_chk" CHECK ("qc_production_stage_logs"."output_good_qty" >= 0),
	CONSTRAINT "qc_stages_scrap_nonneg_chk" CHECK ("qc_production_stage_logs"."operator_scrap_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qc_production_work_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_number" varchar(64) NOT NULL,
	"source_type" varchar(40) DEFAULT 'MANUFACTURING' NOT NULL,
	"sales_order_id" uuid,
	"part_id" uuid,
	"vendor_id" uuid,
	"part_number_snapshot" varchar(120) NOT NULL,
	"part_description_snapshot" varchar(255) NOT NULL,
	"lot_number" varchar(80),
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"planned_qty" numeric(14, 3) NOT NULL,
	"released_good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_pending_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"status" "qc_work_order_status" DEFAULT 'PLANNED' NOT NULL,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_work_orders_org_number_uq" UNIQUE("organization_id","work_order_number"),
	CONSTRAINT "qc_work_orders_planned_pos_chk" CHECK ("qc_production_work_orders"."planned_qty" > 0),
	CONSTRAINT "qc_work_orders_released_nonneg_chk" CHECK ("qc_production_work_orders"."released_good_qty" >= 0),
	CONSTRAINT "qc_work_orders_scrap_nonneg_chk" CHECK ("qc_production_work_orders"."scrap_qty" >= 0),
	CONSTRAINT "qc_work_orders_rework_nonneg_chk" CHECK ("qc_production_work_orders"."rework_pending_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quality_calibration_impact_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"trigger_calibration_record_id" uuid,
	"inspection_id" uuid NOT NULL,
	"status" "qc_calibration_impact_status" DEFAULT 'PENDING_REVIEW' NOT NULL,
	"impact_summary" text NOT NULL,
	"resolution_notes" text,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quality_calibration_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"calibration_date" date NOT NULL,
	"next_due_date" date NOT NULL,
	"calibration_result" "qc_calibration_result" NOT NULL,
	"certificate_number" varchar(120) NOT NULL,
	"performed_by_name" varchar(160),
	"agency_name" varchar(160),
	"as_found_deviation" text,
	"as_left_deviation" text,
	"document_id" uuid,
	"remarks" text,
	"recorded_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_calib_due_after_date_chk" CHECK ("quality_calibration_records"."next_due_date" >= "quality_calibration_records"."calibration_date")
);
--> statement-breakpoint
CREATE TABLE "quality_capas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"capa_number" varchar(64) NOT NULL,
	"ncr_id" uuid NOT NULL,
	"capa_type" "qc_capa_type" NOT NULL,
	"title" varchar(240) NOT NULL,
	"action_plan" text NOT NULL,
	"owner_employee_id" uuid,
	"owner_user_id" uuid,
	"target_date" date NOT NULL,
	"status" "qc_capa_status" DEFAULT 'OPEN' NOT NULL,
	"implementation_notes" text,
	"completed_at" timestamp with time zone,
	"verified_by_user_id" uuid,
	"verified_at" timestamp with time zone,
	"effectiveness_result" varchar(32),
	"verification_notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_capas_org_number_uq" UNIQUE("organization_id","capa_number"),
	CONSTRAINT "quality_capas_verified_integrity_chk" CHECK ("quality_capas"."status" NOT IN ('VERIFIED_EFFECTIVE', 'CLOSED') OR ("quality_capas"."verified_by_user_id" IS NOT NULL AND "quality_capas"."verified_at" IS NOT NULL AND "quality_capas"."effectiveness_result" = 'EFFECTIVE'))
);
--> statement-breakpoint
CREATE TABLE "quality_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"certificate_number" varchar(64) NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"work_order_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"part_id" uuid,
	"sales_order_id" uuid,
	"lot_number" varchar(80),
	"certified_qty" numeric(14, 3) NOT NULL,
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"status" "qc_certificate_status" DEFAULT 'ISSUED' NOT NULL,
	"summary_json" jsonb NOT NULL,
	"document_id" uuid,
	"issued_by_user_id" uuid NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_reason" text,
	"revoked_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_certs_org_number_rev_uq" UNIQUE("organization_id","certificate_number","revision_number"),
	CONSTRAINT "quality_certs_qty_pos_chk" CHECK ("quality_certificates"."certified_qty" > 0),
	CONSTRAINT "quality_certs_rev_pos_chk" CHECK ("quality_certificates"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quality_gates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"gate_code" varchar(64) NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"gate_name" varchar(200) NOT NULL,
	"checkpoint_type" "qc_checkpoint_type" NOT NULL,
	"inspection_plan_id" uuid NOT NULL,
	"blocks_next_phase" boolean DEFAULT true NOT NULL,
	"requires_calibration_check" boolean DEFAULT true NOT NULL,
	"requires_coc_on_pass" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"description" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_gates_code_upper_chk" CHECK ("quality_gates"."gate_code" = upper(btrim("quality_gates"."gate_code"))),
	CONSTRAINT "quality_gates_rev_pos_chk" CHECK ("quality_gates"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quality_inspection_dispositions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"handover_id" uuid,
	"decision" "qc_disposition_decision" NOT NULL,
	"accepted_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rejected_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"released_to_next_phase_id" uuid,
	"released_to_finished_goods" boolean DEFAULT false NOT NULL,
	"ncr_id" uuid,
	"remarks" text,
	"decided_by_user_id" uuid NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_dispositions_inspection_uq" UNIQUE("inspection_id"),
	CONSTRAINT "quality_dispositions_total_pos_chk" CHECK (("quality_inspection_dispositions"."accepted_qty" + "quality_inspection_dispositions"."rework_qty" + "quality_inspection_dispositions"."rejected_qty") > 0)
);
--> statement-breakpoint
CREATE TABLE "quality_inspection_measurements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"characteristic_sequence" integer NOT NULL,
	"characteristic_name" varchar(160) NOT NULL,
	"criticality" "qc_characteristic_criticality" NOT NULL,
	"data_type" "qc_characteristic_data_type" NOT NULL,
	"sample_index" integer NOT NULL,
	"nominal_value" numeric(14, 4),
	"lower_limit" numeric(14, 4),
	"upper_limit" numeric(14, 4),
	"uom" varchar(32),
	"measured_numeric_value" numeric(14, 4),
	"measured_pass" boolean,
	"is_within_tolerance" boolean NOT NULL,
	"equipment_id" uuid,
	"equipment_code_snapshot" varchar(64),
	"calibration_due_date_snapshot" date,
	"measured_by_user_id" uuid NOT NULL,
	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notes" text,
	CONSTRAINT "quality_measurements_insp_char_sample_uq" UNIQUE("inspection_id","characteristic_sequence","sample_index"),
	CONSTRAINT "quality_measurements_sample_pos_chk" CHECK ("quality_inspection_measurements"."sample_index" >= 1),
	CONSTRAINT "quality_measurements_value_present_chk" CHECK (("quality_inspection_measurements"."data_type" = 'NUMERIC' AND "quality_inspection_measurements"."measured_numeric_value" IS NOT NULL) OR ("quality_inspection_measurements"."data_type" = 'PASS_FAIL' AND "quality_inspection_measurements"."measured_pass" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "quality_inspection_plan_characteristics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"sequence_number" integer NOT NULL,
	"characteristic_name" varchar(160) NOT NULL,
	"specification_text" varchar(240),
	"data_type" "qc_characteristic_data_type" NOT NULL,
	"criticality" "qc_characteristic_criticality" DEFAULT 'MAJOR' NOT NULL,
	"nominal_value" numeric(14, 4),
	"lower_limit" numeric(14, 4),
	"upper_limit" numeric(14, 4),
	"uom" varchar(32),
	"required_sample_count" integer DEFAULT 1 NOT NULL,
	"measurement_method" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_plan_chars_plan_seq_uq" UNIQUE("plan_id","sequence_number"),
	CONSTRAINT "quality_plan_chars_seq_pos_chk" CHECK ("quality_inspection_plan_characteristics"."sequence_number" >= 1),
	CONSTRAINT "quality_plan_chars_sample_pos_chk" CHECK ("quality_inspection_plan_characteristics"."required_sample_count" >= 1),
	CONSTRAINT "quality_plan_chars_numeric_limits_chk" CHECK ("quality_inspection_plan_characteristics"."data_type" <> 'NUMERIC' OR ("quality_inspection_plan_characteristics"."lower_limit" IS NOT NULL AND "quality_inspection_plan_characteristics"."upper_limit" IS NOT NULL AND "quality_inspection_plan_characteristics"."lower_limit" <= "quality_inspection_plan_characteristics"."upper_limit")),
	CONSTRAINT "quality_plan_chars_nominal_bounds_chk" CHECK ("quality_inspection_plan_characteristics"."nominal_value" IS NULL OR "quality_inspection_plan_characteristics"."lower_limit" IS NULL OR "quality_inspection_plan_characteristics"."upper_limit" IS NULL OR ("quality_inspection_plan_characteristics"."lower_limit" <= "quality_inspection_plan_characteristics"."nominal_value" AND "quality_inspection_plan_characteristics"."nominal_value" <= "quality_inspection_plan_characteristics"."upper_limit"))
);
--> statement-breakpoint
CREATE TABLE "quality_inspection_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_code" varchar(64) NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"title" varchar(200) NOT NULL,
	"checkpoint_type" "qc_checkpoint_type" NOT NULL,
	"part_id" uuid,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"activated_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_plans_code_upper_chk" CHECK ("quality_inspection_plans"."plan_code" = upper(btrim("quality_inspection_plans"."plan_code"))),
	CONSTRAINT "quality_plans_code_nonempty_chk" CHECK (length(btrim("quality_inspection_plans"."plan_code")) >= 2),
	CONSTRAINT "quality_plans_rev_pos_chk" CHECK ("quality_inspection_plans"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quality_inspections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"inspection_number" varchar(64) NOT NULL,
	"inspection_type" "qc_inspection_type" NOT NULL,
	"checkpoint_type" "qc_checkpoint_type" NOT NULL,
	"status" "qc_inspection_status" DEFAULT 'PENDING' NOT NULL,
	"work_order_id" uuid,
	"phase_id" uuid,
	"handover_id" uuid,
	"parent_inspection_id" uuid,
	"rework_order_id" uuid,
	"vendor_id" uuid,
	"part_id" uuid,
	"machine_id" uuid,
	"quality_gate_id" uuid,
	"inspection_plan_id" uuid,
	"plan_revision_snapshot" integer,
	"characteristics_snapshot_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lot_number" varchar(80),
	"heat_number" varchar(80),
	"grn_reference" varchar(80),
	"inspected_qty" numeric(14, 3) NOT NULL,
	"accepted_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rejected_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"auto_evaluation_result" "qc_auto_evaluation" DEFAULT 'INCOMPLETE' NOT NULL,
	"inspector_user_id" uuid NOT NULL,
	"inspector_employee_id" uuid,
	"shift_id" uuid,
	"shift_code_snapshot" varchar(40),
	"shift_name_snapshot" varchar(120),
	"shift_production_date" date,
	"submitted_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"remarks" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_inspections_org_number_uq" UNIQUE("organization_id","inspection_number"),
	CONSTRAINT "quality_inspections_qty_pos_chk" CHECK ("quality_inspections"."inspected_qty" > 0),
	CONSTRAINT "quality_inspections_balance_chk" CHECK ("quality_inspections"."accepted_qty" >= 0 AND "quality_inspections"."rework_qty" >= 0 AND "quality_inspections"."rejected_qty" >= 0 AND ("quality_inspections"."accepted_qty" + "quality_inspections"."rework_qty" + "quality_inspections"."rejected_qty") <= "quality_inspections"."inspected_qty"),
	CONSTRAINT "quality_inspections_no_self_approval_chk" CHECK ("quality_inspections"."approved_by_user_id" IS NULL OR "quality_inspections"."approved_by_user_id" <> "quality_inspections"."inspector_user_id"),
	CONSTRAINT "quality_inspections_finalized_meta_chk" CHECK ("quality_inspections"."status" NOT IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'CLOSED') OR (("quality_inspections"."accepted_qty" + "quality_inspections"."rework_qty" + "quality_inspections"."rejected_qty") = "quality_inspections"."inspected_qty" AND "quality_inspections"."submitted_at" IS NOT NULL AND "quality_inspections"."approved_by_user_id" IS NOT NULL AND "quality_inspections"."approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "quality_measuring_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"equipment_code" varchar(64) NOT NULL,
	"equipment_name" varchar(200) NOT NULL,
	"category" "qc_equipment_category" NOT NULL,
	"serial_number" varchar(120),
	"manufacturer" varchar(120),
	"model_number" varchar(120),
	"location_description" varchar(200),
	"accuracy_specification" varchar(120),
	"calibration_frequency_days" integer,
	"last_calibration_date" date,
	"next_due_date" date,
	"calibration_agency" varchar(160),
	"certificate_number" varchar(120),
	"status" "qc_equipment_status" DEFAULT 'ACTIVE' NOT NULL,
	"status_reason" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_equipment_code_upper_chk" CHECK ("quality_measuring_equipment"."equipment_code" = upper(btrim("quality_measuring_equipment"."equipment_code"))),
	CONSTRAINT "quality_equipment_freq_pos_chk" CHECK ("quality_measuring_equipment"."calibration_frequency_days" IS NULL OR "quality_measuring_equipment"."calibration_frequency_days" >= 1),
	CONSTRAINT "quality_equipment_due_after_last_chk" CHECK ("quality_measuring_equipment"."last_calibration_date" IS NULL OR "quality_measuring_equipment"."next_due_date" IS NULL OR "quality_measuring_equipment"."next_due_date" >= "quality_measuring_equipment"."last_calibration_date")
);
--> statement-breakpoint
CREATE TABLE "quality_ncr_5why_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"ncr_id" uuid NOT NULL,
	"why_level" integer NOT NULL,
	"question_prompt" text NOT NULL,
	"answer_text" text NOT NULL,
	"evidence_notes" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_5why_ncr_level_uq" UNIQUE("ncr_id","why_level"),
	CONSTRAINT "quality_5why_level_range_chk" CHECK ("quality_ncr_5why_steps"."why_level" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE TABLE "quality_ncrs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"ncr_number" varchar(64) NOT NULL,
	"title" varchar(240) NOT NULL,
	"description" text NOT NULL,
	"severity" "qc_ncr_severity" DEFAULT 'HIGH' NOT NULL,
	"status" "qc_ncr_status" DEFAULT 'OPEN' NOT NULL,
	"checkpoint_type" "qc_checkpoint_type" NOT NULL,
	"work_order_id" uuid,
	"phase_id" uuid,
	"inspection_id" uuid,
	"vendor_id" uuid,
	"part_id" uuid,
	"affected_qty" numeric(14, 3) NOT NULL,
	"containment_action" text,
	"contained_by_user_id" uuid,
	"contained_at" timestamp with time zone,
	"fishbone_category" "qc_fishbone_category",
	"root_cause_summary" text,
	"disposition_notes" text,
	"raised_by_user_id" uuid NOT NULL,
	"raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_by_user_id" uuid,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_ncrs_org_number_uq" UNIQUE("organization_id","ncr_number"),
	CONSTRAINT "quality_ncrs_affected_pos_chk" CHECK ("quality_ncrs"."affected_qty" > 0),
	CONSTRAINT "quality_ncrs_closed_integrity_chk" CHECK ("quality_ncrs"."status" <> 'CLOSED' OR ("quality_ncrs"."containment_action" IS NOT NULL AND char_length(btrim("quality_ncrs"."containment_action")) >= 5 AND "quality_ncrs"."root_cause_summary" IS NOT NULL AND char_length(btrim("quality_ncrs"."root_cause_summary")) >= 5 AND "quality_ncrs"."fishbone_category" IS NOT NULL AND "quality_ncrs"."closed_by_user_id" IS NOT NULL AND "quality_ncrs"."closed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "quality_rejections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"source_type" "qc_rejection_source" NOT NULL,
	"work_order_id" uuid,
	"phase_id" uuid,
	"inspection_id" uuid,
	"ncr_id" uuid,
	"vendor_id" uuid,
	"part_id" uuid,
	"rejected_qty" numeric(14, 3) NOT NULL,
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"reason_code" varchar(64) NOT NULL,
	"reason_description" text NOT NULL,
	"disposition" "qc_rejection_disposition" DEFAULT 'SCRAP' NOT NULL,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_rejections_qty_pos_chk" CHECK ("quality_rejections"."rejected_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "quality_rework_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"rework_number" varchar(64) NOT NULL,
	"work_order_id" uuid NOT NULL,
	"phase_id" uuid,
	"source_inspection_id" uuid NOT NULL,
	"ncr_id" uuid,
	"rework_qty" numeric(14, 3) NOT NULL,
	"completed_rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"scrap_during_rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"instructions" text NOT NULL,
	"status" "qc_rework_status" DEFAULT 'OPEN' NOT NULL,
	"assigned_employee_id" uuid,
	"completed_by_user_id" uuid,
	"completed_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_rework_org_number_uq" UNIQUE("organization_id","rework_number"),
	CONSTRAINT "quality_rework_qty_pos_chk" CHECK ("quality_rework_orders"."rework_qty" > 0),
	CONSTRAINT "quality_rework_completion_balance_chk" CHECK ("quality_rework_orders"."completed_rework_qty" >= 0 AND "quality_rework_orders"."scrap_during_rework_qty" >= 0 AND ("quality_rework_orders"."completed_rework_qty" + "quality_rework_orders"."scrap_during_rework_qty") <= "quality_rework_orders"."rework_qty")
);
--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_finished_goods_eligibility_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_finished_goods_eligibility_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_finished_goods_eligibility_final_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("final_inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_finished_goods_eligibility_certificate_id_quality_certificates_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "public"."quality_certificates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_finished_goods_eligibility_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_next_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("next_phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_handed_over_by_user_id_users_id_fk" FOREIGN KEY ("handed_over_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_phase_handovers" ADD CONSTRAINT "qc_phase_handovers_released_by_user_id_users_id_fk" FOREIGN KEY ("released_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_production_phases_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_production_phases_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_production_phases_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_production_phases_quality_gate_id_quality_gates_id_fk" FOREIGN KEY ("quality_gate_id") REFERENCES "public"."quality_gates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_operator_user_id_users_id_fk" FOREIGN KEY ("operator_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_employee_id_employee_profiles_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_stage_logs" ADD CONSTRAINT "qc_production_stage_logs_shift_id_shift_definitions_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shift_definitions"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_production_work_orders_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_impact_reviews" ADD CONSTRAINT "quality_calibration_impact_reviews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_impact_reviews" ADD CONSTRAINT "quality_calibration_impact_reviews_equipment_id_quality_measuring_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."quality_measuring_equipment"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_impact_reviews" ADD CONSTRAINT "quality_calibration_impact_reviews_trigger_calibration_record_id_quality_calibration_records_id_fk" FOREIGN KEY ("trigger_calibration_record_id") REFERENCES "public"."quality_calibration_records"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_impact_reviews" ADD CONSTRAINT "quality_calibration_impact_reviews_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_impact_reviews" ADD CONSTRAINT "quality_calibration_impact_reviews_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_records" ADD CONSTRAINT "quality_calibration_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_records" ADD CONSTRAINT "quality_calibration_records_equipment_id_quality_measuring_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."quality_measuring_equipment"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_records" ADD CONSTRAINT "quality_calibration_records_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_calibration_records" ADD CONSTRAINT "quality_calibration_records_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_ncr_id_quality_ncrs_id_fk" FOREIGN KEY ("ncr_id") REFERENCES "public"."quality_ncrs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_owner_employee_id_employee_profiles_id_fk" FOREIGN KEY ("owner_employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_capas" ADD CONSTRAINT "quality_capas_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_issued_by_user_id_users_id_fk" FOREIGN KEY ("issued_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_certificates" ADD CONSTRAINT "quality_certificates_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_gates" ADD CONSTRAINT "quality_gates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_gates" ADD CONSTRAINT "quality_gates_inspection_plan_id_quality_inspection_plans_id_fk" FOREIGN KEY ("inspection_plan_id") REFERENCES "public"."quality_inspection_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_gates" ADD CONSTRAINT "quality_gates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_gates" ADD CONSTRAINT "quality_gates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_handover_id_qc_phase_handovers_id_fk" FOREIGN KEY ("handover_id") REFERENCES "public"."qc_phase_handovers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_released_to_next_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("released_to_next_phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_ncr_id_quality_ncrs_id_fk" FOREIGN KEY ("ncr_id") REFERENCES "public"."quality_ncrs"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_dispositions" ADD CONSTRAINT "quality_inspection_dispositions_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_measurements" ADD CONSTRAINT "quality_inspection_measurements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_measurements" ADD CONSTRAINT "quality_inspection_measurements_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_measurements" ADD CONSTRAINT "quality_inspection_measurements_equipment_id_quality_measuring_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."quality_measuring_equipment"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_measurements" ADD CONSTRAINT "quality_inspection_measurements_measured_by_user_id_users_id_fk" FOREIGN KEY ("measured_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_plan_characteristics" ADD CONSTRAINT "quality_inspection_plan_characteristics_plan_id_quality_inspection_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."quality_inspection_plans"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_plans" ADD CONSTRAINT "quality_inspection_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_plans" ADD CONSTRAINT "quality_inspection_plans_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_plans" ADD CONSTRAINT "quality_inspection_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspection_plans" ADD CONSTRAINT "quality_inspection_plans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_handover_id_qc_phase_handovers_id_fk" FOREIGN KEY ("handover_id") REFERENCES "public"."qc_phase_handovers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_parent_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("parent_inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_rework_order_id_quality_rework_orders_id_fk" FOREIGN KEY ("rework_order_id") REFERENCES "public"."quality_rework_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_quality_gate_id_quality_gates_id_fk" FOREIGN KEY ("quality_gate_id") REFERENCES "public"."quality_gates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_inspection_plan_id_quality_inspection_plans_id_fk" FOREIGN KEY ("inspection_plan_id") REFERENCES "public"."quality_inspection_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_inspector_user_id_users_id_fk" FOREIGN KEY ("inspector_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_inspector_employee_id_employee_profiles_id_fk" FOREIGN KEY ("inspector_employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_shift_id_shift_definitions_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shift_definitions"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_measuring_equipment" ADD CONSTRAINT "quality_measuring_equipment_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_measuring_equipment" ADD CONSTRAINT "quality_measuring_equipment_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_measuring_equipment" ADD CONSTRAINT "quality_measuring_equipment_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncr_5why_steps" ADD CONSTRAINT "quality_ncr_5why_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncr_5why_steps" ADD CONSTRAINT "quality_ncr_5why_steps_ncr_id_quality_ncrs_id_fk" FOREIGN KEY ("ncr_id") REFERENCES "public"."quality_ncrs"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncr_5why_steps" ADD CONSTRAINT "quality_ncr_5why_steps_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_contained_by_user_id_users_id_fk" FOREIGN KEY ("contained_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_raised_by_user_id_users_id_fk" FOREIGN KEY ("raised_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_ncrs" ADD CONSTRAINT "quality_ncrs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_ncr_id_quality_ncrs_id_fk" FOREIGN KEY ("ncr_id") REFERENCES "public"."quality_ncrs"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_source_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("source_inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_ncr_id_quality_ncrs_id_fk" FOREIGN KEY ("ncr_id") REFERENCES "public"."quality_ncrs"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_assigned_employee_id_employee_profiles_id_fk" FOREIGN KEY ("assigned_employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quality_rework_orders" ADD CONSTRAINT "quality_rework_orders_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "qc_fg_elig_org_wo_status_idx" ON "qc_finished_goods_eligibility" USING btree ("organization_id","work_order_id","status");--> statement-breakpoint
CREATE INDEX "qc_handovers_org_status_idx" ON "qc_phase_handovers" USING btree ("organization_id","status","handed_over_at");--> statement-breakpoint
CREATE INDEX "qc_phases_wo_status_idx" ON "qc_production_phases" USING btree ("work_order_id","phase_number","status");--> statement-breakpoint
CREATE INDEX "qc_stages_phase_status_idx" ON "qc_production_stage_logs" USING btree ("phase_id","stage_order","status");--> statement-breakpoint
CREATE INDEX "qc_work_orders_org_status_idx" ON "qc_production_work_orders" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "quality_calib_impact_equip_status_idx" ON "quality_calibration_impact_reviews" USING btree ("equipment_id","status");--> statement-breakpoint
CREATE INDEX "quality_calib_impact_inspection_idx" ON "quality_calibration_impact_reviews" USING btree ("inspection_id");--> statement-breakpoint
CREATE INDEX "quality_calib_equipment_date_idx" ON "quality_calibration_records" USING btree ("equipment_id","calibration_date");--> statement-breakpoint
CREATE INDEX "quality_capas_org_ncr_status_idx" ON "quality_capas" USING btree ("organization_id","ncr_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_certs_inspection_active_uq" ON "quality_certificates" USING btree ("inspection_id") WHERE "quality_certificates"."status" = 'ISSUED';--> statement-breakpoint
CREATE INDEX "quality_certs_org_wo_idx" ON "quality_certificates" USING btree ("organization_id","work_order_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_gates_org_code_rev_uq" ON "quality_gates" USING btree ("organization_id",lower("gate_code"),"revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_gates_org_code_active_uq" ON "quality_gates" USING btree ("organization_id",lower("gate_code")) WHERE "quality_gates"."is_active" = true;--> statement-breakpoint
CREATE INDEX "quality_gates_org_checkpoint_idx" ON "quality_gates" USING btree ("organization_id","checkpoint_type","is_active");--> statement-breakpoint
CREATE INDEX "quality_measurements_equipment_idx" ON "quality_inspection_measurements" USING btree ("equipment_id","measured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_plans_org_code_rev_uq" ON "quality_inspection_plans" USING btree ("organization_id",lower("plan_code"),"revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_plans_org_code_active_uq" ON "quality_inspection_plans" USING btree ("organization_id",lower("plan_code")) WHERE "quality_inspection_plans"."is_active" = true;--> statement-breakpoint
CREATE INDEX "quality_plans_org_checkpoint_idx" ON "quality_inspection_plans" USING btree ("organization_id","checkpoint_type","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_inspections_rework_order_uq" ON "quality_inspections" USING btree ("rework_order_id") WHERE "quality_inspections"."rework_order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "quality_inspections_org_status_idx" ON "quality_inspections" USING btree ("organization_id","status","checkpoint_type","created_at");--> statement-breakpoint
CREATE INDEX "quality_inspections_wo_phase_idx" ON "quality_inspections" USING btree ("work_order_id","phase_id");--> statement-breakpoint
CREATE INDEX "quality_inspections_vendor_idx" ON "quality_inspections" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quality_equipment_org_code_uq" ON "quality_measuring_equipment" USING btree ("organization_id",lower("equipment_code"));--> statement-breakpoint
CREATE INDEX "quality_equipment_org_status_idx" ON "quality_measuring_equipment" USING btree ("organization_id","status","next_due_date");--> statement-breakpoint
CREATE INDEX "quality_ncrs_org_status_idx" ON "quality_ncrs" USING btree ("organization_id","status","severity");--> statement-breakpoint
CREATE INDEX "quality_rejections_org_source_vendor_idx" ON "quality_rejections" USING btree ("organization_id","source_type","vendor_id","recorded_at");--> statement-breakpoint
CREATE INDEX "quality_rework_org_status_idx" ON "quality_rework_orders" USING btree ("organization_id","status","work_order_id");
--> statement-breakpoint

-- Phase 18 Module 18 PostgreSQL Immutability & Production Phase Gate Guards

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_inspection_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'quality_inspections records are audit-controlled and cannot be deleted (%).', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED') THEN
    IF NEW."inspector_user_id" IS DISTINCT FROM OLD."inspector_user_id"
      OR NEW."handover_id" IS DISTINCT FROM OLD."handover_id"
      OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
      OR NEW."phase_id" IS DISTINCT FROM OLD."phase_id"
      OR NEW."inspected_qty" IS DISTINCT FROM OLD."inspected_qty"
      OR NEW."accepted_qty" IS DISTINCT FROM OLD."accepted_qty"
      OR NEW."rework_qty" IS DISTINCT FROM OLD."rework_qty"
      OR NEW."rejected_qty" IS DISTINCT FROM OLD."rejected_qty"
      OR NEW."characteristics_snapshot_json" IS DISTINCT FROM OLD."characteristics_snapshot_json"
      OR NEW."approved_by_user_id" IS DISTINCT FROM OLD."approved_by_user_id" THEN
      RAISE EXCEPTION 'Finalized quality inspection % identity, quantities, and snapshots are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" <> OLD."status" AND NOT (
      (OLD."status" IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING') AND NEW."status" = 'CLOSED')
      OR (OLD."status" = 'REWORK_REQUIRED' AND NEW."status" = 'REINSPECTION_PENDING')
    ) THEN
      RAISE EXCEPTION 'Invalid status transition on finalized quality inspection % from % to %.', OLD."id", OLD."status", NEW."status"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_inspection_immutability" ON "public"."quality_inspections";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_inspection_immutability"
BEFORE UPDATE OR DELETE ON "public"."quality_inspections"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_inspection_immutability"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_measurements_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status text;
BEGIN
  SELECT "status"::text INTO parent_status
  FROM "public"."quality_inspections"
  WHERE "id" = COALESCE(OLD."inspection_id", NEW."inspection_id");

  IF parent_status NOT IN ('PENDING', 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'Inspection measurements are locked once inspection % leaves draft/in-progress state (%).',
      COALESCE(OLD."inspection_id", NEW."inspection_id"), parent_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_measurements_append_only" ON "public"."quality_inspection_measurements";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_measurements_append_only"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quality_inspection_measurements"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_measurements_append_only"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_disposition_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'quality_inspection_dispositions records are immutable (%).', OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_disposition_immutability" ON "public"."quality_inspection_dispositions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_disposition_immutability"
BEFORE UPDATE OR DELETE ON "public"."quality_inspection_dispositions"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_disposition_immutability"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_phase_sequence_gate"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  phase_status text;
  phase_eligible numeric;
BEGIN
  IF NEW."status" IN ('IN_PROGRESS', 'COMPLETED')
     AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    SELECT "status"::text, "eligible_input_qty"
      INTO phase_status, phase_eligible
      FROM "public"."qc_production_phases"
     WHERE "id" = NEW."phase_id";

    IF phase_status IN ('LOCKED', 'AWAITING_QC', 'QC_FAILED') OR COALESCE(phase_eligible, 0) <= 0 THEN
      RAISE EXCEPTION 'Production phase % is blocked by Quality Control gate (status=%, eligible_input_qty=%).',
        NEW."phase_id", phase_status, phase_eligible
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_phase_sequence_gate" ON "public"."qc_production_stage_logs";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_phase_sequence_gate"
BEFORE INSERT OR UPDATE ON "public"."qc_production_stage_logs"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_phase_sequence_gate"();
