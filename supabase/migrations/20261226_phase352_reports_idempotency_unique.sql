-- Phase 3.5.2: PostgreSQL / PostgREST ON CONFLICT Compatibility Fix
-- Execution order (apply AFTER these migrations):
--   1. 20261221_username_credentials.sql
--   2. 20261221_moderation_reports_audit.sql
--   3. 20261223_phase31_reporting_outbox.sql
--   4. 20261223_phase32_admin_moderation.sql
--   5. 20261224_phase33_enforcement_lifecycle.sql
--   6. 20261226_phase352_reports_idempotency_unique.sql  <-- this file
--
-- Rationale:
--   server/reporting.ts submits reports to PostgREST with:
--     POST /rest/v1/moderation_reports?on_conflict=idempotency_key
--     Prefer: resolution=ignore-duplicates,return=representation
--   Phase 3.1 created a PARTIAL unique index (WHERE idempotency_key IS NOT NULL).
--   PostgreSQL rejects ON CONFLICT (idempotency_key) against a partial unique index
--   with SQLSTATE 42P10. A non-partial UNIQUE constraint on (idempotency_key) allows
--   PostgREST conflict inference AND natively permits multiple NULL values in PostgreSQL.
--
-- Note on moderation_user_actions.idempotency_key:
--   server/adminModeration.ts inserts into moderation_user_actions WITHOUT ?on_conflict=
--   and handles duplicate-key violations via HTTP 409. Its existing partial unique index
--   (idx_moderation_user_actions_idempotency) is therefore left unchanged.
--
-- Safety guarantees:
--   - Additive and idempotent; never deletes, truncates, or modifies any rows.
--   - Fails explicitly BEFORE creating the constraint if duplicate non-null keys exist.
--   - Re-asserts RLS and zero anon/authenticated privileges on public.moderation_reports.

do $$
declare
  dup_group_count bigint;
  has_non_partial_unique boolean;
begin
  -- 1. Check whether a non-partial unique constraint or unique index already exists
  --    solely on public.moderation_reports(idempotency_key).
  select exists (
    select 1
    from pg_index i
    join pg_class tbl on tbl.oid = i.indrelid
    join pg_namespace ns on ns.oid = tbl.relnamespace
    join pg_attribute att on att.attrelid = tbl.oid and att.attnum = i.indkey[0]
    where ns.nspname = 'public'
      and tbl.relname = 'moderation_reports'
      and i.indisunique = true
      and i.indpred is null
      and array_length(i.indkey, 1) = 1
      and att.attname = 'idempotency_key'
  ) into has_non_partial_unique;

  if not has_non_partial_unique then
    -- 2. Abort clearly if duplicate non-null idempotency_key values exist.
    --    Never delete or silently rewrite conflicting report records.
    select count(*) into dup_group_count
    from (
      select idempotency_key
      from public.moderation_reports
      where idempotency_key is not null
      group by idempotency_key
      having count(*) > 1
    ) d;

    if dup_group_count > 0 then
      raise exception
        'Phase 3.5.2 aborted: found % duplicate non-null idempotency_key group(s) in public.moderation_reports. Resolve duplicates manually before re-running this migration; no rows were modified or deleted.',
        dup_group_count;
    end if;

    -- 3. Add non-partial UNIQUE constraint (allows multiple NULLs in PostgreSQL).
    if not exists (
      select 1
      from pg_constraint
      where conname = 'moderation_reports_idempotency_key_key'
        and conrelid = 'public.moderation_reports'::regclass
    ) then
      alter table public.moderation_reports
        add constraint moderation_reports_idempotency_key_key
        unique (idempotency_key);
    end if;
  end if;

  -- 4. Drop the now-redundant partial index only after verifying the non-partial
  --    unique index/constraint is present.
  if exists (
    select 1
    from pg_index i
    join pg_class tbl on tbl.oid = i.indrelid
    join pg_namespace ns on ns.oid = tbl.relnamespace
    join pg_attribute att on att.attrelid = tbl.oid and att.attnum = i.indkey[0]
    where ns.nspname = 'public'
      and tbl.relname = 'moderation_reports'
      and i.indisunique = true
      and i.indpred is null
      and array_length(i.indkey, 1) = 1
      and att.attname = 'idempotency_key'
  ) then
    drop index if exists public.idx_moderation_reports_idempotency_key;
  end if;
end $$;

-- Re-verify strict RLS and zero client grants remain active.
alter table public.moderation_reports enable row level security;
revoke all on table public.moderation_reports from anon, authenticated;
