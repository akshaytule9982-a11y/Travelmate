# TravelMate Security Policy: Token Verification, Liker Privacy & Report Moderation

## 1. Token Verification Policy (`firestore.rules` vs Backend)

TravelMate intentionally maintains two identity tiers so existing email/password sign-up onboarding stays functional while sensitive backend endpoints remain strictly gated:

- **Firestore `isVerified()`** (`firestore.rules`):
  `request.auth != null && request.auth.token.firebase.sign_in_provider != 'anonymous'`
  Allows signed-in non-anonymous accounts (including newly registered password accounts awaiting email confirmation) to finish onboarding profile writes without breaking existing signup flows.
- **Backend `isVerifiedAccount()`** (`server/firebaseAuth.ts`):
  `!isAnonymous && (emailVerified || Boolean(phoneNumber) || signInProvider === 'google.com')`
  Enforces stronger identity verification on privileged server-side HTTP and WebSocket endpoints.

| Workflow | Firestore Rule / Endpoint | Required Identity Tier | Rationale |
| :--- | :--- | :--- | :--- |
| Account registration | Firebase Auth + `/users/{uid}` create + `/api/auth/register-credentials` | Non-anonymous (`isVerified()`) | Avoids deadlocking initial email/password onboarding before inbox click. |
| Email verification | Firebase Auth `sendEmailVerification` | Signed-in owner | Upgrades account to `email_verified: true`. |
| Profile editing | `/users/{uid}` update (`isOwner(uid)`) | Non-anonymous owner (`isVerified()`) | Strictly scoped to `request.auth.uid == userId`; PII stays in `/private/info`. |
| Public browsing | `/sharedFeed` (`audience == 'Public'`), `/travelerDirectory` | Non-anonymous (`isVerified()`) or public guest HTTP proxy quotas | Prevents unauthenticated scraping of Firestore; guest AI/proxy calls hit strict IP quotas. |
| AI itinerary generation | `/api/gemini/*`, `/api/travelai`, `/api/travel-ai` | Optional Bearer token; invalid/expired tokens return `401`. Strict guest IP cap (`10/min`) or auth user cap (`40/min`). Set `REQUIRE_AUTH_FOR_AI="true"` to mandate sign-in. | Preserves guest exploration while preventing quota abuse and key exposure. |
| Live Gemini Voice | `POST /api/live/ticket` + `/live` WebSocket | **Strict `isVerifiedAccount()`** + single-use 30s ticket + concurrency cap (`2`) + 15 min max session | Prevents unauthenticated cost exhaustion and token replay. |
| Sending messages | `/chats/{chatId}/messages` + `/ws/chat` | Firestore: `isVerified()` + participant + not blocked. WS `/ws/chat`: **Strict `isVerifiedAccount()`** + chat membership + not blocked. | Prevents spoofed senders, non-member snooping, and blocked-user bypass. |
| Initiating calls | `/calls/{callId}` + `/ws/chat` `call:*` | Firestore: `isVerified()` + existing chat member + not blocked. WS `/ws/chat`: **Strict `isVerifiedAccount()`** + call participation + not blocked. | Blocks unauthorized signaling, mid-call SDP tampering, and blocked callers. |
| Block cache flush | `POST /api/safety/invalidate-block` | **Strict `isVerifiedAccount()`** + rate limit | Ensures immediate reciprocal block enforcement without letting unverified callers flush server caches. |
| Posting public content | `/sharedFeed` create, `/stories` create | `isVerified()` + `exists(/users/$(request.auth.uid))` + owner UID match | Blocks ghost accounts and author spoofing while preserving onboarding. |

> **Known Limitation**: Server-side token revocation (`checkRevoked`) is **not** checked because Starter Tier projects do not expose `roles/firebaseauth.viewer` IAM. Short-lived ID tokens (`1h`), single-use `/live` tickets (`30s`), and max session lifetimes (`15m`) bound exposure until a billed Firebase project with Admin IAM is configured.

---

## 2. Liker Privacy Policy

Client code only reads/writes the caller's own receipt (`likes/${request.auth.uid}`) inside atomic transactions and displays aggregate `likesCount` from the parent document. Therefore, in `firestore.rules`:

- `sharedFeed/{itemId}/likes/{likeUid}`: `allow get` only when `likeUid == request.auth.uid`; `allow list: if false`.
- `sharedFeed/{itemId}/comments/{commentId}/likes/{likeUid}`: `allow get` only when `likeUid == request.auth.uid`; `allow list: if false`.

Result: No user (not even the post author) can enumerate who liked a post/comment or probe whether another user liked it, while `likesCount` and atomic like/unlike continue working unchanged.

