# TravelMate Firestore Security Specification

## 1. Data Invariants
1. **Identity & Provider Verification**: Every user profile (`/users/{userId}`), private PII record (`/users/{userId}/private/info`), saved trip (`/users/{userId}/trips/{tripId}`), directory record (`/travelerDirectory/{userId}`), email hash lookup (`/emailLookup/{emailHash}`), and trip buddy invite (`/tripInvites/{inviteId}`) requires an authenticated Firebase session with verified email or SMS-verified phone provider (`request.auth != null && (request.auth.token.email_verified == true || request.auth.token.firebase.sign_in_provider == 'phone')`).
2. **PII & Permission Preference Isolation**: Email addresses, phone numbers, verification flags, one-time initial signup/credential completion flags, and Location/Media/Contacts permission preferences live strictly inside `/users/{userId}/private/info` and are never exposed on `/users/{userId}` or `/travelerDirectory/{userId}`. Exact email discovery uses one-way SHA-256 hashes at `/emailLookup/{emailHash}` with `allow list: if false`.
3. **Referential Integrity (Master Gate)**:
   - A trip under `/users/{userId}/trips/{tripId}` cannot exist or be mutated unless `/users/{userId}` exists and `ownerId == userId == request.auth.uid`.
   - A friend entry under `/users/{userId}/friends/{friendUid}` cannot exist unless `/users/{userId}` exists, `ownerUid == userId == request.auth.uid`, and `friendUid != userId`.
   - A buddy invite under `/tripInvites/{inviteId}` requires BOTH `/users/{senderUid}` and `/users/{recipientUid}` to exist, preventing invites to non-existent accounts, and forbids self-invites (`senderUid != recipientUid`).
   - A shared feed item under `/sharedFeed/{itemId}` cannot be created unless `/users/{authorUid}` exists and `authorUid == request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, `ownerUid`, `friendUid`, `authorUid`, `senderUid`, `recipientUid`, `tripId`, `id`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must strictly equal `request.time`.
5. **Terminal State Locking & Audience Filtering**:
   - Trips in status `'Completed'` cannot be mutated.
   - Buddy invites in status `'accepted'` or `'declined'` cannot be reopened or mutated.
   - Only `recipientUid` may transition a `'pending'` invite to `'accepted'` or `'declined'`.
   - `/sharedFeed/{itemId}` enforces query-aligned read rules: `audience == 'Public'`, or `authorUid == request.auth.uid`, or `(audience == 'Friends' && request.auth.uid in allowedFriendUids)`. No blanket collection reads allowed.
6. **Strict Bounds & Anti-Shadow Keys**: Every document enforces `keys().hasAll(...)` + `keys().hasOnly(...)` on write, exact `.size()` bounds matching `firebase-blueprint.json`, bounded array length checks (`allowedFriendUids.size() <= 25`, `mediaUrls.size() <= 10`, `hashtags.size() <= 12`), and `isValidId()` / `isValidSha256()` regex validation on document IDs.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Profile Create**: `request.auth = null` writing `/users/user_1`.
2. **Unverified Email Token**: `email_verified = false` creating `/users/user_1`.
3. **Cross-Tenant Profile Hijack**: User `user_A` writing `/users/user_B` with `uid: "user_A"`.
4. **Privilege/Shadow Field Injection**: Creating `/users/user_1` with `{ ..., isAdmin: true }`.
5. **Client-Forged Timestamp**: Creating `/users/user_1` with `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time`.
6. **User Enumeration Query**: Executing `list` on `/users`, `/emailLookup`, or unfiltered `list` on `/sharedFeed` without matching audience filter.
7. **PII Snooping / Friends-Only Leak**: User `user_A` calling `get` on `/users/user_B/private/info` or reading a `Friends`-only `/sharedFeed/{itemId}` when not in `allowedFriendUids`.
8. **Invalid ID Poisoning**: Creating `/users/user_1/trips/bad$trip.id` (fails `^[a-zA-Z0-9_\-]+$`).
9. **Oversized String DoW Attack**: Updating `bio` with a 5,000-character string (`> 240`).
10. **Array Flood Attack**: Updating `interests` with 25 tags (`> 12`), `dayTitles` with 50 items (`> 30`), or `allowedFriendUids` with 40 items (`> 25`).
11. **Sender / Author Forging / Self-Invite / Non-Existent Recipient**: Creating `/tripInvites/inv_1` with `senderUid != auth.uid`, `recipientUid == senderUid`, or creating `/sharedFeed/post_1` with `authorUid != auth.uid`.
12. **Unauthorized / Terminal State Tampering**: `senderUid` trying to mark their own invite `'accepted'`, non-author trying to edit/delete `/sharedFeed/post_1`, or jumping `likesCount` by +500 in one write.

