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

## 3. Report Moderation Readiness & Escalation Runbook

### Storage & Access Control
- Client submissions go to Firestore `/reports/{reportId}`: strictly **write-only** (`allow read, update, delete: if false`). Ordinary users can never read, modify, or delete any report (including their own or others' reports).
- Self-reports (`targetUid == reporterUid`) and spoofed `reporterUid` are rejected by rules.
- Server-side moderation triage and immutable action history are defined in `supabase/migrations/20261221_moderation_reports_audit.sql` (`moderation_reports` and `moderation_audit_log`), protected by RLS with **zero** `anon`/`authenticated` policies. Only internal admin tooling using a server-side service key or verified admin custom claim (`role == 'moderator' | 'admin'`) should read or update reports.

### Review Lifecycle
`open` → `in_review` → (`actioned` | `dismissed` | `escalated`)

Every state change must append an immutable row to `moderation_audit_log` recording `report_id`, `actor_uid`, `action`, `previous_status`, `new_status`, optional `notes`, and server timestamp.

### Handling Abusive / Malicious Reports
- Track per-`reporter_uid` submission volume using the `idx_moderation_reports_reporter` index.
- Flag reporters submitting repeated `dismissed_abusive` reports for temporary report throttling or review rather than auto-penalizing reported accounts.
- Never take automated punitive action solely from a single unverified user report.

### Serious User-Safety Incident Escalation
1. **Severity `critical`** (threats of violence, self-harm, CSAM, doxxing, active extortion): triage immediately (< 1 hour), escalate to designated safety owner, preserve immutable evidence in `moderation_audit_log`, apply temporary account restriction if confirmed, and comply with mandatory legal reporting obligations.
2. **Severity `high`** (targeted harassment, impersonation, active scams): review within 24 hours, notify affected user only without leaking reporter identity, and verify mutual blocks are active.
3. **Severity `normal`/`low`** (spam, inappropriate content): review within 72 hours.

> **Operational Gap**: No in-app or admin web moderation console UI exists yet. The Firestore `/reports` queue is write-only and the server-only Postgres schema (`moderation_reports`, `moderation_audit_log` with append-only trigger) is prepared for internal triage tooling prior to public launch.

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

