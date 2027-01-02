-- Ephemeral CI PostgreSQL 16 post-migration explicit grants & revokes (Phase 3.5.15).
-- Apply ONLY AFTER all 6 approved TravelMate migrations have been applied.
-- NEVER run this script against a Supabase project or production database.

-- Explicit table privileges for service_role ONLY (no implicit default grants).
grant select, insert, update, delete on table public.username_credentials to service_role;
grant select, insert, update, delete on table public.moderation_reports to service_role;
grant select, insert, update, delete on table public.moderation_audit_log to service_role;
grant select, insert, update, delete on table public.moderation_report_outbox to service_role;
grant select, insert, update, delete on table public.moderation_moderators to service_role;
grant select, insert, update, delete on table public.moderation_user_actions to service_role;
-- Note: UPDATE and DELETE on public.moderation_audit_log remain strictly blocked
-- by trigger trg_moderation_audit_immutable.

-- Explicit sequence privilege for bigserial primary key moderation_audit_log.id.
grant usage, select on sequence public.moderation_audit_log_id_seq to service_role;

-- Explicitly revoke all table and sequence access from public, anon, authenticated,
-- and authenticator (PostgREST must assume a JWT role rather than reading directly).
revoke all on table
  public.username_credentials,
  public.moderation_reports,
  public.moderation_audit_log,
  public.moderation_report_outbox,
  public.moderation_moderators,
  public.moderation_user_actions
from public, anon, authenticated, authenticator;

revoke all on sequence public.moderation_audit_log_id_seq
from public, anon, authenticated, authenticator;
