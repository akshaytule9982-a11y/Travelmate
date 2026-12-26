-- Phase 3.3: Production Integration & Content Enforcement Lifecycle
-- Additive, idempotent migration extending existing moderation_reports,
-- moderation_user_actions, and moderation_audit_log tables.
-- Preserves all existing rows, RLS isolation, and append-only audit immutability.
-- Does NOT create duplicate tables, default admin accounts, or relax security rules.

-- 1. Extend moderation_reports.context_type to support 'story' alongside existing target types.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'moderation_reports_context_type_check'
      and conrelid = 'public.moderation_reports'::regclass
  ) then
    alter table public.moderation_reports drop constraint moderation_reports_context_type_check;
  end if;
end $$;

alter table public.moderation_reports
  add constraint moderation_reports_context_type_check
  check (context_type in ('user', 'post', 'reel', 'story', 'comment', 'message', 'call'));

-- 2. Extend moderation_user_actions.target_type to support 'story'.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'moderation_user_actions_target_type_check'
      and conrelid = 'public.moderation_user_actions'::regclass
  ) then
    alter table public.moderation_user_actions drop constraint moderation_user_actions_target_type_check;
  end if;
end $$;

alter table public.moderation_user_actions
  add constraint moderation_user_actions_target_type_check
  check (target_type in ('user', 'post', 'reel', 'story', 'comment', 'message', 'call'));

-- 3. Add durable enforcement lifecycle columns to moderation_user_actions.
--    Tracks exact execution state: requested -> pending | executed | failed.
alter table public.moderation_user_actions
  add column if not exists enforcement_status text not null default 'executed'
    check (enforcement_status in ('requested', 'pending', 'executed', 'failed')),
  add column if not exists upstream_path text,
  add column if not exists error_code text,
  add column if not exists error_message text,
  add column if not exists attempt_count integer not null default 1 check (attempt_count >= 0),
  add column if not exists executed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists idempotency_key text;

-- Prevent duplicate content-removal enforcement rows for the same report/target pair.
create unique index if not exists idx_moderation_user_actions_idempotency
  on public.moderation_user_actions (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_moderation_user_actions_enforcement_status
  on public.moderation_user_actions (action_type, enforcement_status, updated_at desc);

-- Backfill existing legacy content_removed rows truthfully to 'pending' (Phase 3.2 recorded
-- ledger entries without executing upstream deletion). Safe and idempotent on re-run.
update public.moderation_user_actions
set enforcement_status = 'pending',
    error_code = coalesce(error_code, 'IAM_UNAVAILABLE'),
    error_message = coalesce(error_message, 'Recorded prior to Phase 3.3 upstream enforcement executor.')
where action_type = 'content_removed'
  and enforcement_status = 'executed'
  and upstream_path is null
  and executed_at is null;

-- 4. Extend moderation_audit_log.action check constraint for enforcement lifecycle events.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'moderation_audit_log_action_check'
      and conrelid = 'public.moderation_audit_log'::regclass
  ) then
    alter table public.moderation_audit_log drop constraint moderation_audit_log_action_check;
  end if;
end $$;

alter table public.moderation_audit_log
  add constraint moderation_audit_log_action_check
  check (action in (
    'ingested',
    'duplicate_linked',
    'flagged_suspicious',
    'triaged',
    'assigned',
    'status_changed',
    'resolved',
    'rejected',
    'evidence_accessed',
    'warned_user',
    'account_restricted_temp',
    'suspended_user',
    'removed_content',
    'enforcement_requested',
    'enforcement_pending_iam',
    'enforcement_executed',
    'enforcement_failed',
    'dismissed_abusive',
    'escalated',
    'moderator_added',
    'moderator_role_changed',
    'moderator_removed'
  ));

-- 5. Re-assert strict RLS, zero client grants, and immutable audit trigger.
alter table public.moderation_reports enable row level security;
alter table public.moderation_audit_log enable row level security;
alter table public.moderation_report_outbox enable row level security;
alter table public.moderation_moderators enable row level security;
alter table public.moderation_user_actions enable row level security;

revoke all on table public.moderation_reports from anon, authenticated;
revoke all on table public.moderation_audit_log from anon, authenticated;
revoke all on table public.moderation_report_outbox from anon, authenticated;
revoke all on table public.moderation_moderators from anon, authenticated;
revoke all on table public.moderation_user_actions from anon, authenticated;

drop trigger if exists trg_moderation_audit_immutable on public.moderation_audit_log;
create trigger trg_moderation_audit_immutable
  before update or delete on public.moderation_audit_log
  for each row execute function public.prevent_moderation_audit_mutation();
