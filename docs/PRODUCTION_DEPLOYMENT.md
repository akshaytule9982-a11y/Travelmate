# TravelMate Production Deployment & Readiness Checklist

## 1. Verify Readiness Endpoint
- `GET /api/health` returns lightweight liveness + honest `productionReady` boolean (`false` when running on local-file credentials or per-instance memory rate limiting).
- `GET /api/ready` returns HTTP `200` when production requirements pass and HTTP `503` when blockers exist.
- `GET /api/ready?probe=true` (rate-limited) actively probes Redis (`PING`) and Postgres (`username_credentials?select=uid&limit=0`) without exposing secrets or user data.

## 2. Configure Distributed Rate Limiting (Required for Multi-Instance Production)
Provision an HTTPS Redis REST endpoint (e.g., Upstash Redis) and set server-side env vars:
```bash
RATE_LIMIT_REDIS_URL="https://<your-upstash-endpoint>"
RATE_LIMIT_REDIS_TOKEN="<server-only-token>"
```
Without these variables, TravelMate uses per-instance memory limits and `/api/ready` reports `not_ready` in production mode.

## 3. Configure Durable Credential Storage (Choose One)

### Option A — Postgres / Supabase (Recommended)
1. Apply both idempotent migrations in order against your Postgres/Supabase database:
   - `supabase/migrations/20261221_username_credentials.sql`
   - `supabase/migrations/20261221_moderation_reports_audit.sql`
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

## 4. Recommended Server-Side Security Env Vars
```bash
NODE_ENV="production"
REQUIRE_PRODUCTION_READINESS="true"
GEMINI_API_KEY="<server-only-gemini-key>"
TRUST_PROXY_HOPS="1"
MAX_LIVE_SESSION_DURATION_MS="900000"
# Set "true" if you want to disable guest AI quotas completely:
REQUIRE_AUTH_FOR_AI="false"
```

## 5. Run Repeatable Verification (Local or CI)
```bash
npm run test:rules:lint
firebase emulators:exec --only firestore --project demo-travelmate "npm run test:rules:emulator"
npm run test:security
npm run lint
npm run build
```
GitHub Actions runs this full pipeline automatically via `.github/workflows/security-verification.yml` with zero production secrets.