---

## 3. Report Moderation Readiness & Escalation Runbook (Phase 3.1)

### Standardized Report Categories & Severity Defaults
All clients, backend APIs, Firestore rules, and Postgres migrations share a single category set (`src/lib/safetyConstants.ts`):

| Category ID | Label | Default Severity |
| :--- | :--- | :--- |
| `harassment` | Harassment or bullying | `high` |
| `hate_discrimination` | Hate or discrimination | `high` |
| `sexual_inappropriate` | Sexual or inappropriate content | `high` |
| `scam_fraud` | Scam or fraud | `high` |
| `spam` | Spam | `low` |
| `impersonation` | Fake identity or impersonation | `high` |
| `dangerous_travel_info` | Dangerous or misleading travel information | `normal` |
| `threats_violence` | Threats or violence | `critical` |
| `privacy_violation` | Privacy violation | `high` |
| `other` | Other | `normal` |

Legacy aliases (`inappropriate` → `sexual_inappropriate`, `scam` → `scam_fraud`) remain accepted for backward compatibility with existing rows and cached clients.

### Supported Targets & Entry Points
- **User profile** (`user`) — profile overflow menu (`Report user`)
- **Travel post** (`post`) — post overflow menu (`Report post`)
- **Reel** (`reel`) — reel overflow menu (`Report reel`)
- **Story** (`story`) — story reporting & enforcement target (`stories/{targetId}`, verified via `ownerUid`)
- **Comment** (`comment`) — comment action row (`Report`)
- **Private message** (`message`) — non-self message action (`Report message`), verified to confirm the reporter is an authorized chat participant (never auto-retrieved or auto-deleted by backend enforcement)

### Submission Flow, Integrity & Access Control
- **Primary path (`POST /api/reports`)**: requires a verified Firebase Bearer ID token (`requireVerifiedFirebaseAuth`). The server derives `reporterUid` solely from the verified token and rejects mismatched client-supplied `reporterUid` (`403`).
- Target existence, type, and exact owner match (`authorUid`/`authorId`, `ownerUid`, `senderUid`) are verified fail-closed via caller-scoped Firestore REST (zero Admin IAM required; missing owner fields are rejected). Private `/users/{uid}` and message bodies are **never** copied or logged; only a minimal structured `evidenceRef` pointer (e.g., `chat:{chatId}/msg:{messageId}`) is recorded.
- Server generates `reportId`, `caseRef` (`CASE-YYYYMMDD-XXXXXXXX`), `severity`, `createdAt`, `idempotencyKey`, and initial status `pending`.
- Post-insert audit write failures log a structured `report_audit_append_failed` warning instead of returning a misleading `503` after a durable report insert.
- **Direct Firestore `/reports/{reportId}`**: remains strictly **write-only** (`allow read, update, delete: if false`) with rules enforcing the 10 standardized categories (+ legacy aliases), `post`/`reel`/`story`/`comment`/`user`/`message`/`call` context types, `pending`/`open` initial status, constrained `evidenceRef`/`caseRef`/`severity`, no self-reporting, and no forged `reporterUid`.
- **Moderation queue & ops endpoints**: ordinary users receive `403` on `GET /api/reports`, `/api/reports/:reportId`, and all `/api/admin/reports/*` routes. Server-side ops endpoints (`GET /api/admin/reports`, `POST /api/admin/reports/:reportId/decision`, `POST /api/admin/reports/reconcile`) require constant-time `READINESS_ADMIN_TOKEN`.
- **Postgres schema (`20261221_moderation_reports_audit.sql` + `20261223_phase31_reporting_outbox.sql` + `20261223_phase32_admin_moderation.sql` + `20261224_phase33_enforcement_lifecycle.sql`)**: `moderation_reports`, `moderation_moderators`, `moderation_user_actions`, `moderation_audit_log`, and `moderation_report_outbox` have RLS enabled and zero `anon`/`authenticated` grants. `moderation_audit_log` enforces append-only immutability via trigger `trg_moderation_audit_immutable`.

### Outbox Failure Handling & Reconciliation
- When Postgres SQL is configured and reachable, `POST /api/reports` ingests idempotently on `idempotency_key` and appends an `'ingested'` audit record.
- When Postgres SQL is unconfigured or temporarily unavailable (5xx/timeout/network failure), the report is **durably queued** in the retryable outbox (`.data/moderation-report-outbox.json`, `0600` permissions, exponential backoff) and returns `202 Accepted` (`queued_outbox`) — reports are never silently discarded.
- Calling `POST /api/admin/reports/reconcile` (ops-token gated) drains due outbox records idempotently into Postgres once connectivity resumes.

