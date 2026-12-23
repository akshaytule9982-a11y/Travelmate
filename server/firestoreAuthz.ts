import { loadFirebaseAppletConfig } from './firebaseAuth.ts'

export type CallSessionStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed'

export type CallSignalingEventType =
  | 'call:offer'
  | 'call:answer'
  | 'call:ice'
  | 'call:hangup'
  | 'call:reject'
  | 'call:busy'

export interface AuthzCheckResult {
  allowed: boolean
  code?: 'FORBIDDEN' | 'BLOCKED' | 'INVALID' | 'INVALID_STATE'
  reason?: string
  callStatus?: CallSessionStatus
}

export interface SignalingAuthzProvider {
  verifyChatMembership(params: {
    chatId: string
    senderUid: string
    targetUid: string
    idToken: string
  }): Promise<AuthzCheckResult>
  verifyCallParticipation(params: {
    callId: string
    chatId?: string
    eventType?: CallSignalingEventType
    senderUid: string
    targetUid: string
    idToken: string
  }): Promise<AuthzCheckResult>
  verifyNotBlocked?(params: {
    senderUid: string
    targetUid: string
    idToken: string
  }): Promise<AuthzCheckResult>
}

interface CachedAuthzEntry {
  result: AuthzCheckResult
  expiresAtMs: number
}

interface CachedCallDocMeta {
  callerUid: string
  calleeUid: string
  chatId: string
  status: CallSessionStatus | ''
  hasAnswerSdp: boolean
  exists: boolean
  expiresAtMs: number
}

const AUTHZ_CACHE_TTL_MS = 15_000
const CALL_META_CACHE_TTL_MS = 2_000
const BLOCK_CACHE_TTL_MS = 3_000
const AUTHZ_CACHE_MAX = 4_000
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
const VALID_CALL_STATUSES = new Set<CallSessionStatus>([
  'ringing',
  'active',
  'ended',
  'declined',
  'missed',
])
const TERMINAL_CALL_STATUSES = new Set<CallSessionStatus>(['ended', 'declined', 'missed'])

const chatAuthzCache = new Map<string, CachedAuthzEntry>()
const callAuthzCache = new Map<string, CachedCallDocMeta>()
const blockEdgeCache = new Map<string, CachedAuthzEntry>()

export const MAX_SDP_LENGTH = 24_000
export const MIN_SDP_LENGTH = 10
const WEBRTC_SDP_PATTERN = /^v=0\r?\n(?:[\s\S]*\n)?o=[\s\S]*\ns=[\s\S]*\nt=[\s\S]*\nm=(audio|video)\s+/

export function isValidWebRtcSdp(sdp: unknown): sdp is string {
  if (typeof sdp !== 'string') return false
  if (sdp.length < MIN_SDP_LENGTH || sdp.length > MAX_SDP_LENGTH) return false
  return WEBRTC_SDP_PATTERN.test(sdp)
}

/**
 * Authoritative backend call signaling transition matrix matching firestore.rules.
 */
