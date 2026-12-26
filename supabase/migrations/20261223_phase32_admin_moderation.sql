-- Phase 3.2: Secure Admin Moderation Dashboard
-- Additive, idempotent migration extending existing moderation_reports and moderation_audit_log.
-- Preserves all existing rows, RLS isolation, and append-only audit immutability.
-- Does NOT create any default admin account or duplicate reporting tables.

-- 1. Extend moderation_reports status check constraint to support resolved/rejected alongside legacy actioned/dismissed.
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
  check (review_status in ('pending', 'open', 'in_review', 'resolved', 'actioned', 'rejected', 'dismissed', 'escalated'));

-- 2. Add optimistic locking version, resolution metadata, and enforcement summary columns.
alter table public.moderation_reports
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists resolution_reason text,
  add column if not exists resolved_at timestamptz,
  add column if not exists enforcement_action text check (enforcement_action is null or enforcement_action in ('none', 'warning_issued', 'content_removed', 'temp_restricted'));

create index if not exists idx_moderation_reports_assigned
  on public.moderation_reports (assigned_admin_uid, review_status, created_at desc);

create index if not exists idx_moderation_reports_resolved_at
  on public.moderation_reports (resolved_at desc)
  where resolved_at is not null;

-- 3. Extend moderation_audit_log to cover moderator management, evidence access, assignment, and enforcement
--    in the same single append-only table.
alter table public.moderation_audit_log
  alter column report_id drop not null;

alter table public.moderation_audit_log
  add column if not exists event_scope text not null default 'report' check (event_scope in ('report', 'evidence', 'enforcement', 'moderator')),
  add column if not exists target_uid text,
  add column if not exists case_ref text;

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
    'dismissed_abusive',
    'escalated',
    'moderator_added',
    'moderator_role_changed',
    'moderator_removed'
  ));

create index if not exists idx_moderation_audit_created
  on public.moderation_audit_log (created_at desc);

create index if not exists idx_moderation_audit_actor
  on public.moderation_audit_log (actor_uid, created_at desc);

-- 4. Protected human moderator allowlist / RBAC roles table (zero client access).
create table if not exists public.moderation_moderators (
  uid text primary key,
  email text,
  display_name text,
  role text not null check (role in ('viewer', 'moderator', 'senior_moderator')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  added_by_uid text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_moderation_moderators_active
  on public.moderation_moderators (status, role);

alter table public.moderation_moderators enable row level security;
revoke all on table public.moderation_moderators from anon, authenticated;

-- 5. Enforcement actions ledger: warnings, content removals, and bounded temporary restrictions.
--    No permanent bans in Phase 3.2.
create table if not exists public.moderation_user_actions (
  action_id text primary key,
  report_id text references public.moderation_reports(report_id) on delete restrict,
  target_uid text not null,
  target_type text not null check (target_type in ('user', 'post', 'reel', 'comment', 'message', 'call')),
  target_id text not null,
  action_type text not null check (action_type in ('warning_issued', 'content_removed', 'temp_restricted')),
  reason text not null,
  actor_uid text not null,
  expires_at timestamptz,
  status text not null default 'active' check (status in ('active', 'expired', 'reversed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_moderation_user_actions_target
  on public.moderation_user_actions (target_uid, status, expires_at desc);

create index if not exists idx_moderation_user_actions_report
  on public.moderation_user_actions (report_id, created_at desc);

alter table public.moderation_user_actions enable row level security;
revoke all on table public.moderation_user_actions from anon, authenticated;

-- Re-verify strict RLS, revokes, and append-only audit immutability trigger remain active.
alter table public.moderation_reports enable row level security;
alter table public.moderation_audit_log enable row level security;
alter table public.moderation_report_outbox enable row level security;
revoke all on table public.moderation_reports from anon, authenticated;
revoke all on table public.moderation_audit_log from anon, authenticated;
revoke all on table public.moderation_report_outbox from anon, authenticated;

drop trigger if exists trg_moderation_audit_immutable on public.moderation_audit_log;
create trigger trg_moderation_audit_immutable
  before update or delete on public.moderation_audit_log
  for each row execute function public.prevent_moderation_audit_mutation();