### Review Lifecycle & Retention
`pending` (legacy: `open`) → `in_review` → (`actioned` | `dismissed` | `escalated`)

Every state change appends an immutable row to `moderation_audit_log` recording `report_id`, `actor_uid`, `action`, `previous_status`, `new_status`, optional `notes`, and server timestamp. Recommended retention: resolved `dismissed`/`low`-severity reports retained for 12 months; `actioned`/`escalated`/`critical` safety audit records retained per legal obligation while purging unnecessary free-text explanations on schedule.

### Abuse Prevention & Handling Abusive Reports
- Per-user rate limits: `RATE_LIMIT_REPORTS_PER_HOUR` (default `10/hour`) and `RATE_LIMIT_REPORTS_PER_DAY` (default `30/day`).
- Duplicate detection (same reporter + target + category within 24h) returns the existing `reportId`/`caseRef` idempotently.
- Suspicious repeat-report detection flags `suspicious_flag: true` (`high_volume_reporter` at ≥ 5 reports/hour or `repeated_same_target` at ≥ 3 reports against the same user in 24h) and appends a `flagged_suspicious` audit entry.
- **Never** auto-punish, suspend, or hide a user solely due to report volume or unverified reports.

### Serious User-Safety Incident Escalation
1. **Severity `critical`** (threats of violence, self-harm, CSAM, doxxing, active extortion): triage immediately (< 1 hour), escalate to designated safety owner, preserve immutable evidence in `moderation_audit_log`, apply temporary account restriction if confirmed, and comply with mandatory legal reporting obligations.
2. **Severity `high`** (targeted harassment, hate/discrimination, sexual/inappropriate content, impersonation, scams, privacy violations): review within 24 hours, notify affected user only without leaking reporter identity, and verify mutual blocks are active.
3. **Severity `normal`/`low`** (dangerous/misleading travel info, spam, other): review within 72 hours.

### Phase 3.2: Protected Admin Moderation Dashboard (`/admin/moderation`)
- **Separate Auth Plane**: Human moderator access uses verified Firebase Bearer ID tokens resolved against `public.moderation_moderators` (or explicit bootstrap env allowlist `MODERATION_BOOTSTRAP_UIDS` / `MODERATION_BOOTSTRAP_EMAILS`, empty by default). Machine ops tokens (`READINESS_ADMIN_TOKEN`) are **not** accepted by `/api/admin/moderation/*` and are **never** exposed to browser code.
- **Role Hierarchy**:
  - `viewer`: read-only access to overview metrics, queue, case details, audit history, and moderator list (no evidence pointers, no mutations).
  - `moderator`: `viewer` + `start_review`, self `assign`, `resolve`, `reject` (reason required), `escalate`, `warn_user`, and audited evidence-pointer access (`GET /reports/:reportId/evidence`, always writing an immutable `evidence_accessed` audit record).
  - `senior_moderator`: `moderator` + assign others, `remove_content`, bounded `temp_restrict` (`1..720` hours; **no permanent bans**), and moderator role management (cannot self-promote or demote/revoke the last active `senior_moderator`).
- **Optimistic Concurrency & Immutability**: Every report action validates `expectedVersion` and increments `version`, returning `409 CONFLICT` on concurrent modification. Audit history (`moderation_audit_log`) is strictly append-only (`PATCH`/`PUT`/`DELETE` return `403 AUDIT_IMMUTABLE` and Postgres trigger `trg_moderation_audit_immutable` blocks SQL mutation).
- **Production Durability (Fail-Closed)**: In production (`NODE_ENV=production` or `REQUIRE_PRODUCTION_READINESS=true`), `POST /api/reports` **does not** fall back to local `.data/moderation-report-outbox.json`; if PostgreSQL is unconfigured or unavailable, it returns HTTP `503` with `Retry-After: 30` and `retryable: true`.

