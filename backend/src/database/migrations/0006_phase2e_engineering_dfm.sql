CREATE TYPE "public"."dfm_feasibility_outcome" AS ENUM('FEASIBLE', 'FEASIBLE_WITH_CONDITIONS', 'NOT_FEASIBLE');--> statement-breakpoint
CREATE TYPE "public"."dfm_observation_category" AS ENUM('TOLERANCE', 'MATERIAL', 'TOOLING', 'MACHINE_CAPABILITY', 'SURFACE_FINISH', 'CLARIFICATION', 'GENERAL');--> statement-breakpoint
CREATE TYPE "public"."dfm_observation_resolution_status" AS ENUM('OPEN', 'ADDRESSED', 'WAIVED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."dfm_observation_severity" AS ENUM('INFO', 'MINOR', 'MAJOR', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."dfm_review_status" AS ENUM('DRAFT', 'IN_REVIEW', 'CLARIFICATION_REQUIRED', 'SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED');--> statement-breakpoint
CREATE TYPE "public"."dfm_risk_level" AS ENUM('LOW', 'MEDIUM', 'HIGH');--> statement-breakpoint
CREATE TYPE "public"."drawing_revision_status" AS ENUM('ACTIVE', 'SUPERSEDED', 'VOIDED');--> statement-breakpoint
CREATE TYPE "public"."drawing_type" AS ENUM('2D_PDF', '2D_CAD', '3D_STEP', 'SPEC_SHEET', 'OTHER');--> statement-breakpoint
CREATE TABLE "dfm_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dfm_review_id" uuid NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"drawing_revision_id" uuid,
	"category" "dfm_observation_category" NOT NULL,
	"severity" "dfm_observation_severity" DEFAULT 'MINOR' NOT NULL,
	"title" varchar(200) NOT NULL,
	"description" text NOT NULL,
	"requires_customer_clarification" boolean DEFAULT false NOT NULL,
	"resolution_status" "dfm_observation_resolution_status" DEFAULT 'OPEN' NOT NULL,
	"resolution_notes" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dfm_observations_resolution_chk" CHECK ((("dfm_observations"."resolution_status" = 'OPEN' AND "dfm_observations"."resolved_at" IS NULL AND "dfm_observations"."resolved_by" IS NULL) OR ("dfm_observations"."resolution_status" IN ('ADDRESSED', 'WAIVED', 'CLOSED') AND "dfm_observations"."resolved_at" IS NOT NULL))),
	CONSTRAINT "dfm_observations_waive_notes_chk" CHECK ("dfm_observations"."resolution_status" <> 'WAIVED' OR ("dfm_observations"."resolution_notes" IS NOT NULL AND char_length(btrim("dfm_observations"."resolution_notes")) > 0))
);
--> statement-breakpoint
CREATE TABLE "dfm_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dfm_number" varchar(64) NOT NULL,
	"rfq_id" uuid NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"review_cycle_number" integer NOT NULL,
	"target_revision_id" uuid,
	"no_drawing_waiver_reason" text,
	"supersedes_review_id" uuid,
	"status" "dfm_review_status" DEFAULT 'DRAFT' NOT NULL,
	"assigned_engineer_id" uuid,
	"feasibility_outcome" "dfm_feasibility_outcome",
	"recommended_material" varchar(200),
	"material_hardness" varchar(120),
	"material_thickness_mm" numeric(10, 3),
	"material_width_mm" numeric(10, 3),
	"surface_treatment" varchar(200),
	"recommended_process" varchar(200),
	"recommended_tooling_type" varchar(120),
	"estimated_press_tonnage" numeric(10, 2),
	"machine_class" varchar(120),
	"machine_capacity_notes" text,
	"bed_size_requirement_mm" varchar(120),
	"shut_height_mm" numeric(10, 2),
	"edm_required" boolean DEFAULT false NOT NULL,
	"wire_cut_required" boolean DEFAULT false NOT NULL,
	"vmc_required" boolean DEFAULT false NOT NULL,
	"other_capability_notes" text,
	"cavity_count" integer,
	"surface_finish" varchar(120),
	"tolerance_class" varchar(120),
	"cycle_time_estimate_sec" numeric(10, 2),
	"subcontracting_required" boolean DEFAULT false NOT NULL,
	"risk_level" "dfm_risk_level",
	"engineering_summary" text,
	"conditions_summary" text,
	"technical_notes" text,
	"supplemental_attributes" jsonb,
	"clarification_reason" text,
	"rejection_reason" text,
	"cancellation_reason" text,
	"submitted_at" timestamp with time zone,
	"submitted_by" uuid,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dfm_reviews_dfm_number_uq" UNIQUE("dfm_number"),
	CONSTRAINT "dfm_reviews_id_item_uq" UNIQUE("id","rfq_item_id"),
	CONSTRAINT "dfm_reviews_item_cycle_uq" UNIQUE("rfq_item_id","review_cycle_number"),
	CONSTRAINT "dfm_reviews_cycle_pos_chk" CHECK ("dfm_reviews"."review_cycle_number" >= 1),
	CONSTRAINT "dfm_reviews_no_self_supersede_chk" CHECK ("dfm_reviews"."supersedes_review_id" IS NULL OR "dfm_reviews"."supersedes_review_id" <> "dfm_reviews"."id"),
	CONSTRAINT "dfm_reviews_positive_metrics_chk" CHECK (("dfm_reviews"."material_thickness_mm" IS NULL OR "dfm_reviews"."material_thickness_mm" > 0) AND ("dfm_reviews"."material_width_mm" IS NULL OR "dfm_reviews"."material_width_mm" > 0) AND ("dfm_reviews"."estimated_press_tonnage" IS NULL OR "dfm_reviews"."estimated_press_tonnage" > 0) AND ("dfm_reviews"."shut_height_mm" IS NULL OR "dfm_reviews"."shut_height_mm" > 0) AND ("dfm_reviews"."cavity_count" IS NULL OR "dfm_reviews"."cavity_count" >= 1) AND ("dfm_reviews"."cycle_time_estimate_sec" IS NULL OR "dfm_reviews"."cycle_time_estimate_sec" > 0)),
	CONSTRAINT "dfm_reviews_approval_consistency_chk" CHECK ((("dfm_reviews"."status" IN ('APPROVED', 'SUPERSEDED') AND "dfm_reviews"."approved_at" IS NOT NULL AND "dfm_reviews"."approved_by" IS NOT NULL AND "dfm_reviews"."feasibility_outcome" IN ('FEASIBLE', 'FEASIBLE_WITH_CONDITIONS')) OR ("dfm_reviews"."status" NOT IN ('APPROVED', 'SUPERSEDED') AND "dfm_reviews"."approved_at" IS NULL AND "dfm_reviews"."approved_by" IS NULL))),
	CONSTRAINT "dfm_reviews_rejection_reason_chk" CHECK ("dfm_reviews"."status" <> 'REJECTED' OR ("dfm_reviews"."rejection_reason" IS NOT NULL AND char_length(btrim("dfm_reviews"."rejection_reason")) > 0)),
	CONSTRAINT "dfm_reviews_submission_consistency_chk" CHECK ((("dfm_reviews"."status" IN ('SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED') AND "dfm_reviews"."submitted_at" IS NOT NULL AND "dfm_reviews"."submitted_by" IS NOT NULL AND "dfm_reviews"."feasibility_outcome" IS NOT NULL AND ("dfm_reviews"."target_revision_id" IS NOT NULL OR ("dfm_reviews"."no_drawing_waiver_reason" IS NOT NULL AND char_length(btrim("dfm_reviews"."no_drawing_waiver_reason")) > 0))) OR ("dfm_reviews"."status" NOT IN ('SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED'))))
);
--> statement-breakpoint
CREATE TABLE "engineering_drawing_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"series_key" varchar(80) NOT NULL,
	"drawing_type" "drawing_type" NOT NULL,
	"revision_code" varchar(32) NOT NULL,
	"revision_number" integer NOT NULL,
	"status" "drawing_revision_status" DEFAULT 'ACTIVE' NOT NULL,
	"superseded_by_revision_id" uuid,
	"change_summary" text,
	"is_customer_supplied" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eng_draw_rev_id_item_uq" UNIQUE("id","rfq_item_id"),
	CONSTRAINT "eng_draw_rev_document_uq" UNIQUE("document_id"),
	CONSTRAINT "eng_draw_rev_series_num_uq" UNIQUE("rfq_item_id","series_key","revision_number"),
	CONSTRAINT "eng_draw_rev_series_code_uq" UNIQUE("rfq_item_id","series_key","revision_code"),
	CONSTRAINT "eng_draw_rev_num_pos_chk" CHECK ("engineering_drawing_revisions"."revision_number" >= 1),
	CONSTRAINT "eng_draw_rev_series_nonempty_chk" CHECK (char_length(btrim("engineering_drawing_revisions"."series_key")) > 0),
	CONSTRAINT "eng_draw_rev_code_nonempty_chk" CHECK (char_length(btrim("engineering_drawing_revisions"."revision_code")) > 0),
	CONSTRAINT "eng_draw_rev_no_self_supersede_chk" CHECK ("engineering_drawing_revisions"."superseded_by_revision_id" IS NULL OR "engineering_drawing_revisions"."superseded_by_revision_id" <> "engineering_drawing_revisions"."id"),
	CONSTRAINT "eng_draw_rev_supersession_consistency_chk" CHECK ((("engineering_drawing_revisions"."status" = 'SUPERSEDED' AND "engineering_drawing_revisions"."superseded_by_revision_id" IS NOT NULL) OR ("engineering_drawing_revisions"."status" IN ('ACTIVE', 'VOIDED') AND "engineering_drawing_revisions"."superseded_by_revision_id" IS NULL)))
);
--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_id_rfq_uq" UNIQUE("id","rfq_id");--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_review_item_fk" FOREIGN KEY ("dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_observations" ADD CONSTRAINT "dfm_observations_revision_item_fk" FOREIGN KEY ("drawing_revision_id","rfq_item_id") REFERENCES "public"."engineering_drawing_revisions"("id","rfq_item_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_assigned_engineer_id_users_id_fk" FOREIGN KEY ("assigned_engineer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_rfq_item_fk" FOREIGN KEY ("rfq_item_id","rfq_id") REFERENCES "public"."rfq_items"("id","rfq_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_target_revision_fk" FOREIGN KEY ("target_revision_id","rfq_item_id") REFERENCES "public"."engineering_drawing_revisions"("id","rfq_item_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "dfm_reviews" ADD CONSTRAINT "dfm_reviews_supersedes_fk" FOREIGN KEY ("supersedes_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "engineering_drawing_revisions" ADD CONSTRAINT "engineering_drawing_revisions_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "engineering_drawing_revisions" ADD CONSTRAINT "engineering_drawing_revisions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "engineering_drawing_revisions" ADD CONSTRAINT "engineering_drawing_revisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "engineering_drawing_revisions" ADD CONSTRAINT "engineering_drawing_revisions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "engineering_drawing_revisions" ADD CONSTRAINT "eng_draw_rev_superseded_by_fk" FOREIGN KEY ("superseded_by_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "dfm_observations_review_idx" ON "dfm_observations" USING btree ("dfm_review_id");--> statement-breakpoint
CREATE INDEX "dfm_observations_item_idx" ON "dfm_observations" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE INDEX "dfm_observations_revision_idx" ON "dfm_observations" USING btree ("drawing_revision_id");--> statement-breakpoint
CREATE INDEX "dfm_observations_status_idx" ON "dfm_observations" USING btree ("resolution_status");--> statement-breakpoint
CREATE INDEX "dfm_observations_severity_idx" ON "dfm_observations" USING btree ("severity");--> statement-breakpoint
CREATE UNIQUE INDEX "dfm_reviews_active_item_uq" ON "dfm_reviews" USING btree ("rfq_item_id") WHERE "dfm_reviews"."status" NOT IN ('APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED');--> statement-breakpoint
CREATE INDEX "dfm_reviews_rfq_id_idx" ON "dfm_reviews" USING btree ("rfq_id");--> statement-breakpoint
CREATE INDEX "dfm_reviews_rfq_item_id_idx" ON "dfm_reviews" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE INDEX "dfm_reviews_status_idx" ON "dfm_reviews" USING btree ("status");--> statement-breakpoint
CREATE INDEX "dfm_reviews_assignee_idx" ON "dfm_reviews" USING btree ("assigned_engineer_id");--> statement-breakpoint
CREATE INDEX "dfm_reviews_risk_level_idx" ON "dfm_reviews" USING btree ("risk_level");--> statement-breakpoint
CREATE INDEX "dfm_reviews_created_at_idx" ON "dfm_reviews" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "eng_draw_rev_active_series_uq" ON "engineering_drawing_revisions" USING btree ("rfq_item_id","series_key") WHERE "engineering_drawing_revisions"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "eng_draw_rev_rfq_item_idx" ON "engineering_drawing_revisions" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE INDEX "eng_draw_rev_series_idx" ON "engineering_drawing_revisions" USING btree ("rfq_item_id","series_key");--> statement-breakpoint
CREATE INDEX "eng_draw_rev_status_idx" ON "engineering_drawing_revisions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "eng_draw_rev_type_idx" ON "engineering_drawing_revisions" USING btree ("drawing_type");