-- Phase 3.1: Trust, Safety & Reporting Infrastructure
-- Additive, idempotent migration extending moderation_reports and moderation_audit_log
-- while preserving all existing rows, RLS isolation, and append-only audit immutability.

-- 1. Extend reason check constraint to cover the 10 standardized categories + legacy aliases.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'moderation_reports_reason_check'
      and conrelid = 'public.moderation_reports'::regclass
  ) then
    alter table public.moderation_reports drop constraint moderation_reports_reason_check;
  end if;
end $$;

alter table public.moderation_reports
  add constraint moderation_reports_reason_check
  check (reason in (
    'harassment',
    'hate_discrimination',
    'sexual_inappropriate',
    'scam_fraud',
    'spam',
    'impersonation',
    'dangerous_travel_info',
    'threats_violence',
    'privacy_violation',
    'other',
    -- Legacy aliases preserved for backward compatibility
    'inappropriate',
    'scam'
  ));

-- 2. Extend context_type check constraint to support comment reporting.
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
  check (context_type in ('user', 'post', 'reel', 'comment', 'message', 'call'));

-- 3. Extend review_status check constraint to include 'pending' and default new rows to 'pending'.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'moderation_reports_review_status_check'
      and conrelid = 'public.moderation_reports'::regclass
  ) then
    alter table public.moderation_reports drop constraint moderation_reports_review_status_check;
  end if;
end $$;

alter table public.moderation_reports
  add constraint moderation_reports_review_status_check
  check (review_status in ('pending', 'open', 'in_review', 'actioned', 'dismissed', 'escalated'));

alter table public.moderation_reports
  alter column review_status set default 'pending';

-- 4. Add Phase 3.1 metadata columns (additive, nullable where legacy rows lack values).
alter table public.moderation_reports
  add column if not exists target_id text,
  add column if not exists case_ref text,
  add column if not exists evidence_ref text,
  add column if not exists idempotency_key text,
  add column if not exists duplicate_of_report_id text references public.moderation_reports(report_id) on delete set null,
  add column if not exists suspicious_flag boolean not null default false,
  add column if not exists suspicious_reason text,
  add column if not exists ingested_at timestamptz not null default now();

create unique index if not exists idx_moderation_reports_idempotency_key
  on public.moderation_reports (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_moderation_reports_case_ref
  on public.moderation_reports (case_ref)
  where case_ref is not null;

create index if not exists idx_moderation_reports_target
  on public.moderation_reports (context_type, target_id, created_at desc);

create index if not exists idx_moderation_reports_suspicious
  on public.moderation_reports (suspicious_flag, created_at desc)
  where suspicious_flag = true;

-- 5. Extend moderation_audit_log actions to capture ingestion, duplicate linking, and suspicious flags.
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
    'status_changed',
    'warned_user',
    'suspended_user',
    'removed_content',
    'dismissed_abusive',
    'escalated'
  ));

-- 6. Server-only retryable outbox / reconciliation ledger for tracking ingestion retries.
create table if not exists public.moderation_report_outbox (
  report_id text primary key,
  idempotency_key text not null unique,
  payload jsonb not null,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  status text not null default 'pending' check (status in ('pending', 'retrying', 'ingested', 'failed')),
  next_retry_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_moderation_report_outbox_due
  on public.moderation_report_outbox (status, next_retry_at asc)
  where status in ('pending', 'retrying');

alter table public.moderation_report_outbox enable row level security;
revoke all on table public.moderation_report_outbox from anon, authenticated;

-- Re-verify strict privileges & RLS remain active on moderation tables.
alter table public.moderation_reports enable row level security;
alter table public.moderation_audit_log enable row level security;
revoke all on table public.moderation_reports from anon, authenticated;
revoke all on table public.moderation_audit_log from anon, authenticated;