export function evaluateCallSignalingPermission(params: {
  eventType: CallSignalingEventType
  callStatus: string
  senderUid: string
  callerUid: string
  calleeUid: string
  hasAnswerSdp?: boolean
}): AuthzCheckResult {
  const { eventType, callStatus, senderUid, callerUid, calleeUid, hasAnswerSdp } = params
  if (!VALID_CALL_STATUSES.has(callStatus as CallSessionStatus)) {
    return {
      allowed: false,
      code: 'INVALID_STATE',
      reason: 'Call session is in an unrecognized state.',
    }
  }
  const status = callStatus as CallSessionStatus
  const isCaller = senderUid === callerUid
  const isCallee = senderUid === calleeUid

  if (!isCaller && !isCallee) {
    return {
      allowed: false,
      code: 'FORBIDDEN',
      reason: 'Sender is not a participant in this call session.',
      callStatus: status,
    }
  }

  if (TERMINAL_CALL_STATUSES.has(status)) {
    return {
      allowed: false,
      code: 'INVALID_STATE',
      reason: `Call session is already ${status}; further signaling is forbidden.`,
      callStatus: status,
    }
  }

  switch (eventType) {
    case 'call:offer':
      if (!isCaller) {
        return { allowed: false, code: 'FORBIDDEN', reason: 'Only the caller may send a call offer.', callStatus: status }
      }
      if (status !== 'ringing') {
        return { allowed: false, code: 'INVALID_STATE', reason: 'Call offer is only permitted while ringing.', callStatus: status }
      }
      return { allowed: true, callStatus: status }
    case 'call:answer':
      if (!isCallee) {
        return { allowed: false, code: 'FORBIDDEN', reason: 'Only the callee may send a call answer.', callStatus: status }
      }
      if (status !== 'ringing') {
        return { allowed: false, code: 'INVALID_STATE', reason: 'Call answer is only permitted while ringing.', callStatus: status }
      }
      if (hasAnswerSdp) {
        return { allowed: false, code: 'INVALID_STATE', reason: 'Call answer has already been recorded.', callStatus: status }
      }
      return { allowed: true, callStatus: status }
    case 'call:reject':
    case 'call:busy':
      if (!isCallee) {
        return { allowed: false, code: 'FORBIDDEN', reason: 'Only the callee may reject or mark a call busy.', callStatus: status }
      }
      if (status !== 'ringing') {
        return { allowed: false, code: 'INVALID_STATE', reason: `${eventType} is only permitted while ringing.`, callStatus: status }
      }
      return { allowed: true, callStatus: status }
    case 'call:ice':
    case 'call:hangup':
      if (status === 'ringing' || status === 'active') {
        return { allowed: true, callStatus: status }
      }
      return { allowed: false, code: 'INVALID_STATE', reason: `${eventType} is not permitted in state ${status}.`, callStatus: status }
  }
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
  const [first, second] = uidA <= uidB ? [uidA, uidB] : [uidB, uidA]
  const raw = `blk_${first}_${second}`
  if (raw.length <= 128 && SAFE_ID_PATTERN.test(raw)) {
    return raw
  }
  return `blk_${first.slice(0, 40)}_${second.slice(0, 40)}_${stableShortHash(`${first}:${second}`)}`
}

export function invalidateCallAuthzCache(callId: string): void {
  if (!callId) return
  callAuthzCache.delete(callId)
}

export function invalidateBlockEdgeCache(uidA: string, uidB: string): void {
  const edgeId = makeBlockEdgeId(uidA, uidB)
  blockEdgeCache.delete(edgeId)
  // Also purge any cached chat/call auth entries involving this pair so blocks take effect immediately.
  for (const key of chatAuthzCache.keys()) {
    if (key.includes(uidA) && key.includes(uidB)) chatAuthzCache.delete(key)
  }
  for (const [callId, meta] of callAuthzCache.entries()) {
    const involvesPair =
      (meta.callerUid === uidA && meta.calleeUid === uidB) ||
      (meta.callerUid === uidB && meta.calleeUid === uidA)
    if (involvesPair) callAuthzCache.delete(callId)
  }
}

function getCached(map: Map<string, CachedAuthzEntry>, key: string): AuthzCheckResult | null {
  const entry = map.get(key)
  if (!entry) return null
  if (entry.expiresAtMs <= Date.now()) {
    map.delete(key)
    return null
  }
  return entry.result
}

function setCached(
  map: Map<string, CachedAuthzEntry>,
  key: string,
  result: AuthzCheckResult,
  ttlOverrideMs?: number
): void {
  const now = Date.now()
  if (map.size >= AUTHZ_CACHE_MAX) {
    for (const [k, v] of map.entries()) {
      if (v.expiresAtMs <= now) map.delete(k)
    }
    while (map.size >= AUTHZ_CACHE_MAX) {
      const oldest = map.keys().next().value
      if (!oldest) break
      map.delete(oldest)
    }
  }
  const ttl = ttlOverrideMs ?? (result.allowed ? AUTHZ_CACHE_TTL_MS : 5_000)
  map.set(key, { result, expiresAtMs: now + ttl })
}

function getStringField(fields: Record<string, any> | undefined, key: string): string {
  const val = fields?.[key]?.stringValue
  return typeof val === 'string' ? val.trim() : ''
}

function getStringArrayField(fields: Record<string, any> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values
  if (!Array.isArray(values)) return []
  return values
    .map((v: any) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean)
}

