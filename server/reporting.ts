import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import {
  buildEvidenceRef,
  classifyReportSeverity,
  isValidReportTargetType,
  MAX_REPORT_BODY_BYTES,
  MAX_REPORT_DETAILS_LENGTH,
  normalizeReportReason,
  SAFE_REPORT_ID_PATTERN,
  sanitizeReportDetails,
  type ReportContextType,
  type ReportReason,
  type ReportReviewStatus,
  type ReportSeverity,
} from '../src/lib/safetyConstants.ts'
import {
  loadFirebaseAppletConfig,
  requireVerifiedFirebaseAuth,
} from './firebaseAuth.ts'
import {
  enforceHttpRateLimit,
  RATE_LIMIT_POLICIES,
} from './rateLimit.ts'
import { isAuthorizedReadinessRequest } from './readiness.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DEFAULT_OUTBOX_FILE = path.resolve(__dirname, '..', '.data', 'moderation-report-outbox.json')

const SUSPICIOUS_HOURLY_THRESHOLD = 5
const SUSPICIOUS_SAME_TARGET_24H_THRESHOLD = 3
const OUTBOX_MAX_ENTRIES = 5_000
const OUTBOX_BASE_BACKOFF_MS = 30_000
const OUTBOX_MAX_BACKOFF_MS = 60 * 60_000
const FIRESTORE_TIMEOUT_MS = 4_000
const SQL_TIMEOUT_MS = 5_000

const VALID_DECISION_STATUSES = new Set<ReportReviewStatus>([
  'in_review',
  'actioned',
  'dismissed',
  'escalated',
])

const VALID_AUDIT_ACTIONS = new Set([
  'ingested',
  'duplicate_linked',
  'flagged_suspicious',
  'triaged',
  'status_changed',
  'warned_user',
  'suspended_user',
  'removed_content',
  'enforcement_requested',
  'enforcement_pending_iam',
  'enforcement_executed',
  'enforcement_failed',
  'dismissed_abusive',
  'escalated',
])

export interface ModerationReportRecord {
  reportId: string
  caseRef: string
  reporterUid: string
  targetUid: string
  targetId: string
  reason: ReportReason
  contextType: ReportContextType
  contextId: string
  evidenceRef: string
  details: string
  reviewStatus: ReportReviewStatus
  severity: ReportSeverity
  idempotencyKey: string
  duplicateOfReportId: string | null
  suspiciousFlag: boolean
  suspiciousReason: string | null
  createdAtIso: string
  updatedAtIso: string
}

export interface ModerationAuditEntry {
  reportId: string
  actorUid: string
  action: string
  previousStatus: string | null
  newStatus: string | null
  notes: string | null
  createdAtIso: string
}

export interface OutboxEntry {
  report: ModerationReportRecord
  attempts: number
  lastError: string | null
  nextRetryAtMs: number
  enqueuedAtIso: string
}

export interface TargetVerificationResult {
  exists: boolean
  authorized: boolean
  code?: 'TARGET_NOT_FOUND' | 'FORBIDDEN_TARGET_ACCESS' | 'TARGET_MISMATCH' | 'VERIFICATION_UNAVAILABLE'
  message?: string
}

export interface ReportTargetVerifier {
  verifyTarget(params: {
    targetType: ReportContextType
    targetId: string
    targetUid: string
    parentContextId?: string
    reporterUid: string
    idToken: string
  }): Promise<TargetVerificationResult>
}

export interface ModerationReportStore {
  readonly kind: 'postgres-rest' | 'memory' | 'unconfigured'
  findByIdempotencyKey(key: string): Promise<ModerationReportRecord | null>
  countRecentByReporter(reporterUid: string, targetUid: string, sinceMs: number): Promise<{
    reporterLastHour: number
    sameTargetLast24h: number
  }>
  upsertReport(record: ModerationReportRecord): Promise<{
    ok: boolean
    duplicate: boolean
    stored: ModerationReportRecord
  }>
  appendAudit(entry: ModerationAuditEntry): Promise<void>
  listReports(params?: { status?: string; severity?: string; limit?: number }): Promise<ModerationReportRecord[]>
  getReportById(reportId: string): Promise<ModerationReportRecord | null>
  updateReportDecision(params: {
    reportId: string
    actorUid: string
    newStatus: ReportReviewStatus
    action: string
    notes: string | null
  }): Promise<{ ok: boolean; report?: ModerationReportRecord; error?: string }>
  listAuditForReport(reportId: string): Promise<ModerationAuditEntry[]>
}

export interface ReportOutboxStore {
  enqueue(record: ModerationReportRecord, lastError: string | null): Promise<void>
  findByIdempotencyKey(key: string): Promise<OutboxEntry | null>
  countRecentByReporter(reporterUid: string, targetUid: string, sinceMs: number): Promise<{
    reporterLastHour: number
    sameTargetLast24h: number
  }>
  listDue(nowMs: number, limit?: number): Promise<OutboxEntry[]>
  listAll(): Promise<OutboxEntry[]>
  markSucceeded(reportId: string): Promise<void>
  markFailed(reportId: string, error: string, nextRetryAtMs: number): Promise<void>
}

// --- Firestore field helpers (caller-scoped REST, zero Admin IAM needed) ---

function readFirestoreString(fields: Record<string, any> | undefined, key: string): string {
  const val = fields?.[key]
  if (val && typeof val.stringValue === 'string') return val.stringValue.trim()
  return ''
}

function readFirestoreStringArray(fields: Record<string, any> | undefined, key: string): string[] {
  const vals = fields?.[key]?.arrayValue?.values
  if (!Array.isArray(vals)) return []
  return vals
    .map((entry: any) => (typeof entry?.stringValue === 'string' ? entry.stringValue.trim() : ''))
    .filter(Boolean)
}

function buildFirestoreDocUrl(relativePath: string): string {
  const cfg = loadFirebaseAppletConfig()
  const encodedDb = encodeURIComponent(cfg.firestoreDatabaseId || '(default)')
  const encodedProject = encodeURIComponent(cfg.projectId)
  const cleanSegments = relativePath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/')
  return `https://firestore.googleapis.com/v1/projects/${encodedProject}/databases/${encodedDb}/documents/${cleanSegments}`
}

