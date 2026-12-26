import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore'
import { BLUEPRINT_LIMITS, auth, db } from './firebase'
import { sanitizeFirestoreDocId } from './tripBuddies'
import { isFirebaseAccountEligibleForFirestore, sanitizeUsername } from './userSync'

import {
  MAX_REPORT_DETAILS_LENGTH,
  REPORT_CATEGORY_LIST,
  normalizeReportReason,
  sanitizeReportDetails,
  type ReportContextType,
  type ReportReason,
  type ReportSeverity,
} from './safetyConstants'

export {
  MAX_REPORT_DETAILS_LENGTH,
  REPORT_CATEGORY_LIST,
  type ReportContextType,
  type ReportReason,
  type ReportSeverity,
}

export interface BlockedUserEntry {
  ownerUid: string
  blockedUid: string
  username?: string
  fullName?: string
  reason?: string
  createdAtIso?: string
}

export interface SubmitReportInput {
  targetUid: string
  targetId?: string
  parentContextId?: string
  reason: ReportReason | 'inappropriate' | 'scam'
  details?: string
  contextType: ReportContextType
  contextId?: string
}

export interface SubmitReportResult {
  ok: boolean
  reportId?: string
  caseRef?: string
  status?: string
  severity?: ReportSeverity
  duplicate?: boolean
  queued?: boolean
  ingestionStatus?: 'ingested' | 'queued_outbox'
  error?: string
}

function stableShortHash(str: string): string {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function makeBlockEdgeId(uidA: string, uidB: string): string {
  const a = sanitizeFirestoreDocId(uidA, 'usera')
  const b = sanitizeFirestoreDocId(uidB, 'userb')
  const [first, second] = a <= b ? [a, b] : [b, a]
  const raw = `blk_${first}_${second}`
  if (raw.length <= BLUEPRINT_LIMITS.idMax && BLUEPRINT_LIMITS.idPattern.test(raw)) {
    return raw
  }
  return sanitizeFirestoreDocId(
    `blk_${first.slice(0, 40)}_${second.slice(0, 40)}_${stableShortHash(`${first}:${second}`)}`,
    'blk_edge'
  )
}

function getLocalBlockedStorageKey(ownerUid: string): string {
  return `tm_blocked_users_${sanitizeFirestoreDocId(ownerUid, 'guest')}`
}

function readLocalBlockedUids(ownerUid: string): string[] {
  try {
    const raw = localStorage.getItem(getLocalBlockedStorageKey(ownerUid))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeLocalBlockedUids(ownerUid: string, uids: string[]): void {
  try {
    localStorage.setItem(getLocalBlockedStorageKey(ownerUid), JSON.stringify(Array.from(new Set(uids))))
  } catch {}
}

async function notifyServerInvalidateBlock(targetUid: string): Promise<void> {
  try {
    const fbUser = auth.currentUser
    if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return
    const idToken = await fbUser.getIdToken()
    if (!idToken) return
    await fetch('/api/safety/invalidate-block', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ targetUid }),
    })
  } catch {
    // Non-fatal; server cache expires automatically after 3 seconds.
  }
}

