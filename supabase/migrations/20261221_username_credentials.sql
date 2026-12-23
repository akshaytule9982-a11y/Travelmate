-- Durable username/password credential store for TravelMate backend (server-only via service role key).
-- Preserves existing records and supports both legacy and versioned scrypt password hashes.

create table if not exists public.username_credentials (
  uid text primary key,
  username text not null,
  username_lower text not null unique,
  email text not null,
  salt text not null,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_username_credentials_lower
  on public.username_credentials (username_lower);

-- Enable Row Level Security with NO public policies: only the server service-role key can read/write.
alter table public.username_credentials enable row level security;

revoke all on table public.username_credentials from anon, authenticated;
