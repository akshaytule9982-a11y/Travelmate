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

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'inappropriate'
  | 'impersonation'
  | 'scam'
  | 'other'

export type ReportContextType = 'user' | 'message' | 'call' | 'post' | 'reel'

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
  reason: ReportReason
  details?: string
  contextType: ReportContextType
  contextId?: string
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
): Promise<{ ok: boolean; reportId?: string; error?: string }> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return { ok: false, error: 'Please sign in to submit a report.' }
  }
  const reporterUid = sanitizeFirestoreDocId(fbUser.uid, 'user')
  const targetUid = sanitizeFirestoreDocId(input.targetUid, '')
  if (!targetUid || !BLUEPRINT_LIMITS.idPattern.test(targetUid) || targetUid === reporterUid) {
    return { ok: false, error: 'Invalid report target.' }
  }

  const reportId = sanitizeFirestoreDocId(
    `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    `rpt_${Date.now()}`
  )
  const payload: Record<string, unknown> = {
    id: reportId,
    reporterUid,
    targetUid,
    reason: input.reason,
    contextType: input.contextType,
    status: 'open',
    createdAt: serverTimestamp(),
  }
  if (input.details && input.details.trim()) {
    payload.details = input.details.trim().slice(0, 1000)
  }
  if (input.contextId && BLUEPRINT_LIMITS.idPattern.test(input.contextId)) {
    payload.contextId = input.contextId
  }

  try {
    await setDoc(doc(db, 'reports', reportId), payload)
    return { ok: true, reportId }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to submit report right now.' }
  }
}