async function fetchFirestoreDocumentAsUser(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<{ status: number; fields?: Record<string, any> }> {
  const cfg = loadFirebaseAppletConfig()
  if (!cfg.projectId || !idToken) {
    return { status: 403 }
  }
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)')
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
    `/databases/${dbId}/documents/${collectionPath}/${encodeURIComponent(docId)}`

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) {
    return { status: res.status }
  }
  const doc = await res.json().catch(() => null)
  return { status: 200, fields: doc?.fields }
}

/**
 * Caller-scoped Firestore authorization provider.
 * Queries Firestore REST API authenticated WITH the caller's verified Firebase ID token,
 * so Firestore security rules remain strictly enforced and zero Admin IAM permissions are needed.
 */
const defaultProvider: SignalingAuthzProvider = {
  async verifyNotBlocked({ senderUid, targetUid, idToken }) {
    if (!SAFE_ID_PATTERN.test(senderUid) || !SAFE_ID_PATTERN.test(targetUid)) {
      return { allowed: false, code: 'INVALID', reason: 'Invalid user identifier.' }
    }
    if (!idToken) {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Missing authentication context.' }
    }
    const edgeId = makeBlockEdgeId(senderUid, targetUid)
    const cached = getCached(blockEdgeCache, edgeId)
    if (cached) return cached

    try {
      const docRes = await fetchFirestoreDocumentAsUser('blockEdges', edgeId, idToken)
      if (docRes.status === 404) {
        const ok: AuthzCheckResult = { allowed: true }
        setCached(blockEdgeCache, edgeId, ok, BLOCK_CACHE_TTL_MS)
        return ok
      }
      if (docRes.status === 200) {
        const blockedBy = getStringArrayField(docRes.fields, 'blockedBy')
        if (blockedBy.length > 0) {
          const blocked: AuthzCheckResult = {
            allowed: false,
            code: 'BLOCKED',
            reason: 'Communication is blocked between these users.',
          }
          setCached(blockEdgeCache, edgeId, blocked, BLOCK_CACHE_TTL_MS)
          return blocked
        }
        const ok: AuthzCheckResult = { allowed: true }
        setCached(blockEdgeCache, edgeId, ok, BLOCK_CACHE_TTL_MS)
        return ok
      }
      return { allowed: false, code: 'FORBIDDEN', reason: 'Unable to verify block status.' }
    } catch {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Unable to verify block status.' }
    }
  },

  async verifyChatMembership({ chatId, senderUid, targetUid, idToken }) {
    if (
      !SAFE_ID_PATTERN.test(chatId) ||
      !SAFE_ID_PATTERN.test(senderUid) ||
      !SAFE_ID_PATTERN.test(targetUid)
    ) {
      return { allowed: false, code: 'INVALID', reason: 'Invalid chat or user identifier.' }
    }
    if (senderUid === targetUid) {
      return { allowed: false, code: 'INVALID', reason: 'Cannot send signaling events to yourself.' }
    }
    if (!idToken) {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Missing authentication context.' }
    }

    const blockCheck = await this.verifyNotBlocked!({ senderUid, targetUid, idToken })
    if (!blockCheck.allowed) return blockCheck

    const cacheKey = `${chatId}|${senderUid}|${targetUid}`
    const cached = getCached(chatAuthzCache, cacheKey)
    if (cached) return cached

    try {
      const docRes = await fetchFirestoreDocumentAsUser('chats', chatId, idToken)
      if (docRes.status !== 200 || !docRes.fields) {
        const denied: AuthzCheckResult = {
          allowed: false,
          code: 'FORBIDDEN',
          reason:
            docRes.status === 404
              ? 'Conversation does not exist.'
              : 'Not authorized for this conversation.',
        }
        setCached(chatAuthzCache, cacheKey, denied)
        return denied
      }

      const participants = getStringArrayField(docRes.fields, 'participantUids')
      const senderIn = participants.includes(senderUid)
      const targetIn = participants.includes(targetUid)
      const result: AuthzCheckResult =
        senderIn && targetIn
          ? { allowed: true }
          : {
              allowed: false,
              code: 'FORBIDDEN',
              reason: 'Sender or recipient is not a member of this conversation.',
            }
      setCached(chatAuthzCache, cacheKey, result)
      return result
    } catch {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Unable to verify conversation membership.' }
    }
  },

  async verifyCallParticipation({ callId, chatId, eventType, senderUid, targetUid, idToken }) {
    if (
      !SAFE_ID_PATTERN.test(callId) ||
      !SAFE_ID_PATTERN.test(senderUid) ||
      !SAFE_ID_PATTERN.test(targetUid) ||
      (chatId && !SAFE_ID_PATTERN.test(chatId))
    ) {
      return { allowed: false, code: 'INVALID', reason: 'Invalid call or user identifier.' }
    }
    if (senderUid === targetUid) {
      return { allowed: false, code: 'INVALID', reason: 'Cannot signal a call to yourself.' }
    }
    if (!idToken) {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Missing authentication context.' }
    }

    const blockCheck = await this.verifyNotBlocked!({ senderUid, targetUid, idToken })
    if (!blockCheck.allowed) return blockCheck

    let meta = callAuthzCache.get(callId)
    if (meta && meta.expiresAtMs <= Date.now()) {
      callAuthzCache.delete(callId)
      meta = undefined
    }

    if (!meta) {
      try {
        const docRes = await fetchFirestoreDocumentAsUser('calls', callId, idToken)
        if (docRes.status !== 200 || !docRes.fields) {
          if (docRes.status === 404) {
            callAuthzCache.set(callId, {
              callerUid: '',
              calleeUid: '',
              chatId: '',
              status: '',
              hasAnswerSdp: false,
              exists: false,
              expiresAtMs: Date.now() + CALL_META_CACHE_TTL_MS,
            })
          }
          return {
            allowed: false,
            code: 'FORBIDDEN',
            reason:
              docRes.status === 404
                ? 'Call session does not exist.'
                : 'Not authorized for this call session.',
          }
        }
        const rawStatus = getStringField(docRes.fields, 'status')
        meta = {
          callerUid: getStringField(docRes.fields, 'callerUid'),
          calleeUid: getStringField(docRes.fields, 'calleeUid'),
          chatId: getStringField(docRes.fields, 'chatId'),
          status: VALID_CALL_STATUSES.has(rawStatus as CallSessionStatus)
            ? (rawStatus as CallSessionStatus)
            : '',
          hasAnswerSdp: Boolean(getStringField(docRes.fields, 'answerSdp')),
          exists: true,
          expiresAtMs: Date.now() + CALL_META_CACHE_TTL_MS,
        }
        if (callAuthzCache.size >= AUTHZ_CACHE_MAX) {
          const oldest = callAuthzCache.keys().next().value
          if (oldest) callAuthzCache.delete(oldest)
        }
        callAuthzCache.set(callId, meta)
      } catch {
        return { allowed: false, code: 'FORBIDDEN', reason: 'Unable to verify call participation.' }
      }
    }

    if (!meta.exists) {
      return { allowed: false, code: 'FORBIDDEN', reason: 'Call session does not exist.' }
    }

    const participantsMatch =
      (senderUid === meta.callerUid && targetUid === meta.calleeUid) ||
      (senderUid === meta.calleeUid && targetUid === meta.callerUid)
    const chatMatches = !chatId || !meta.chatId || chatId === meta.chatId
    if (!participantsMatch || !chatMatches) {
      return {
        allowed: false,
        code: 'FORBIDDEN',
        reason: 'Caller and recipient do not match this call session.',
      }
    }

    if (eventType) {
      return evaluateCallSignalingPermission({
        eventType,
        callStatus: meta.status,
        senderUid,
        callerUid: meta.callerUid,
        calleeUid: meta.calleeUid,
        hasAnswerSdp: meta.hasAnswerSdp,
      })
    }

    return { allowed: true, callStatus: meta.status || undefined }
  },
}

let activeProvider: SignalingAuthzProvider = defaultProvider

export function getSignalingAuthzProvider(): SignalingAuthzProvider {
  return activeProvider
}

export function setTestSignalingAuthzProvider(provider: SignalingAuthzProvider | null): void {
  activeProvider = provider || defaultProvider
  chatAuthzCache.clear()
  callAuthzCache.clear()
  blockEdgeCache.clear()
}

export function clearSignalingAuthzCache(): void {
  chatAuthzCache.clear()
  callAuthzCache.clear()
  blockEdgeCache.clear()
}