### Phase 3.3: Content Enforcement Lifecycle & Hardening
- **Pluggable Backend Enforcement (`server/contentEnforcement.ts`)**: `remove_content` uses a two-phase lifecycle persisted in `moderation_user_actions` (`requested` → `pending` | `executed` | `failed`) with SHA-256 idempotency keys (`idx_moderation_user_actions_idempotency`) and immutable audit events (`enforcement_requested`, `enforcement_pending_iam`, `enforcement_executed`, `enforcement_failed`).
- **Supported Enforcement Targets**: Only canonical public/social paths are eligible: `post` & `reel` (`sharedFeed/{targetId}` with exact `itemType` + `authorUid`/`authorId` match), `comment` (`sharedFeed/{contextId}/comments/{targetId}` with `authorUid`/`authorId` match), and `story` (`stories/{targetId}` with `ownerUid` match). Private `message` bodies are strictly blocked (`400 PRIVATE_CONTENT_BLOCKED`); `user`/`call` return `400 INVALID_TARGET_TYPE`.
- **Optimistic Delete Preconditions & Safe Defaults**: `FirestoreAdminRestContentRemovalExecutor` uses ADC/workload identity (or `FIRESTORE_ADMIN_ACCESS_TOKEN`, never static JSON keys), reads before delete to verify ownership, sends `currentDocument.updateTime` preconditions, treats `404` as idempotent `executed` (`alreadyRemoved: true`), maps `401`/`403` to `pending` (`IAM_PERMISSION_DENIED`), and maps `5xx`/timeouts to `failed`. It is strictly gated behind `ENABLE_FIRESTORE_CONTENT_ENFORCEMENT=true`; otherwise `UnconfiguredContentRemovalExecutor` truthfully records `pending` (`IAM_UNAVAILABLE`).
- **Retry Endpoint**: `POST /api/admin/moderation/reports/:reportId/enforcement/retry` (`senior_moderator` only) idempotently retries `pending`/`failed` enforcement actions.
- **Query Injection & Revocation Hardening**: PostgREST search filters strip all characters outside `[a-zA-Z0-9_\-@. ]` (max 80 chars) to neutralize `or=(...)` operator injection. Database revocation in `moderation_moderators` immediately overrides `MODERATION_BOOTSTRAP_UIDS`/`MODERATION_BOOTSTRAP_EMAILS` with zero stale cache.

### Phase 3.4: Dependency Security, Fail-Closed Redis & Readiness Hardening
- **Dependency Remediation**: Upgraded `vite` (`8.3.4` → `8.4.6`) and added semver-compatible `overrides` in `package.json` (`body-parser@^1.20.9`, `dompurify@^3.5.2`, `es-toolkit@^1.53.1`, `ws@8.23.2`), eliminating the nested `ws@8.22.0` under `@google/genai` and achieving zero findings in `bun audit --json`.
- **Distributed Rate Limiting (`server/rateLimit.ts`)**: `RedisRestRateLimitStore` rejects command-level Redis `error` entries and invalid non-positive `INCR` counts instead of allowing unlimited bypasses. In production (`NODE_ENV=production` or `REQUIRE_PRODUCTION_READINESS=true`), Redis outages fail closed (`503 RATE_LIMIT_UNAVAILABLE`, `Retry-After: 15`) on critical auth, live, AI, reporting (`reports_user_*`), and admin moderation (`admin_mod_user`) routes rather than silently falling back to per-instance memory limits.
- **Readiness Transparency (`server/readiness.ts`)**: Added `checks.contentEnforcement` reporting whether `ENABLE_FIRESTORE_CONTENT_ENFORCEMENT` is disabled (`warning`/`unconfigured`), enabled without verifiable ADC/token (`error` on `?probe=true` in production), or reachable.
- **Frozen-Lockfile CI (`.github/workflows/security-verification.yml`)**: Updated CI to install Bun and run `bun install --frozen-lockfile` + `bun audit --audit-level=high` (falling back to `npm ci` + `npm audit` if `package-lock.json` is added), alongside Node 22, Java 21, Firestore Emulator, backend security suite, TypeScript lint, and production build.

> **Current Operational Limitations**:
> - Live PostgreSQL/Supabase credentials (`CREDENTIALS_STORE_URL` / `CREDENTIALS_SERVICE_KEY`) and distributed Redis REST credentials (`RATE_LIMIT_REDIS_URL` / `RATE_LIMIT_REDIS_TOKEN`) are not configured in this container. When unconfigured, `/admin/moderation` explicitly reports the missing database connection with zero fabricated metrics and production readiness fails closed.
> - Production launch requires applying `supabase/migrations/20261221_username_credentials.sql`, `20261221_moderation_reports_audit.sql`, `20261223_phase31_reporting_outbox.sql`, `20261223_phase32_admin_moderation.sql`, and `20261224_phase33_enforcement_lifecycle.sql`, then bootstrapping the first senior moderator via `MODERATION_BOOTSTRAP_UIDS` or `MODERATION_BOOTSTRAP_EMAILS`.
> - Direct Firestore content deletion requires privileged IAM/ADC on a billed project plus `ENABLE_FIRESTORE_CONTENT_ENFORCEMENT=true`. Without it, `remove_content` truthfully persists `enforcement_status: 'pending'` (`IAM_UNAVAILABLE`). Private message evidence returns only the minimal structured pointer with `messageBodyAvailable: false`.
> - Automatic ingestion of *direct client-side Firestore `/reports` writes* (bypassing `POST /api/reports`) requires a Firebase Cloud Function / Admin SDK trigger on a billed project.
> - Server-side Firebase token revocation (`checkRevoked`) remains unavailable on Starter Tier IAM.

