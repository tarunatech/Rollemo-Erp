ALTER TABLE "documents" ADD COLUMN "storage_provider" varchar(30) DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_deleted_by_users_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_storage_provider_chk" CHECK ("documents"."storage_provider" IN ('local', 's3'));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_deletion_consistency_chk" CHECK ((("documents"."is_active" = true AND "documents"."deleted_at" IS NULL AND "documents"."deleted_by" IS NULL) OR ("documents"."is_active" = false AND "documents"."deleted_at" IS NOT NULL)));