export class FirestoreRestReportTargetVerifier implements ReportTargetVerifier {
  private async fetchDoc(
    relativePath: string,
    idToken: string
  ): Promise<{ status: number; fields?: Record<string, any> }> {
    const res = await fetch(buildFirestoreDocUrl(relativePath), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(FIRESTORE_TIMEOUT_MS),
    })
    if (!res.ok) {
      return { status: res.status }
    }
    const json = (await res.json().catch(() => null)) as { fields?: Record<string, any> } | null
    return { status: 200, fields: json?.fields || {} }
  }

  async verifyTarget(params: {
    targetType: ReportContextType
    targetId: string
    targetUid: string
    parentContextId?: string
    reporterUid: string
    idToken: string
  }): Promise<TargetVerificationResult> {
    const { targetType, targetId, targetUid, parentContextId, reporterUid, idToken } = params
    if (!idToken) {
      return {
        exists: false,
        authorized: false,
        code: 'VERIFICATION_UNAVAILABLE',
        message: 'Unable to verify report target without an active session.',
      }
    }

    try {
      if (targetType === 'user') {
        // Never read another user's private /users/{uid}; inspect public travelerDirectory entry only.
        const docRes = await this.fetchDoc(`travelerDirectory/${targetUid}`, idToken)
        if (docRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported user profile was not found.' }
        }
        if (docRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'You do not have access to report this profile.' }
        }
        if (docRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported user right now.' }
        }
        return { exists: true, authorized: true }
      }

      if (targetType === 'post' || targetType === 'reel') {
        const docRes = await this.fetchDoc(`sharedFeed/${targetId}`, idToken)
        if (docRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported content was not found.' }
        }
        if (docRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'You do not have access to this content.' }
        }
        if (docRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported content right now.' }
        }
        const authorUid =
          readFirestoreString(docRes.fields, 'authorUid') ||
          readFirestoreString(docRes.fields, 'authorId') ||
          readFirestoreString(docRes.fields, 'ownerUid')
        if (!authorUid || authorUid !== targetUid) {
          return { exists: true, authorized: false, code: 'TARGET_MISMATCH', message: 'Reported author does not match target content.' }
        }
        return { exists: true, authorized: true }
      }

      if (targetType === 'story') {
        const docRes = await this.fetchDoc(`stories/${targetId}`, idToken)
        if (docRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported story was not found.' }
        }
        if (docRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'You do not have access to this story.' }
        }
        if (docRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported story right now.' }
        }
        const ownerUid = readFirestoreString(docRes.fields, 'ownerUid')
        if (!ownerUid || ownerUid !== targetUid) {
          return { exists: true, authorized: false, code: 'TARGET_MISMATCH', message: 'Reported owner does not match this story.' }
        }
        return { exists: true, authorized: true }
      }

      if (targetType === 'comment') {
        if (!parentContextId || !SAFE_REPORT_ID_PATTERN.test(parentContextId)) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Parent post or reel ID is required to report a comment.' }
        }
        const docRes = await this.fetchDoc(`sharedFeed/${parentContextId}/comments/${targetId}`, idToken)
        if (docRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported comment was not found.' }
        }
        if (docRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'You do not have access to this comment.' }
        }
        if (docRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported comment right now.' }
        }
        const authorUid =
          readFirestoreString(docRes.fields, 'authorUid') ||
          readFirestoreString(docRes.fields, 'authorId')
        if (!authorUid || authorUid !== targetUid) {
          return { exists: true, authorized: false, code: 'TARGET_MISMATCH', message: 'Reported author does not match this comment.' }
        }
        return { exists: true, authorized: true }
      }

      if (targetType === 'message') {
        if (!parentContextId || !SAFE_REPORT_ID_PATTERN.test(parentContextId)) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Conversation ID is required to report a message.' }
        }
        const chatRes = await this.fetchDoc(`chats/${parentContextId}`, idToken)
        if (chatRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Conversation was not found.' }
        }
        if (chatRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Only conversation participants can report messages.' }
        }
        if (chatRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify conversation right now.' }
        }
        const participants = readFirestoreStringArray(chatRes.fields, 'participantUids')
        if (!participants.includes(reporterUid)) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Only conversation participants can report messages.' }
        }
        // Only check message existence and senderUid; NEVER copy or log private message text.
        const msgRes = await this.fetchDoc(`chats/${parentContextId}/messages/${targetId}`, idToken)
        if (msgRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported message was not found.' }
        }
        if (msgRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'You do not have access to this message.' }
        }
        if (msgRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported message right now.' }
        }
        const senderUid = readFirestoreString(msgRes.fields, 'senderUid')
        if (!senderUid || senderUid !== targetUid) {
          return { exists: true, authorized: false, code: 'TARGET_MISMATCH', message: 'Reported sender does not match this message.' }
        }
        return { exists: true, authorized: true }
      }

      if (targetType === 'call') {
        const callRes = await this.fetchDoc(`calls/${targetId}`, idToken)
        if (callRes.status === 404) {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Reported call was not found.' }
        }
        if (callRes.status === 403) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Only call participants can report a call.' }
        }
        if (callRes.status !== 200) {
          return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE', message: 'Unable to verify reported call right now.' }
        }
        const callerUid = readFirestoreString(callRes.fields, 'callerUid')
        const calleeUid = readFirestoreString(callRes.fields, 'calleeUid')
        if (reporterUid !== callerUid && reporterUid !== calleeUid) {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Only call participants can report a call.' }
        }
        return { exists: true, authorized: true }
      }

      return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Unsupported report target type.' }
    } catch {
      return {
        exists: false,
        authorized: false,
        code: 'VERIFICATION_UNAVAILABLE',
        message: 'Unable to verify report target right now.',
      }
    }
  }
}

// --- Durable Outbox Store (file-backed fallback; atomic write, 0600 permissions) ---

export class FileReportOutboxStore implements ReportOutboxStore {
  private readonly filePath: string
  private loaded = false
  private entries = new Map<string, OutboxEntry>()

