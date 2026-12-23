-- Server-only moderation triage & immutable audit trail for TravelMate safety reports.
-- Ordinary users and client SDKs have NO access (RLS enabled with zero public policies).

create table if not exists public.moderation_reports (
  report_id text primary key,
  reporter_uid text not null,
  target_uid text not null,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'impersonation', 'scam', 'other')),
  context_type text not null check (context_type in ('user', 'message', 'call', 'post', 'reel')),
  context_id text,
  details text,
  review_status text not null default 'open' check (review_status in ('open', 'in_review', 'actioned', 'dismissed', 'escalated')),
  severity text not null default 'normal' check (severity in ('low', 'normal', 'high', 'critical')),
  assigned_admin_uid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_moderation_reports_status
  on public.moderation_reports (review_status, severity, created_at desc);

create index if not exists idx_moderation_reports_reporter
  on public.moderation_reports (reporter_uid, created_at desc);

create table if not exists public.moderation_audit_log (
  id bigserial primary key,
  report_id text not null references public.moderation_reports(report_id) on delete restrict,
  actor_uid text not null,
  action text not null check (action in ('triaged', 'status_changed', 'warned_user', 'suspended_user', 'removed_content', 'dismissed_abusive', 'escalated')),
  previous_status text,
  new_status text,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_moderation_audit_report
  on public.moderation_audit_log (report_id, created_at desc);

alter table public.moderation_reports enable row level security;
alter table public.moderation_audit_log enable row level security;

revoke all on table public.moderation_reports from anon, authenticated;
revoke all on table public.moderation_audit_log from anon, authenticated;

-- Enforce append-only immutability on moderation_audit_log even for privileged app roles.
create or replace function public.prevent_moderation_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'moderation_audit_log is append-only; % is not permitted', tg_op;
end;
$$;

drop trigger if exists trg_moderation_audit_immutable on public.moderation_audit_log;
create trigger trg_moderation_audit_immutable
  before update or delete on public.moderation_audit_log
  for each row execute function public.prevent_moderation_audit_mutation();