---

## 4. Explicit Call State Transition Matrix

Enforced consistently in both `firestore.rules` (`isValidCallTransition`) and backend WebSocket signaling (`server/firestoreAuthz.ts` `evaluateCallSignalingPermission` + `server/realtimeSignaling.ts`).

### Firestore `/calls/{callId}` Document Transitions

| Current Status | Next Status | Permitted Actor | SDP Mutation Rules |
| :--- | :--- | :--- | :--- |
| *(create)* | `ringing` | `callerUid` only | `offerSdp` optional; `answerSdp` **forbidden**; requires existing users, existing chat membership, and no block edge. |
| `ringing` | `ringing` | `callerUid` only | Must update `offerSdp`; `answerSdp` forbidden. |
| `ringing` | `active` | `calleeUid` only | **Requires** valid non-empty `answerSdp` (`10..24000` bytes, RFC 4566 `v=0`/`o=`/`s=`/`t=`/`m=audio|video`); `answerSdp` cannot be replaced or reassigned; `offerSdp` forbidden. |
| `ringing` | `declined` | `calleeUid` only | No SDP mutations. |
| `ringing` | `missed` | `callerUid` only | No SDP mutations. |
| `ringing` | `ended` | `callerUid` or `calleeUid` | No SDP mutations. |
| `active` | `ended` | `callerUid` or `calleeUid` | No SDP mutations. |
| `active` | `ringing` / `active` / `declined` / `missed` | **Forbidden** | Denied for all users. |
| `ended` / `declined` / `missed` | *(any)* | **Forbidden** | Terminal states are immutable. |

Direct client deletion (`allow delete`) is **denied (`false`)** on `/calls/{callId}`, `callerCandidates`, and `calleeCandidates` to protect active call integrity and auditability. Terminal call cleanup must run through the controlled server-side helper (`server/callCleanup.ts`), which never deletes `ringing`/`active` calls, enforces a minimum retention window, and never logs SDP payloads or participant PII.

Immutable fields on all updates: `id`, `chatId`, `callerUid`, `calleeUid`, `mode`, `callerName`, `callerUsername`, `callerAvatarUrl`, `calleeName`, `calleeUsername`, `calleeAvatarUrl`, `createdAt`.
ICE candidate subcollections (`callerCandidates`, `calleeCandidates`) reject new entries once call status is terminal (`ended`, `declined`, `missed`).

### Backend WebSocket Signaling (`/ws/chat`) Event Matrix

| Event | Permitted Actor | Allowed Call Statuses |
| :--- | :--- | :--- |
| `call:offer` | `callerUid` only | `ringing` only (valid WebRTC SDP, `10..24000` bytes, no silent truncation) |
| `call:answer` | `calleeUid` only | `ringing` only, and only when `answerSdp` is not already recorded (valid WebRTC SDP, `10..24000` bytes) |
| `call:reject` | `calleeUid` only | `ringing` only |
| `call:busy` | `calleeUid` only | `ringing` only |
| `call:ice` | `callerUid` or `calleeUid` | `ringing`, `active` |
| `call:hangup` | `callerUid` or `calleeUid` | `ringing`, `active` |
| *(any `call:*`)* | *(any)* | `ended`, `declined`, `missed` → **Forbidden (`INVALID_STATE`)** |

### Readiness Diagnostics Protection
- `GET /api/health` is lightweight and returns only `{ status, name, serverGemini }` (no backend topology, warnings, or config details).
- `GET /api/ready` returns minimal `{ status, productionMode, ready }` to public callers with accurate HTTP `200`/`503` semantics.
- Detailed diagnostics (`checks`, `warnings`, `blockers`) and external probes (`?probe=true`) require `READINESS_ADMIN_TOKEN` (constant-time Bearer/`x-readiness-token` check) and external probes are rate-limited.
- Redis REST probes validate actual command results (`PING` + `SET`/`INCR`/`GET`/`DEL` for rate limiter; `PING` + `SET`/`GET`/`DEL` separately for credential store), reject command-level `error` entries, use bounded timeouts, and never leak URLs, tokens, or response bodies.