export async function blockUser(
  targetUid: string,
  meta?: { username?: string; fullName?: string; reason?: string }
): Promise<{ ok: boolean; error?: string }> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return { ok: false, error: 'Please sign in to block users.' }
  }
  const ownerUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const blockedUid = sanitizeFirestoreDocId(targetUid, '')
  if (!blockedUid || !BLUEPRINT_LIMITS.idPattern.test(blockedUid) || blockedUid === ownerUid) {
    return { ok: false, error: 'Invalid user to block.' }
  }

  const [p1Uid, p2Uid] = ownerUid < blockedUid ? [ownerUid, blockedUid] : [blockedUid, ownerUid]
  const edgeId = makeBlockEdgeId(p1Uid, p2Uid)
  const blockedRef = doc(db, 'users', ownerUid, 'blocked', blockedUid)
  const edgeRef = doc(db, 'blockEdges', edgeId)

  try {
    const edgeSnap = await getDoc(edgeRef)
    const batch = writeBatch(db)

    const blockedPayload: Record<string, unknown> = {
      ownerUid,
      blockedUid,
      createdAt: serverTimestamp(),
    }
    if (meta?.username) {
      blockedPayload.username = sanitizeUsername(meta.username, blockedUid).slice(0, 40)
    }
    if (meta?.fullName) {
      blockedPayload.fullName = meta.fullName.trim().slice(0, 80)
    }
    if (meta?.reason) {
      blockedPayload.reason = meta.reason.trim().slice(0, 200)
    }
    batch.set(blockedRef, blockedPayload)

    if (edgeSnap.exists()) {
      const existingBlockedBy = Array.isArray(edgeSnap.data().blockedBy)
        ? edgeSnap.data().blockedBy.map(String)
        : []
      const nextBlockedBy = Array.from(new Set([...existingBlockedBy, ownerUid])).filter(
        (u) => u === p1Uid || u === p2Uid
      )
      batch.update(edgeRef, {
        blockedBy: nextBlockedBy,
        updatedAt: serverTimestamp(),
      })
    } else {
      batch.set(edgeRef, {
        id: edgeId,
        p1Uid,
        p2Uid,
        blockedBy: [ownerUid],
        updatedAt: serverTimestamp(),
      })
    }

    await batch.commit()
    writeLocalBlockedUids(ownerUid, [...readLocalBlockedUids(ownerUid), blockedUid])
    await notifyServerInvalidateBlock(blockedUid)
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to block this user right now.' }
  }
}

export async function unblockUser(targetUid: string): Promise<{ ok: boolean; error?: string }> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return { ok: false, error: 'Please sign in to manage blocked users.' }
  }
  const ownerUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const blockedUid = sanitizeFirestoreDocId(targetUid, '')
  if (!blockedUid || !BLUEPRINT_LIMITS.idPattern.test(blockedUid) || blockedUid === ownerUid) {
    return { ok: false, error: 'Invalid user to unblock.' }
  }

  const [p1Uid, p2Uid] = ownerUid < blockedUid ? [ownerUid, blockedUid] : [blockedUid, ownerUid]
  const edgeId = makeBlockEdgeId(p1Uid, p2Uid)
  const blockedRef = doc(db, 'users', ownerUid, 'blocked', blockedUid)
  const edgeRef = doc(db, 'blockEdges', edgeId)

  try {
    const edgeSnap = await getDoc(edgeRef)
    const batch = writeBatch(db)
    batch.delete(blockedRef)

    if (edgeSnap.exists()) {
      const existingBlockedBy: string[] = Array.isArray(edgeSnap.data().blockedBy)
        ? edgeSnap.data().blockedBy.map(String)
        : []
      const remaining = existingBlockedBy.filter(
        (u: string) => u !== ownerUid && (u === p1Uid || u === p2Uid)
      )
      if (remaining.length === 0) {
        batch.delete(edgeRef)
      } else {
        batch.update(edgeRef, {
          blockedBy: remaining,
          updatedAt: serverTimestamp(),
        })
      }
    }

    await batch.commit()
    writeLocalBlockedUids(
      ownerUid,
      readLocalBlockedUids(ownerUid).filter((u) => u !== blockedUid)
    )
    await notifyServerInvalidateBlock(blockedUid)
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to unblock this user right now.' }
  }
}

export async function fetchBlockedUsers(): Promise<BlockedUserEntry[]> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return []
  const ownerUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  try {
    const snap = await getDocs(collection(db, 'users', ownerUid, 'blocked'))
    const entries: BlockedUserEntry[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, any>
      const ts = data.createdAt
      return {
        ownerUid,
        blockedUid: String(data.blockedUid || d.id),
        username: typeof data.username === 'string' ? data.username : undefined,
        fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
        reason: typeof data.reason === 'string' ? data.reason : undefined,
        createdAtIso:
          ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : undefined,
      }
    })
    writeLocalBlockedUids(
      ownerUid,
      entries.map((e) => e.blockedUid)
    )
    return entries
  } catch {
    return readLocalBlockedUids(ownerUid).map((blockedUid) => ({ ownerUid, blockedUid }))
  }
}

