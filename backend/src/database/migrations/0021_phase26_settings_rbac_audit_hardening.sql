-- Phase 26: System Settings, Roles & Audit Ledger Hardening
-- Enforce database-level append-only immutability on audit_logs and security_events.

CREATE OR REPLACE FUNCTION public.fn_guard_audit_logs_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be altered (operation: %)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
--> statement-breakpoint
CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_audit_logs_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.fn_guard_security_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'security_events is append-only and cannot be altered (operation: %)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_security_events_append_only ON public.security_events;
--> statement-breakpoint
CREATE TRIGGER trg_security_events_append_only
BEFORE UPDATE OR DELETE ON public.security_events
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_security_events_append_only();
