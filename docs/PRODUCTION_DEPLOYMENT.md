# TravelMate Production Deployment & Readiness Checklist

## 1. Verify Readiness Endpoint
- `GET /api/health` returns lightweight liveness + `{ status, name, serverGemini }` (no internal topology or config details).
- `GET /api/ready` returns minimal `{ status, productionMode, ready }` to public callers with accurate HTTP `200`/`503` semantics.
- `GET /api/ready?probe=true` (protected by constant-time `READINESS_ADMIN_TOKEN`, rate-limited) actively probes Redis REST (`PING` + read/write/delete) and Postgres (`username_credentials?select=uid&limit=0` plus `moderation_reports`, `moderation_moderators`, `moderation_user_actions` including `enforcement_status`, and `moderation_audit_log`) without exposing secrets or user data.

## 2. Configure Distributed Rate Limiting (Required for Multi-Instance Production)
Provision an HTTPS Redis REST endpoint (e.g., Upstash Redis) and set server-side env vars:
```bash
RATE_LIMIT_REDIS_URL="https://<your-upstash-endpoint>"
RATE_LIMIT_REDIS_TOKEN="<server-only-token>"
```
Without these variables, TravelMate uses per-instance memory limits and `/api/ready` reports `not_ready` in production mode.

## 3. Configure Durable Credential Storage (Choose One)

### Option A — Postgres / Supabase (Recommended)
1. Apply all idempotent migrations in order against your Postgres/Supabase database:
   - `supabase/migrations/20261221_username_credentials.sql`
   - `supabase/migrations/20261221_moderation_reports_audit.sql`
   - `supabase/migrations/20261223_phase31_reporting_outbox.sql`
   - `supabase/migrations/20261223_phase32_admin_moderation.sql`
   - `supabase/migrations/20261224_phase33_enforcement_lifecycle.sql`
   - `supabase/migrations/20261226_phase352_reports_idempotency_unique.sql` *(required non-partial unique constraint for PostgREST `?on_conflict=idempotency_key`)*
2. Set server-side env vars (never use `VITE_*` prefixes):
   ```bash
   CREDENTIALS_STORE_URL="https://<your-project>.supabase.co"
   CREDENTIALS_SERVICE_KEY="<service-role-key>"
   ```
3. Run `GET /api/ready?probe=true` to confirm `migrationApplied: true`.

### Option B — Redis REST
Set:
```bash
CREDENTIALS_REDIS_URL="https://<your-upstash-endpoint>"
CREDENTIALS_REDIS_TOKEN="<server-only-token>"
```
(If omitted, TravelMate automatically reuses `RATE_LIMIT_REDIS_URL`/`RATE_LIMIT_REDIS_TOKEN` when configured.)

### Migrating Existing Local Accounts (Non-Destructive)
If `.data/username-credentials.json` contains existing accounts, call `migrateFileCredentialsToStore(targetStore)` from a one-time server script before switching traffic. Existing accounts and both legacy and versioned `scrypt` hashes are preserved; legacy hashes transparently upgrade on each user's next login.

## 4. Recommended Server-Side Security & Moderation Env Vars
```bash
NODE_ENV="production"
REQUIRE_PRODUCTION_READINESS="true"
GEMINI_API_KEY="<server-only-gemini-key>"
READINESS_ADMIN_TOKEN="<high-entropy-server-ops-token>"
TRUST_PROXY_HOPS="1"
MAX_LIVE_SESSION_DURATION_MS="900000"
RATE_LIMIT_REPORTS_PER_HOUR="10"
RATE_LIMIT_REPORTS_PER_DAY="30"
# Initial senior moderator bootstrap (empty by default; no hardcoded admin):
MODERATION_BOOTSTRAP_UIDS=""
MODERATION_BOOTSTRAP_EMAILS=""
# Set "true" only after configuring IAM/ADC (or FIRESTORE_ADMIN_ACCESS_TOKEN) on a billed project:
ENABLE_FIRESTORE_CONTENT_ENFORCEMENT=""
# Set "true" if you want to disable guest AI quotas completely:
REQUIRE_AUTH_FOR_AI="false"
```

### Phase 3.1 / 3.2 / 3.3 Reporting Durability, Admin Dashboard & Content Enforcement (`/admin/moderation`)
- When `CREDENTIALS_STORE_URL`/`CREDENTIALS_SERVICE_KEY` (or `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`) are configured and migrations `20261223_phase31_reporting_outbox.sql`, `20261223_phase32_admin_moderation.sql`, and `20261224_phase33_enforcement_lifecycle.sql` are applied, `POST /api/reports` ingests directly into `public.moderation_reports` and `/admin/moderation` operates on live PostgreSQL data.
- In production (`NODE_ENV="production"` or `REQUIRE_PRODUCTION_READINESS="true"`), `POST /api/reports` fails closed with HTTP `503` (`Retry-After: 30`, `retryable: true`) if PostgreSQL is unconfigured or unavailable — it does **not** fall back to ephemeral `.data/moderation-report-outbox.json`.
- In local development only, unconfigured SQL falls back to `.data/moderation-report-outbox.json` (`0600`) and returns `202` (`durable: false`). Trigger `POST /api/admin/reports/reconcile` with `Authorization: Bearer $READINESS_ADMIN_TOKEN` to drain dev outbox entries after connecting SQL.
- To onboard the first moderator without database seeding, set `MODERATION_BOOTSTRAP_UIDS` or `MODERATION_BOOTSTRAP_EMAILS` (verified email required), sign in at `/admin/moderation`, add durable moderators in `moderation_moderators`, then clear the bootstrap env vars. DB revocation overrides bootstrap allowlists immediately.
- Content removal (`remove_content`) defaults safely to `enforcement_status: 'pending'` (`IAM_UNAVAILABLE`) unless `ENABLE_FIRESTORE_CONTENT_ENFORCEMENT="true"` and runtime ADC/IAM permissions are available. Private `message` bodies are never retrieved or auto-deleted.

## 5. Dependency Security Status (Phase 3.4 Verified)
All Phase 3.3 `bun audit` advisories have been resolved in `package.json`, `bun.lock`, and `node_modules` with zero remaining findings (`bun audit --json` → `{}`):
- `vite`: `8.4.6` (`>=8.3.7`)
- `body-parser`: `1.20.9` (`>=1.20.9`)
- `ws`: `8.23.2` single deduplicated copy (nested `@google/genai` `ws@8.22.0` eliminated)
- `dompurify`: `3.5.2` (`>=3.5.0`)
- `es-toolkit`: `1.54.0` (`>=1.53.1`)

## 6. Run Repeatable Verification (Local or CI)
```bash
bun install --frozen-lockfile
bun audit --audit-level=high
npm run test:rules:lint
firebase emulators:exec --only firestore --project demo-travelmate "npm run test:rules:emulator"
npm run test:security
npm run lint
npm run build
```
GitHub Actions runs this full pipeline automatically via `.github/workflows/security-verification.yml` with zero production secrets.

### Manual GitHub Repository Connection Steps (if no remote is attached)
1. Initialize git if needed: `git init -b main`
2. Add your remote repository: `git remote add origin https://github.com/<org>/<repo>.git`
3. Verify no `.env` or secret files are tracked, then commit and push: `git add . && git commit -m "Phase 3.4 production hardening" && git push -u origin main`
4. Open the repository's **Actions** tab and confirm **TravelMate Security Verification** executes Node 22, Bun frozen-lockfile install + audit, Java 21 Firestore Emulator tests, backend security tests, TypeScript check, and Vite build.
