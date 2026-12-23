export type CleanableCallStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed'

export interface CallCleanupRecord {
  id: string
  status: CleanableCallStatus | string
  updatedAtMs: number
  // Sensitive fields such as offerSdp/answerSdp may exist on stored docs and MUST NEVER be logged.
  offerSdp?: string
  answerSdp?: string
}

export interface CallCleanupStore {
  listCandidateCalls(limit: number): Promise<CallCleanupRecord[]>
  deleteCallById(callId: string): Promise<void>
}

export interface CallCleanupDecision {
  callId: string
  status: string
  deleted: boolean
  reason: 'deleted_terminal' | 'not_terminal' | 'within_retention' | 'invalid_id' | 'delete_failed'
}

export interface CallCleanupSummary {
  scanned: number
  deleted: number
  skippedActiveOrRinging: number
  skippedRetention: number
  failed: number
  decisions: CallCleanupDecision[]
}

const SAFE_CALL_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
const TERMINAL_STATUSES = new Set<string>(['ended', 'declined', 'missed'])

export const DEFAULT_CALL_RETENTION_MS = 24 * 60 * 60 * 1000 // 24 hours
export const MIN_CALL_RETENTION_MS = 5 * 60 * 1000 // 5 minutes hard floor

/**
 * Controlled server-side cleanup for terminal call documents.
 * - Never deletes 'ringing' or 'active' calls under any circumstance.
 * - Enforces a minimum retention floor so recently terminated calls remain auditable.
 * - Never logs or returns SDP payloads or participant PII.
 */
export async function cleanupTerminalCallDocuments(
  store: CallCleanupStore,
  options?: {
    nowMs?: number
    retentionMs?: number
    batchLimit?: number
    dryRun?: boolean
    logger?: (entry: { callId: string; status: string; deleted: boolean; reason: string }) => void
  }
): Promise<CallCleanupSummary> {
  const nowMs = options?.nowMs ?? Date.now()
  const retentionMs = Math.max(MIN_CALL_RETENTION_MS, options?.retentionMs ?? DEFAULT_CALL_RETENTION_MS)
  const batchLimit = Math.max(1, Math.min(200, options?.batchLimit ?? 100))
  const dryRun = Boolean(options?.dryRun)

  const candidates = await store.listCandidateCalls(batchLimit)
  const summary: CallCleanupSummary = {
    scanned: candidates.length,
    deleted: 0,
    skippedActiveOrRinging: 0,
    skippedRetention: 0,
    failed: 0,
    decisions: [],
  }

  for (const call of candidates) {
    const safeId = SAFE_CALL_ID_PATTERN.test(call.id) ? call.id : 'invalid_id'
    const safeStatus = TERMINAL_STATUSES.has(call.status)
      ? call.status
      : call.status === 'ringing' || call.status === 'active'
        ? call.status
        : 'unknown'

    if (safeId === 'invalid_id') {
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: false,
        reason: 'invalid_id',
      }
      summary.decisions.push(decision)
      summary.failed += 1
      options?.logger?.(decision)
      continue
    }

    if (!TERMINAL_STATUSES.has(call.status)) {
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: false,
        reason: 'not_terminal',
      }
      summary.decisions.push(decision)
      summary.skippedActiveOrRinging += 1
      options?.logger?.(decision)
      continue
    }

    if (!Number.isFinite(call.updatedAtMs) || nowMs - call.updatedAtMs < retentionMs) {
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: false,
        reason: 'within_retention',
      }
      summary.decisions.push(decision)
      summary.skippedRetention += 1
      options?.logger?.(decision)
      continue
    }

    if (dryRun) {
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: false,
        reason: 'deleted_terminal',
      }
      summary.decisions.push(decision)
      options?.logger?.(decision)
      continue
    }

    try {
      await store.deleteCallById(safeId)
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: true,
        reason: 'deleted_terminal',
      }
      summary.decisions.push(decision)
      summary.deleted += 1
      options?.logger?.(decision)
    } catch {
      const decision: CallCleanupDecision = {
        callId: safeId,
        status: safeStatus,
        deleted: false,
        reason: 'delete_failed',
      }
      summary.decisions.push(decision)
      summary.failed += 1
      options?.logger?.(decision)
    }
  }

  return summary
}