  constructor(filePath = DEFAULT_OUTBOX_FILE) {
    this.filePath = filePath
  }

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      if (!fs.existsSync(this.filePath)) return
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return
      for (const item of parsed) {
        if (item?.report?.reportId && item?.report?.idempotencyKey) {
          this.entries.set(String(item.report.reportId), item as OutboxEntry)
        }
      }
    } catch {
      this.entries = new Map()
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    }
    while (this.entries.size > OUTBOX_MAX_ENTRIES) {
      const oldestKey = this.entries.keys().next().value
      if (!oldestKey) break
      this.entries.delete(oldestKey)
    }
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`
    fs.writeFileSync(tmpPath, JSON.stringify(Array.from(this.entries.values())), {
      encoding: 'utf8',
      mode: 0o600,
    })
    fs.renameSync(tmpPath, this.filePath)
  }

  async enqueue(record: ModerationReportRecord, lastError: string | null): Promise<void> {
    this.ensureLoaded()
    const existing = await this.findByIdempotencyKey(record.idempotencyKey)
    if (existing) return
    this.entries.set(record.reportId, {
      report: record,
      attempts: lastError ? 1 : 0,
      lastError: lastError ? lastError.slice(0, 240) : null,
      nextRetryAtMs: Date.now() + (lastError ? OUTBOX_BASE_BACKOFF_MS : 0),
      enqueuedAtIso: new Date().toISOString(),
    })
    this.persist()
  }

  async findByIdempotencyKey(key: string): Promise<OutboxEntry | null> {
    this.ensureLoaded()
    for (const entry of this.entries.values()) {
      if (entry.report.idempotencyKey === key) return entry
    }
    return null
  }

  async countRecentByReporter(
    reporterUid: string,
    targetUid: string,
    sinceMs: number
  ): Promise<{ reporterLastHour: number; sameTargetLast24h: number }> {
    this.ensureLoaded()
    const hourAgo = sinceMs - 60 * 60_000
    const dayAgo = sinceMs - 24 * 60 * 60_000
    let reporterLastHour = 0
    let sameTargetLast24h = 0
    for (const entry of this.entries.values()) {
      if (entry.report.reporterUid !== reporterUid) continue
      const ts = Date.parse(entry.report.createdAtIso)
      if (!Number.isFinite(ts)) continue
      if (ts >= hourAgo) reporterLastHour++
      if (ts >= dayAgo && entry.report.targetUid === targetUid) sameTargetLast24h++
    }
    return { reporterLastHour, sameTargetLast24h }
  }

  async listDue(nowMs: number, limit = 50): Promise<OutboxEntry[]> {
    this.ensureLoaded()
    return Array.from(this.entries.values())
      .filter((entry) => entry.nextRetryAtMs <= nowMs)
      .sort((a, b) => a.nextRetryAtMs - b.nextRetryAtMs)
      .slice(0, Math.max(1, limit))
  }

  async listAll(): Promise<OutboxEntry[]> {
    this.ensureLoaded()
    return Array.from(this.entries.values())
  }

  async markSucceeded(reportId: string): Promise<void> {
    this.ensureLoaded()
    if (this.entries.delete(reportId)) {
      this.persist()
    }
  }

  async markFailed(reportId: string, error: string, nextRetryAtMs: number): Promise<void> {
    this.ensureLoaded()
    const entry = this.entries.get(reportId)
    if (!entry) return
    entry.attempts += 1
    entry.lastError = error.slice(0, 240)
    entry.nextRetryAtMs = nextRetryAtMs
    this.entries.set(reportId, entry)
    this.persist()
  }
}

// --- Moderation Report Stores (Postgres REST + Unconfigured + In-Memory for tests) ---

function mapRowToReport(row: any): ModerationReportRecord {
  return {
    reportId: String(row.report_id),
    caseRef: String(row.case_ref || ''),
    reporterUid: String(row.reporter_uid),
    targetUid: String(row.target_uid),
    targetId: String(row.target_id || row.context_id || row.target_uid),
    reason: (normalizeReportReason(row.reason) || 'other') as ReportReason,
    contextType: String(row.context_type) as ReportContextType,
    contextId: String(row.context_id || ''),
    evidenceRef: String(row.evidence_ref || ''),
    details: String(row.details || ''),
    reviewStatus: String(row.review_status || 'pending') as ReportReviewStatus,
    severity: String(row.severity || 'normal') as ReportSeverity,
    idempotencyKey: String(row.idempotency_key || ''),
    duplicateOfReportId: row.duplicate_of_report_id ? String(row.duplicate_of_report_id) : null,
    suspiciousFlag: Boolean(row.suspicious_flag),
    suspiciousReason: row.suspicious_reason ? String(row.suspicious_reason) : null,
    createdAtIso: row.created_at ? String(row.created_at) : new Date().toISOString(),
    updatedAtIso: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  }
}

export class UnconfiguredModerationReportStore implements ModerationReportStore {
  readonly kind = 'unconfigured' as const
  async findByIdempotencyKey(): Promise<ModerationReportRecord | null> {
    return null
  }
  async countRecentByReporter(): Promise<{ reporterLastHour: number; sameTargetLast24h: number }> {
    return { reporterLastHour: 0, sameTargetLast24h: 0 }
  }
  async upsertReport(): Promise<{ ok: boolean; duplicate: boolean; stored: ModerationReportRecord }> {
    throw new Error('Moderation Postgres store is not configured.')
  }
  async appendAudit(): Promise<void> {
    throw new Error('Moderation Postgres store is not configured.')
  }
  async listReports(): Promise<ModerationReportRecord[]> {
    return []
  }
  async getReportById(): Promise<ModerationReportRecord | null> {
    return null
  }
  async updateReportDecision(): Promise<{ ok: boolean; error: string }> {
    return { ok: false, error: 'Moderation Postgres store is not configured.' }
  }
  async listAuditForReport(): Promise<ModerationAuditEntry[]> {
    return []
  }
}

export class InMemoryModerationReportStore implements ModerationReportStore {
  readonly kind = 'memory' as const
  private reports = new Map<string, ModerationReportRecord>()
  private byIdempotency = new Map<string, string>()
  private audits: ModerationAuditEntry[] = []

  async findByIdempotencyKey(key: string): Promise<ModerationReportRecord | null> {
    const id = this.byIdempotency.get(key)
    return id ? this.reports.get(id) || null : null
  }

  async countRecentByReporter(
    reporterUid: string,
    targetUid: string,
    sinceMs: number
  ): Promise<{ reporterLastHour: number; sameTargetLast24h: number }> {
    const hourAgo = sinceMs - 60 * 60_000
    const dayAgo = sinceMs - 24 * 60 * 60_000
    let reporterLastHour = 0
    let sameTargetLast24h = 0
    for (const r of this.reports.values()) {
      if (r.reporterUid !== reporterUid) continue
      const ts = Date.parse(r.createdAtIso)
      if (!Number.isFinite(ts)) continue
      if (ts >= hourAgo) reporterLastHour++
      if (ts >= dayAgo && r.targetUid === targetUid) sameTargetLast24h++
    }
    return { reporterLastHour, sameTargetLast24h }
  }

  async upsertReport(record: ModerationReportRecord): Promise<{
    ok: boolean
    duplicate: boolean
    stored: ModerationReportRecord
  }> {
    const existing = await this.findByIdempotencyKey(record.idempotencyKey)
    if (existing) {
      return { ok: true, duplicate: true, stored: existing }
    }
    this.reports.set(record.reportId, { ...record })
    this.byIdempotency.set(record.idempotencyKey, record.reportId)
    return { ok: true, duplicate: false, stored: { ...record } }
  }

  async appendAudit(entry: ModerationAuditEntry): Promise<void> {
    this.audits.push(Object.freeze({ ...entry }))
  }

  async listReports(params?: { status?: string; severity?: string; limit?: number }): Promise<ModerationReportRecord[]> {
    const limit = Math.min(200, Math.max(1, params?.limit || 50))
    return Array.from(this.reports.values())
      .filter((r) => (!params?.status || r.reviewStatus === params.status) && (!params?.severity || r.severity === params.severity))
      .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
      .slice(0, limit)
  }

  async getReportById(reportId: string): Promise<ModerationReportRecord | null> {
    const found = this.reports.get(reportId)
    return found ? { ...found } : null
  }

  async updateReportDecision(params: {
    reportId: string
    actorUid: string
    newStatus: ReportReviewStatus
    action: string
    notes: string | null
  }): Promise<{ ok: boolean; report?: ModerationReportRecord; error?: string }> {
    const existing = this.reports.get(params.reportId)
    if (!existing) return { ok: false, error: 'Report not found.' }
    const previousStatus = existing.reviewStatus
    const updated: ModerationReportRecord = {
      ...existing,
      reviewStatus: params.newStatus,
      updatedAtIso: new Date().toISOString(),
    }
    this.reports.set(params.reportId, updated)
    await this.appendAudit({
      reportId: params.reportId,
      actorUid: params.actorUid,
      action: params.action,
      previousStatus,
      newStatus: params.newStatus,
      notes: params.notes,
      createdAtIso: updated.updatedAtIso,
    })
    return { ok: true, report: { ...updated } }
  }

  async listAuditForReport(reportId: string): Promise<ModerationAuditEntry[]> {
    return this.audits.filter((a) => a.reportId === reportId)
  }
}

export class PostgresRestModerationReportStore implements ModerationReportStore {
  readonly kind = 'postgres-rest' as const
  private readonly baseUrl: string
  private readonly serviceKey: string

  constructor(baseUrl: string, serviceKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.serviceKey = serviceKey
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      apikey: this.serviceKey,
      Authorization: `Bearer ${this.serviceKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extra,
    }
  }

  async findByIdempotencyKey(key: string): Promise<ModerationReportRecord | null> {
    const url = `${this.baseUrl}/rest/v1/moderation_reports?idempotency_key=eq.${encodeURIComponent(key)}&limit=1`
    const res = await fetch(url, {
      method: 'GET',
      headers: this.headers(),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Moderation SQL lookup failed (HTTP ${res.status})`)
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) && rows[0] ? mapRowToReport(rows[0]) : null
  }

  async countRecentByReporter(
    reporterUid: string,
    targetUid: string,
    sinceMs: number
  ): Promise<{ reporterLastHour: number; sameTargetLast24h: number }> {
    const dayAgoIso = new Date(sinceMs - 24 * 60 * 60_000).toISOString()
    const hourAgoMs = sinceMs - 60 * 60_000
    const url = `${this.baseUrl}/rest/v1/moderation_reports?select=target_uid,created_at&reporter_uid=eq.${encodeURIComponent(reporterUid)}&created_at=gte.${encodeURIComponent(dayAgoIso)}&limit=100`
    const res = await fetch(url, {
      method: 'GET',
      headers: this.headers(),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
    })
    if (!res.ok) {
      return { reporterLastHour: 0, sameTargetLast24h: 0 }
    }
    const rows = (await res.json()) as any[]
    let reporterLastHour = 0
    let sameTargetLast24h = 0
    for (const row of Array.isArray(rows) ? rows : []) {
      const ts = Date.parse(String(row.created_at || ''))
      if (Number.isFinite(ts) && ts >= hourAgoMs) reporterLastHour++
      if (String(row.target_uid || '') === targetUid) sameTargetLast24h++
    }
    return { reporterLastHour, sameTargetLast24h }
  }

  async upsertReport(record: ModerationReportRecord): Promise<{
    ok: boolean
    duplicate: boolean
    stored: ModerationReportRecord
  }> {
    const existing = await this.findByIdempotencyKey(record.idempotencyKey)
    if (existing) {
      return { ok: true, duplicate: true, stored: existing }
    }

    const rowPayload = {
      report_id: record.reportId,
      case_ref: record.caseRef,
      reporter_uid: record.reporterUid,
      target_uid: record.targetUid,
      target_id: record.targetId,
      reason: record.reason,
      context_type: record.contextType,
      context_id: record.contextId || null,
      evidence_ref: record.evidenceRef,
      details: record.details || null,
      review_status: record.reviewStatus,
      severity: record.severity,
      idempotency_key: record.idempotencyKey,
      duplicate_of_report_id: record.duplicateOfReportId,
      suspicious_flag: record.suspiciousFlag,
      suspicious_reason: record.suspiciousReason,
      created_at: record.createdAtIso,
      updated_at: record.updatedAtIso,
      ingested_at: new Date().toISOString(),
    }

    const res = await fetch(`${this.baseUrl}/rest/v1/moderation_reports?on_conflict=idempotency_key`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'resolution=ignore-duplicates,return=representation' }),
      body: JSON.stringify(rowPayload),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
    })

    if (!res.ok) {
      throw new Error(`Moderation SQL insert failed (HTTP ${res.status})`)
    }
    const inserted = (await res.json()) as any[]
    if (!Array.isArray(inserted) || inserted.length === 0) {
      const winner = await this.findByIdempotencyKey(record.idempotencyKey)
      if (winner) {
        return { ok: true, duplicate: true, stored: winner }
      }
      return { ok: true, duplicate: true, stored: record }
    }
    return { ok: true, duplicate: false, stored: mapRowToReport(inserted[0]) }
  }

  async appendAudit(entry: ModerationAuditEntry): Promise<void> {
    const res = await fetch(`${this.baseUrl}/rest/v1/moderation_audit_log`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({
        report_id: entry.reportId,
        actor_uid: entry.actorUid,
        action: entry.action,
        previous_status: entry.previousStatus,
        new_status: entry.newStatus,
        notes: entry.notes,
        created_at: entry.createdAtIso,
      }),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
    })
    if (!res.ok) {
      throw new Error(`Moderation audit append failed (HTTP ${res.status})`)
    }
  }

  async listReports(params?: { status?: string; severity?: string; limit?: number }): Promise<ModerationReportRecord[]> {
    const limit = Math.min(200, Math.max(1, params?.limit || 50))
    const filters: string[] = [`order=created_at.desc`, `limit=${limit}`]
    if (params?.status) filters.push(`review_status=eq.${encodeURIComponent(params.status)}`)
    if (params?.severity) filters.push(`severity=eq.${encodeURIComponent(params.severity)}`)
    const res = await fetch(`${this.baseUrl}/rest/v1/moderation_reports?${filters.join('&')}`, {
      method: 'GET',
      headers: this.headers(),
      signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Moderation SQL list failed (HTTP ${res.status})`)
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapRowToReport) : []
  }

  async getReportById(reportId: string): Promise<ModerationReportRecord | null> {
    const res = await fetch(
      `${this.baseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(reportId)}&limit=1`,
      {
        method: 'GET',
        headers: this.headers(),
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      }
    )
    if (!res.ok) throw new Error(`Moderation SQL get failed (HTTP ${res.status})`)
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) && rows[0] ? mapRowToReport(rows[0]) : null
  }

  async updateReportDecision(params: {
    reportId: string
    actorUid: string
    newStatus: ReportReviewStatus
    action: string
    notes: string | null
  }): Promise<{ ok: boolean; report?: ModerationReportRecord; error?: string }> {
    const existing = await this.getReportById(params.reportId)
    if (!existing) return { ok: false, error: 'Report not found.' }
    const nowIso = new Date().toISOString()
    const res = await fetch(
      `${this.baseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(params.reportId)}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify({
          review_status: params.newStatus,
          assigned_admin_uid: params.actorUid,
          updated_at: nowIso,
        }),
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      }
    )
    if (!res.ok) return { ok: false, error: `Moderation SQL update failed (HTTP ${res.status})` }
    const rows = (await res.json()) as any[]
    const updated = Array.isArray(rows) && rows[0] ? mapRowToReport(rows[0]) : { ...existing, reviewStatus: params.newStatus, updatedAtIso: nowIso }
    await this.appendAudit({
      reportId: params.reportId,
      actorUid: params.actorUid,
      action: params.action,
      previousStatus: existing.reviewStatus,
      newStatus: params.newStatus,
      notes: params.notes,
      createdAtIso: nowIso,
    })
    return { ok: true, report: updated }
  }

  async listAuditForReport(reportId: string): Promise<ModerationAuditEntry[]> {
    const res = await fetch(
      `${this.baseUrl}/rest/v1/moderation_audit_log?report_id=eq.${encodeURIComponent(reportId)}&order=created_at.asc`,
      {
        method: 'GET',
        headers: this.headers(),
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      }
    )
    if (!res.ok) throw new Error(`Moderation audit list failed (HTTP ${res.status})`)
    const rows = (await res.json()) as any[]
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      reportId: String(row.report_id),
      actorUid: String(row.actor_uid),
      action: String(row.action),
      previousStatus: row.previous_status ? String(row.previous_status) : null,
      newStatus: row.new_status ? String(row.new_status) : null,
      notes: row.notes ? String(row.notes) : null,
      createdAtIso: String(row.created_at || ''),
    }))
  }
}

export function createDefaultModerationReportStore(): ModerationReportStore {
  const pgUrl = String(process.env.CREDENTIALS_STORE_URL || process.env.SUPABASE_URL || '').trim()
  const pgKey = String(
    process.env.CREDENTIALS_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim()
  if (pgUrl.startsWith('https://') && pgKey) {
    return new PostgresRestModerationReportStore(pgUrl, pgKey)
  }
  return new UnconfiguredModerationReportStore()
}

// --- Report ID, Case Reference, and Idempotency helpers ---

function generateReportId(): string {
  return `rpt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`
}

function generateCaseRef(now: Date): string {
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const code = crypto.randomBytes(4).toString('hex').toUpperCase()
  return `CASE-${y}${m}${d}-${code}`
}

export function computeReportIdempotencyKey(params: {
  reporterUid: string
  contextType: ReportContextType
  targetId: string
  parentContextId: string
  reason: ReportReason
  now?: Date
}): string {
  const now = params.now || new Date()
  const dayBucket = now.toISOString().slice(0, 10)
  return crypto
    .createHash('sha256')
    .update(
      `${params.reporterUid}|${params.contextType}|${params.targetId}|${params.parentContextId}|${params.reason}|${dayBucket}`
    )
    .digest('hex')
}

function safeLogReportEvent(event: string, meta: Record<string, unknown>): void {
  // Never log details, private message contents, credentials, or reporter/target PII beyond opaque IDs.
  console.info(JSON.stringify({ scope: 'safety_reporting', event, ...meta }))
}

export async function reconcileReportOutbox(params: {
  store: ModerationReportStore
  outbox: ReportOutboxStore
  limit?: number
  nowMs?: number
}): Promise<{ processed: number; ingested: number; duplicates: number; failed: number; remaining: number }> {
  const { store, outbox, limit = 50 } = params
  const nowMs = params.nowMs ?? Date.now()
  if (store.kind === 'unconfigured') {
    const all = await outbox.listAll()
    return { processed: 0, ingested: 0, duplicates: 0, failed: 0, remaining: all.length }
  }
  const due = await outbox.listDue(nowMs, limit)
  let ingested = 0
  let duplicates = 0
  let failed = 0

  for (const entry of due) {
    try {
      const result = await store.upsertReport(entry.report)
      if (!result.duplicate) {
        await store.appendAudit({
          reportId: result.stored.reportId,
          actorUid: 'system:outbox_reconciler',
          action: 'ingested',
          previousStatus: null,
          newStatus: result.stored.reviewStatus,
          notes: 'Ingested from retryable outbox.',
          createdAtIso: new Date(nowMs).toISOString(),
        })
        if (result.stored.suspiciousFlag) {
          await store.appendAudit({
            reportId: result.stored.reportId,
            actorUid: 'system:abuse_detector',
            action: 'flagged_suspicious',
            previousStatus: result.stored.reviewStatus,
            newStatus: result.stored.reviewStatus,
            notes: result.stored.suspiciousReason,
            createdAtIso: new Date(nowMs).toISOString(),
          })
        }
        ingested += 1
      } else {
        duplicates += 1
      }
      await outbox.markSucceeded(entry.report.reportId)
    } catch (err: any) {
      failed += 1
      const backoff = Math.min(
        OUTBOX_MAX_BACKOFF_MS,
        OUTBOX_BASE_BACKOFF_MS * Math.pow(2, Math.min(entry.attempts, 7))
      )
      await outbox.markFailed(
        entry.report.reportId,
        String(err?.message || 'Ingestion retry failed'),
        nowMs + backoff
      )
    }
  }

  const remaining = (await outbox.listAll()).length
  return { processed: due.length, ingested, duplicates, failed, remaining }
}

export interface ReportingRouterOptions {
  store?: ModerationReportStore
  outbox?: ReportOutboxStore
  targetVerifier?: ReportTargetVerifier
  adminToken?: string
  requireDurableStore?: boolean
}

export function isDurableReportingRequired(): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    String(process.env.REQUIRE_PRODUCTION_READINESS || '').toLowerCase() === 'true'
  )
}

export function createReportingRouter(options: ReportingRouterOptions = {}): express.Router {
  const router = express.Router()
  const store = options.store || createDefaultModerationReportStore()
  const outbox = options.outbox || new FileReportOutboxStore()
  const targetVerifier = options.targetVerifier || new FirestoreRestReportTargetVerifier()
  const requireDurableStore = options.requireDurableStore ?? isDurableReportingRequired()

  const requireAdminOpsToken = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const authorized = isAuthorizedReadinessRequest({
      authorizationHeader: req.headers.authorization,
      tokenHeader: req.headers['x-readiness-token'],
      expectedToken: options.adminToken,
    })
    if (!authorized) {
      res.status(403).json({
        code: 'FORBIDDEN',
        error: 'Moderation operations token is required.',
      })
      return
    }
    next()
  }

  // POST /api/reports — Authenticated user report submission
  router.post('/reports', requireVerifiedFirebaseAuth, async (req, res) => {
    const user = req.authUser!
    const body = req.body

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', error: 'Invalid report payload.' })
    }

    let serializedSize = 0
    try {
      serializedSize = Buffer.byteLength(JSON.stringify(body), 'utf8')
    } catch {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', error: 'Invalid report payload.' })
    }
    if (serializedSize > MAX_REPORT_BODY_BYTES) {
      return res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: `Report payload exceeds the ${MAX_REPORT_BODY_BYTES}-byte limit.`,
      })
    }

    // Explicitly reject any attempt to forge reporterUid; never trust client-supplied reporter identity.
    if (
      body.reporterUid !== undefined &&
      (typeof body.reporterUid !== 'string' || body.reporterUid.trim() !== user.uid)
    ) {
      return res.status(403).json({
        code: 'FORBIDDEN_REPORTER_MISMATCH',
        error: 'Reporter identity must match your authenticated account.',
      })
    }

    // Per-user reporting rate limits (hourly + daily)
    const rateOk = await enforceHttpRateLimit(
      req,
      res,
      [
        { policy: RATE_LIMIT_POLICIES.reportsPerHour(), key: user.uid },
        { policy: RATE_LIMIT_POLICIES.reportsPerDay(), key: user.uid },
      ],
      'Reporting limit reached.'
    )
    if (!rateOk) return

    // Validate target type & category
    const rawTargetType = body.targetType ?? body.contextType
    if (!isValidReportTargetType(rawTargetType)) {
      return res.status(400).json({
        code: 'INVALID_TARGET_TYPE',
        error: 'Unsupported report target type.',
      })
    }
    const contextType: ReportContextType = rawTargetType

    const normalizedReason = normalizeReportReason(body.reason)
    if (!normalizedReason) {
      return res.status(400).json({
        code: 'INVALID_CATEGORY',
        error: 'Please select a valid report category.',
      })
    }

    const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : ''
    if (!SAFE_REPORT_ID_PATTERN.test(targetUid)) {
      return res.status(400).json({
        code: 'INVALID_TARGET',
        error: 'Valid target user identifier is required.',
      })
    }
    if (targetUid === user.uid) {
      return res.status(400).json({
        code: 'INVALID_TARGET',
        error: 'You cannot report your own account or content.',
      })
    }

    const rawTargetId =
      body.targetId !== undefined
        ? body.targetId
        : contextType === 'user'
          ? targetUid
          : body.contextId
    const targetId = typeof rawTargetId === 'string' ? rawTargetId.trim() : ''
    if (!SAFE_REPORT_ID_PATTERN.test(targetId)) {
      return res.status(400).json({
        code: 'INVALID_TARGET',
        error: 'Valid target identifier is required.',
      })
    }

    const rawParentContextId =
      typeof body.parentContextId === 'string' ? body.parentContextId.trim() : ''
    if ((contextType === 'comment' || contextType === 'message') && !SAFE_REPORT_ID_PATTERN.test(rawParentContextId)) {
      return res.status(400).json({
        code: 'INVALID_PARENT_CONTEXT',
        error:
          contextType === 'message'
            ? 'Conversation ID is required to report a message.'
            : 'Parent post or reel ID is required to report a comment.',
      })
    }

    if (body.details !== undefined && typeof body.details !== 'string') {
      return res.status(400).json({
        code: 'INVALID_DETAILS',
        error: 'Explanation must be text.',
      })
    }
    if (typeof body.details === 'string' && body.details.length > MAX_REPORT_DETAILS_LENGTH) {
      return res.status(400).json({
        code: 'DETAILS_TOO_LONG',
        error: `Explanation must be ${MAX_REPORT_DETAILS_LENGTH} characters or fewer.`,
      })
    }
    const details = sanitizeReportDetails(body.details)

    // Verify target exists & reporter has legitimate access (zero Admin IAM required)
    const verification = await targetVerifier.verifyTarget({
      targetType: contextType,
      targetId,
      targetUid,
      parentContextId: rawParentContextId || undefined,
      reporterUid: user.uid,
      idToken: user.idToken,
    })

    if (!verification.exists || !verification.authorized) {
      const status =
        verification.code === 'FORBIDDEN_TARGET_ACCESS'
          ? 403
          : verification.code === 'TARGET_MISMATCH'
            ? 400
            : verification.code === 'VERIFICATION_UNAVAILABLE'
              ? 503
              : 404
      return res.status(status).json({
        code: verification.code || 'TARGET_NOT_FOUND',
        error: verification.message || 'Unable to verify the reported target.',
      })
    }

    const now = new Date()
    const nowIso = now.toISOString()
    const idempotencyKey = computeReportIdempotencyKey({
      reporterUid: user.uid,
      contextType,
      targetId,
      parentContextId: rawParentContextId,
      reason: normalizedReason,
      now,
    })

    // Duplicate detection (check active SQL store + retryable outbox)
    try {
      const existingSql =
        store.kind !== 'unconfigured' ? await store.findByIdempotencyKey(idempotencyKey) : null
      if (existingSql) {
        safeLogReportEvent('report_duplicate', {
          reportId: existingSql.reportId,
          caseRef: existingSql.caseRef,
          targetType: contextType,
          reason: normalizedReason,
        })
        return res.status(200).json({
          ok: true,
          reportId: existingSql.reportId,
          caseRef: existingSql.caseRef,
          status: existingSql.reviewStatus,
          severity: existingSql.severity,
          duplicate: true,
          ingestionStatus: 'ingested',
        })
      }
    } catch {
      // Proceed to check outbox cleanly if SQL is temporarily unavailable.
    }

    const existingOutbox = await outbox.findByIdempotencyKey(idempotencyKey)
    if (existingOutbox) {
      safeLogReportEvent('report_duplicate_outbox', {
        reportId: existingOutbox.report.reportId,
        caseRef: existingOutbox.report.caseRef,
        targetType: contextType,
        reason: normalizedReason,
      })
      return res.status(200).json({
        ok: true,
        reportId: existingOutbox.report.reportId,
        caseRef: existingOutbox.report.caseRef,
        status: existingOutbox.report.reviewStatus,
        severity: existingOutbox.report.severity,
        duplicate: true,
        ingestionStatus: 'queued_outbox',
      })
    }

    // Suspicious repeated-report detection (NEVER auto-punishes the reported user)
    let reporterLastHour = 0
    let sameTargetLast24h = 0
    try {
      if (store.kind !== 'unconfigured') {
        const sqlCounts = await store.countRecentByReporter(user.uid, targetUid, now.getTime())
        reporterLastHour += sqlCounts.reporterLastHour
        sameTargetLast24h += sqlCounts.sameTargetLast24h
      }
    } catch {
      // Non-fatal during outage
    }
    const outboxCounts = await outbox.countRecentByReporter(user.uid, targetUid, now.getTime())
    reporterLastHour += outboxCounts.reporterLastHour
    sameTargetLast24h += outboxCounts.sameTargetLast24h

    let suspiciousFlag = false
    let suspiciousReason: string | null = null
    if (reporterLastHour >= SUSPICIOUS_HOURLY_THRESHOLD) {
      suspiciousFlag = true
      suspiciousReason = 'high_volume_reporter'
    } else if (sameTargetLast24h >= SUSPICIOUS_SAME_TARGET_24H_THRESHOLD) {
      suspiciousFlag = true
      suspiciousReason = 'repeated_same_target'
    }

    const reportRecord: ModerationReportRecord = {
      reportId: generateReportId(),
      caseRef: generateCaseRef(now),
      reporterUid: user.uid,
      targetUid,
      targetId,
      reason: normalizedReason,
      contextType,
      contextId: rawParentContextId || targetId,
      evidenceRef: buildEvidenceRef({
        targetType: contextType,
        targetId,
        targetUid,
        parentContextId: rawParentContextId || undefined,
      }),
      details,
      reviewStatus: 'pending',
      severity: classifyReportSeverity(normalizedReason),
      idempotencyKey,
      duplicateOfReportId: null,
      suspiciousFlag,
      suspiciousReason,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    }

    // Primary ingestion to Postgres SQL; fallback to durable retryable outbox on outage/unconfigured.
    if (store.kind !== 'unconfigured') {
      try {
        const result = await store.upsertReport(reportRecord)
        if (!result.duplicate) {
          try {
            await store.appendAudit({
              reportId: result.stored.reportId,
              actorUid: 'system:api_reports',
              action: 'ingested',
              previousStatus: null,
              newStatus: result.stored.reviewStatus,
              notes: 'Report validated and ingested via authenticated API.',
              createdAtIso: nowIso,
            })
            if (suspiciousFlag) {
              await store.appendAudit({
                reportId: result.stored.reportId,
                actorUid: 'system:abuse_detector',
                action: 'flagged_suspicious',
                previousStatus: result.stored.reviewStatus,
                newStatus: result.stored.reviewStatus,
                notes: suspiciousReason,
                createdAtIso: nowIso,
              })
            }
          } catch {
            // Report row is already durably persisted in PostgreSQL; surface a structured audit warning
            // without returning a misleading 503 that encourages duplicate retries.
            safeLogReportEvent('report_audit_append_failed', {
              reportId: result.stored.reportId,
              caseRef: result.stored.caseRef,
              targetType: contextType,
              reason: normalizedReason,
            })
          }
        }
        safeLogReportEvent('report_ingested', {
          reportId: result.stored.reportId,
          caseRef: result.stored.caseRef,
          targetType: contextType,
          reason: normalizedReason,
          severity: result.stored.severity,
          suspiciousFlag: result.stored.suspiciousFlag,
          duplicate: result.duplicate,
        })
        return res.status(result.duplicate ? 200 : 201).json({
          ok: true,
          reportId: result.stored.reportId,
          caseRef: result.stored.caseRef,
          status: result.stored.reviewStatus,
          severity: result.stored.severity,
          duplicate: result.duplicate,
          ingestionStatus: 'ingested',
        })
      } catch (err: any) {
        if (requireDurableStore) {
          safeLogReportEvent('report_rejected_storage_unavailable', {
            reportId: reportRecord.reportId,
            caseRef: reportRecord.caseRef,
            targetType: contextType,
            reason: normalizedReason,
            severity: reportRecord.severity,
            reasonCode: 'sql_unavailable_prod',
          })
          res.setHeader('Retry-After', '30')
          return res.status(503).json({
            ok: false,
            code: 'DURABLE_STORAGE_UNAVAILABLE',
            retryable: true,
            error: 'Safety reporting storage is temporarily unavailable. Please retry shortly.',
          })
        }
        await outbox.enqueue(reportRecord, String(err?.message || 'SQL ingestion error'))
        safeLogReportEvent('report_queued_outbox', {
          reportId: reportRecord.reportId,
          caseRef: reportRecord.caseRef,
          targetType: contextType,
          reason: normalizedReason,
          severity: reportRecord.severity,
          suspiciousFlag,
          reasonCode: 'sql_unavailable',
        })
        return res.status(202).json({
          ok: true,
          reportId: reportRecord.reportId,
          caseRef: reportRecord.caseRef,
          status: reportRecord.reviewStatus,
          severity: reportRecord.severity,
          duplicate: false,
          queued: true,
          durable: false,
          ingestionStatus: 'queued_outbox',
        })
      }
    }

    if (requireDurableStore) {
      safeLogReportEvent('report_rejected_storage_unconfigured', {
        reportId: reportRecord.reportId,
        caseRef: reportRecord.caseRef,
        targetType: contextType,
        reason: normalizedReason,
        severity: reportRecord.severity,
        reasonCode: 'sql_unconfigured_prod',
      })
      res.setHeader('Retry-After', '30')
      return res.status(503).json({
        ok: false,
        code: 'DURABLE_STORAGE_UNAVAILABLE',
        retryable: true,
        error: 'Safety reporting storage is temporarily unavailable. Please retry shortly.',
      })
    }

    await outbox.enqueue(reportRecord, 'Moderation SQL store not configured')
    safeLogReportEvent('report_queued_outbox', {
      reportId: reportRecord.reportId,
      caseRef: reportRecord.caseRef,
      targetType: contextType,
      reason: normalizedReason,
      severity: reportRecord.severity,
      suspiciousFlag,
      reasonCode: 'sql_unconfigured',
    })
    return res.status(202).json({
      ok: true,
      reportId: reportRecord.reportId,
      caseRef: reportRecord.caseRef,
      status: reportRecord.reviewStatus,
      severity: reportRecord.severity,
      duplicate: false,
      queued: true,
      durable: false,
      ingestionStatus: 'queued_outbox',
    })
  })

  // Ordinary users must NEVER read/edit/delete reports via client-facing HTTP routes
  router.get('/reports', (_req, res) => {
    res.status(403).json({ code: 'FORBIDDEN', error: 'Moderation queue access is restricted.' })
  })
  router.all('/reports/:reportId', (_req, res) => {
    res.status(403).json({ code: 'FORBIDDEN', error: 'Reports cannot be read, edited, or deleted after submission.' })
  })

  // --- Protected Server-Side Moderation Operations Endpoints (READINESS_ADMIN_TOKEN gated) ---

  router.get('/admin/reports', requireAdminOpsToken, async (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined
      const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : undefined
      const rawLimit = Number(req.query.limit)
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.round(rawLimit)) : 50
      const pendingOutbox = await outbox.listAll()
      const reports =
        store.kind !== 'unconfigured' ? await store.listReports({ status, severity, limit }) : []
      return res.json({
        storeBackend: store.kind,
        reports,
        pendingOutboxCount: pendingOutbox.length,
      })
    } catch {
      return res.status(503).json({ code: 'STORE_UNAVAILABLE', error: 'Unable to load moderation queue.' })
    }
  })

  router.post('/admin/reports/:reportId/decision', requireAdminOpsToken, async (req, res) => {
    const reportId = String(req.params.reportId || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(reportId)) {
      return res.status(400).json({ code: 'INVALID_ID', error: 'Valid reportId is required.' })
    }
    const newStatus = String(req.body?.status || '').trim() as ReportReviewStatus
    const action = String(req.body?.action || 'status_changed').trim()
    const actorUid = String(req.body?.actorUid || 'ops:admin_token').trim().slice(0, 128)
    const notes = typeof req.body?.notes === 'string' ? sanitizeReportDetails(req.body.notes) : null

    if (!VALID_DECISION_STATUSES.has(newStatus)) {
      return res.status(400).json({ code: 'INVALID_STATUS', error: 'Unsupported moderation status transition.' })
    }
    if (!VALID_AUDIT_ACTIONS.has(action)) {
      return res.status(400).json({ code: 'INVALID_ACTION', error: 'Unsupported moderation action.' })
    }
    if (store.kind === 'unconfigured') {
      return res.status(503).json({ code: 'STORE_UNAVAILABLE', error: 'Moderation Postgres store is not configured.' })
    }

    try {
      const result = await store.updateReportDecision({
        reportId,
        actorUid,
        newStatus,
        action,
        notes,
      })
      if (!result.ok) {
        return res.status(result.error === 'Report not found.' ? 404 : 503).json({
          code: 'DECISION_FAILED',
          error: result.error || 'Unable to update report decision.',
        })
      }
      safeLogReportEvent('report_decision', {
        reportId,
        newStatus,
        action,
      })
      return res.json({ ok: true, report: result.report })
    } catch {
      return res.status(503).json({ code: 'STORE_UNAVAILABLE', error: 'Unable to record moderation decision.' })
    }
  })

  router.post('/admin/reports/reconcile', requireAdminOpsToken, async (req, res) => {
    const rawLimit = Number(req.body?.limit)
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.round(rawLimit)) : 50
    const summary = await reconcileReportOutbox({ store, outbox, limit })
    safeLogReportEvent('outbox_reconciled', summary)
    return res.json({ ok: true, storeBackend: store.kind, ...summary })
  })

  return router
}