export async function isUserBlockedByMe(targetUid: string): Promise<boolean> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return false
  const ownerUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const blockedUid = sanitizeFirestoreDocId(targetUid, '')
  if (!blockedUid || blockedUid === ownerUid) return false
  if (readLocalBlockedUids(ownerUid).includes(blockedUid)) return true
  try {
    const snap = await getDoc(doc(db, 'users', ownerUid, 'blocked', blockedUid))
    return snap.exists()
  } catch {
    return false
  }
}

export async function isBlockedBetweenUsers(peerUid: string): Promise<boolean> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return false
  const viewerUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const otherUid = sanitizeFirestoreDocId(peerUid, '')
  if (!otherUid || otherUid === viewerUid || !BLUEPRINT_LIMITS.idPattern.test(otherUid)) return false
  if (readLocalBlockedUids(viewerUid).includes(otherUid)) return true
  try {
    const edgeId = makeBlockEdgeId(viewerUid, otherUid)
    const snap = await getDoc(doc(db, 'blockEdges', edgeId))
    if (!snap.exists()) return false
    const blockedBy = snap.data()?.blockedBy
    return Array.isArray(blockedBy) && blockedBy.length > 0
  } catch {
    return false
  }
}

export async function submitUserReport(
  input: SubmitReportInput
): Promise<SubmitReportResult> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return { ok: false, error: 'Please sign in to submit a report.' }
  }
  const reporterUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const targetUid = sanitizeFirestoreDocId(input.targetUid, '')
  if (!targetUid || !BLUEPRINT_LIMITS.idPattern.test(targetUid) || targetUid === reporterUid) {
    return { ok: false, error: 'Invalid report target.' }
  }

  const normalizedReason = normalizeReportReason(input.reason)
  if (!normalizedReason) {
    return { ok: false, error: 'Please select a valid report category.' }
  }

  const targetId = String(
    input.targetId || (input.contextType === 'user' ? targetUid : input.contextId || '')
  ).trim()
  if (!targetId || !BLUEPRINT_LIMITS.idPattern.test(targetId)) {
    return { ok: false, error: 'Invalid report target identifier.' }
  }

  const parentContextId = String(input.parentContextId || '').trim()
  const details = sanitizeReportDetails(input.details)

  let idToken = ''
  try {
    idToken = await fbUser.getIdToken()
  } catch {
    return { ok: false, error: 'Unable to verify your session. Please sign in again.' }
  }

  try {
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        targetType: input.contextType,
        targetId,
        targetUid,
        ...(parentContextId ? { parentContextId } : {}),
        reason: normalizedReason,
        ...(details ? { details } : {}),
      }),
    })

    const data = (await res.json().catch(() => null)) as Record<string, any> | null
    if (!res.ok) {
      return {
        ok: false,
        error: String(data?.error || 'Unable to submit report right now. Please try again.'),
      }
    }

    return {
      ok: true,
      reportId: typeof data?.reportId === 'string' ? data.reportId : undefined,
      caseRef: typeof data?.caseRef === 'string' ? data.caseRef : undefined,
      status: typeof data?.status === 'string' ? data.status : 'pending',
      severity: typeof data?.severity === 'string' ? (data.severity as ReportSeverity) : undefined,
      duplicate: Boolean(data?.duplicate),
      queued: Boolean(data?.queued),
      ingestionStatus:
        data?.ingestionStatus === 'ingested' || data?.ingestionStatus === 'queued_outbox'
          ? data.ingestionStatus
          : undefined,
    }
  } catch {
    return {
      ok: false,
      error: 'Unable to reach TravelMate safety services right now. Please try again.',
    }
  }
}
