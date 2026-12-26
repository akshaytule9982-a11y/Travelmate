import crypto from 'node:crypto'
import express from 'express'
import {
  canTransitionCaseStatus,
  isTerminalCaseStatus,
  isValidReportTargetType,
  MAX_REPORT_DETAILS_LENGTH,
  MAX_TEMP_RESTRICTION_HOURS,
  MODERATOR_ROLES,
  normalizeReportReason,
  REPORT_SEVERITIES,
  SAFE_REPORT_ID_PATTERN,
  sanitizeReportDetails,
  type ModerationActionKind,
  type ModeratorRole,
  type ReportContextType,
  type ReportReason,
  type ReportReviewStatus,
  type ReportSeverity,
} from '../src/lib/safetyConstants.ts'
import {
  requireVerifiedFirebaseAuth,
  type VerifiedAuthUser,
} from './firebaseAuth.ts'
import { enforceHttpRateLimit, RATE_LIMIT_POLICIES } from './rateLimit.ts'
import {
  computeEnforcementIdempotencyKey,
  createDefaultContentRemovalExecutor,
  type ContentRemovalExecutor,
} from './contentEnforcement.ts'
import type { EnforcementStatus } from '../src/lib/safetyConstants.ts'

const SQL_TIMEOUT_MS = 6_000
const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100
const MAX_RELATED_REPORTS = 20

const ROLE_RANK: Record<ModeratorRole, number> = {
  viewer: 1,
  moderator: 2,
  senior_moderator: 3,
}

const SEVERITY_RANK: Record<ReportSeverity, number> = {
  low: 1,
  normal: 2,
  high: 3,
  critical: 4,
}

const VALID_ACTIONS = new Set<ModerationActionKind>([
  'start_review',
  'assign',
  'resolve',
  'reject',
  'escalate',
  'remove_content',
  'warn_user',
  'temp_restrict',
])

const VALID_AUDIT_SCOPES = new Set(['report', 'evidence', 'enforcement', 'moderator'])

const SAFE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AdminModerationReport {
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
  assignedAdminUid: string | null
  suspiciousFlag: boolean
  suspiciousReason: string | null
  duplicateOfReportId: string | null
  version: number
  resolutionReason: string | null
  resolvedAtIso: string | null
  enforcementAction: 'none' | 'warning_issued' | 'content_removed' | 'temp_restricted' | null
  createdAtIso: string
  updatedAtIso: string
}

export interface AdminModerationAuditEntry {
  id?: string | number
  reportId: string | null
  caseRef: string | null
  eventScope: 'report' | 'evidence' | 'enforcement' | 'moderator'
  actorUid: string
  targetUid: string | null
  action: string
  previousStatus: string | null
  newStatus: string | null
  notes: string | null
  createdAtIso: string
}

export interface ModeratorRecord {
  uid: string
  email: string | null
  displayName: string | null
  role: ModeratorRole
  status: 'active' | 'revoked'
  addedByUid: string
  createdAtIso: string
  updatedAtIso: string
}

export interface ModerationUserActionRecord {
  actionId: string
  reportId: string | null
  targetUid: string
  targetType: ReportContextType
  targetId: string
  actionType: 'warning_issued' | 'content_removed' | 'temp_restricted'
  reason: string
  actorUid: string
  expiresAtIso: string | null
  status: 'active' | 'expired' | 'reversed'
  enforcementStatus?: EnforcementStatus
  upstreamPath?: string | null
  errorCode?: string | null
  errorMessage?: string | null
  attemptCount?: number
  executedAtIso?: string | null
  idempotencyKey?: string | null
  createdAtIso: string
  updatedAtIso?: string
}

export interface ModerationOverviewStats {
  totalPending: number
  urgent: number
  underReview: number
  resolved: number
  rejected: number
  escalated: number
  receivedToday: number
  avgResolutionHours: number | null
  resolvedSampleCount: number
  storeConfigured: boolean
  storeBackend: 'postgres-rest' | 'memory' | 'unconfigured'
}

export interface ListReportsQuery {
  search?: string
  category?: string
  severity?: string
  status?: string
  dateFrom?: string
  dateTo?: string
  sort?: 'newest' | 'oldest' | 'severity'
  page: number
  pageSize: number
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface ListAuditQuery {
  eventScope?: string
  reportId?: string
  actorUid?: string
  page: number
  pageSize: number
}

export interface ModeratorPrincipal {
  uid: string
  email: string
  role: ModeratorRole
  source: 'database' | 'env_bootstrap'
}

export class StoreError extends Error {
  readonly code: 'UNCONFIGURED' | 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION' | 'FORBIDDEN' | 'UNAVAILABLE'
  readonly status: number

  constructor(
    code: StoreError['code'],
    message: string,
    status: number
  ) {
    super(message)
    this.name = 'StoreError'
    this.code = code
    this.status = status
  }
}

export interface AdminModerationStore {
  readonly kind: 'postgres-rest' | 'memory' | 'unconfigured'
  getOverviewStats(now?: Date): Promise<ModerationOverviewStats>
  listReports(query: ListReportsQuery): Promise<PaginatedResult<AdminModerationReport>>
  getReportById(reportId: string): Promise<AdminModerationReport | null>
  listRelatedReports(report: AdminModerationReport, limit?: number): Promise<AdminModerationReport[]>
  listAudit(query: ListAuditQuery): Promise<PaginatedResult<AdminModerationAuditEntry>>
  listAuditForReport(reportId: string): Promise<AdminModerationAuditEntry[]>
  listUserActionsForReport(reportId: string): Promise<ModerationUserActionRecord[]>
  listUserActionsForTarget(targetUid: string): Promise<ModerationUserActionRecord[]>
  appendAudit(entry: Omit<AdminModerationAuditEntry, 'id'>): Promise<void>
  applyReportMutation(params: {
    reportId: string
    expectedVersion: number
    patch: {
      reviewStatus?: ReportReviewStatus
      assignedAdminUid?: string | null
      resolutionReason?: string | null
      resolvedAtIso?: string | null
      enforcementAction?: 'none' | 'warning_issued' | 'content_removed' | 'temp_restricted' | null
    }
    audit: Omit<AdminModerationAuditEntry, 'id'>
    userAction?: Omit<ModerationUserActionRecord, 'createdAtIso'>
  }): Promise<AdminModerationReport>
  getModeratorByUid(uid: string): Promise<ModeratorRecord | null>
  listModerators(): Promise<ModeratorRecord[]>
  upsertModerator(record: ModeratorRecord, audit: Omit<AdminModerationAuditEntry, 'id'>): Promise<ModeratorRecord>
  countActiveSeniorModerators(): Promise<number>
  updateUserActionEnforcement(params: {
    actionId: string
    enforcementStatus: EnforcementStatus
    upstreamPath: string | null
    errorCode: string | null
    errorMessage: string | null
    attemptCount: number
    executedAtIso: string | null
    audit: Omit<AdminModerationAuditEntry, 'id'>
  }): Promise<ModerationUserActionRecord>
}

// --- Row mappers ---

function mapReportRow(row: any): AdminModerationReport {
  return {
    reportId: String(row.report_id),
    caseRef: String(row.case_ref || ''),
    reporterUid: String(row.reporter_uid || ''),
    targetUid: String(row.target_uid || ''),
    targetId: String(row.target_id || row.context_id || row.target_uid || ''),
    reason: (normalizeReportReason(row.reason) || 'other') as ReportReason,
    contextType: (isValidReportTargetType(row.context_type) ? row.context_type : 'user') as ReportContextType,
    contextId: String(row.context_id || ''),
    evidenceRef: String(row.evidence_ref || ''),
    details: String(row.details || ''),
    reviewStatus: String(row.review_status || 'pending') as ReportReviewStatus,
    severity: String(row.severity || 'normal') as ReportSeverity,
    assignedAdminUid: row.assigned_admin_uid ? String(row.assigned_admin_uid) : null,
    suspiciousFlag: Boolean(row.suspicious_flag),
    suspiciousReason: row.suspicious_reason ? String(row.suspicious_reason) : null,
    duplicateOfReportId: row.duplicate_of_report_id ? String(row.duplicate_of_report_id) : null,
    version: Math.max(1, Number(row.version) || 1),
    resolutionReason: row.resolution_reason ? String(row.resolution_reason) : null,
    resolvedAtIso: row.resolved_at ? String(row.resolved_at) : null,
    enforcementAction: row.enforcement_action ? row.enforcement_action : null,
    createdAtIso: String(row.created_at || ''),
    updatedAtIso: String(row.updated_at || ''),
  }
}

function mapAuditRow(row: any): AdminModerationAuditEntry {
  return {
    id: row.id ?? undefined,
    reportId: row.report_id ? String(row.report_id) : null,
    caseRef: row.case_ref ? String(row.case_ref) : null,
    eventScope: VALID_AUDIT_SCOPES.has(String(row.event_scope))
      ? (String(row.event_scope) as AdminModerationAuditEntry['eventScope'])
      : 'report',
    actorUid: String(row.actor_uid || ''),
    targetUid: row.target_uid ? String(row.target_uid) : null,
    action: String(row.action || ''),
    previousStatus: row.previous_status ? String(row.previous_status) : null,
    newStatus: row.new_status ? String(row.new_status) : null,
    notes: row.notes ? String(row.notes) : null,
    createdAtIso: String(row.created_at || ''),
  }
}

function mapModeratorRow(row: any): ModeratorRecord {
  const role = MODERATOR_ROLES.includes(row.role) ? (row.role as ModeratorRole) : 'viewer'
  return {
    uid: String(row.uid),
    email: row.email ? String(row.email) : null,
    displayName: row.display_name ? String(row.display_name) : null,
    role,
    status: row.status === 'revoked' ? 'revoked' : 'active',
    addedByUid: String(row.added_by_uid || ''),
    createdAtIso: String(row.created_at || ''),
    updatedAtIso: String(row.updated_at || ''),
  }
}

function mapUserActionRow(row: any): ModerationUserActionRecord {
  const validEnforcement =
    row.enforcement_status === 'requested' ||
    row.enforcement_status === 'pending' ||
    row.enforcement_status === 'executed' ||
    row.enforcement_status === 'failed'
      ? (row.enforcement_status as EnforcementStatus)
      : undefined
  return {
    actionId: String(row.action_id),
    reportId: row.report_id ? String(row.report_id) : null,
    targetUid: String(row.target_uid || ''),
    targetType: (isValidReportTargetType(row.target_type) ? row.target_type : 'user') as ReportContextType,
    targetId: String(row.target_id || ''),
    actionType: row.action_type,
    reason: String(row.reason || ''),
    actorUid: String(row.actor_uid || ''),
    expiresAtIso: row.expires_at ? String(row.expires_at) : null,
    status: row.status === 'expired' || row.status === 'reversed' ? row.status : 'active',
    enforcementStatus: validEnforcement,
    upstreamPath: row.upstream_path ? String(row.upstream_path) : null,
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    attemptCount: Number.isFinite(Number(row.attempt_count)) ? Number(row.attempt_count) : 1,
    executedAtIso: row.executed_at ? String(row.executed_at) : null,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    createdAtIso: String(row.created_at || ''),
    updatedAtIso: row.updated_at ? String(row.updated_at) : undefined,
  }
}

// --- Unconfigured Store (honest 503 when PostgreSQL env vars are absent) ---

export class UnconfiguredAdminModerationStore implements AdminModerationStore {
  readonly kind = 'unconfigured' as const

  private fail(): never {
    throw new StoreError(
      'UNCONFIGURED',
      'Durable PostgreSQL moderation database is not configured.',
      503
    )
  }

  async getOverviewStats(): Promise<ModerationOverviewStats> {
    this.fail()
  }
  async listReports(): Promise<PaginatedResult<AdminModerationReport>> {
    this.fail()
  }
  async getReportById(): Promise<AdminModerationReport | null> {
    this.fail()
  }
  async listRelatedReports(): Promise<AdminModerationReport[]> {
    this.fail()
  }
  async listAudit(): Promise<PaginatedResult<AdminModerationAuditEntry>> {
    this.fail()
  }
  async listAuditForReport(): Promise<AdminModerationAuditEntry[]> {
    this.fail()
  }
  async listUserActionsForReport(): Promise<ModerationUserActionRecord[]> {
    this.fail()
  }
  async listUserActionsForTarget(): Promise<ModerationUserActionRecord[]> {
    this.fail()
  }
  async appendAudit(): Promise<void> {
    this.fail()
  }
  async applyReportMutation(): Promise<AdminModerationReport> {
    this.fail()
  }
  async getModeratorByUid(): Promise<ModeratorRecord | null> {
    return null
  }
  async listModerators(): Promise<ModeratorRecord[]> {
    this.fail()
  }
  async upsertModerator(): Promise<ModeratorRecord> {
    this.fail()
  }
  async countActiveSeniorModerators(): Promise<number> {
    return 0
  }
  async updateUserActionEnforcement(): Promise<ModerationUserActionRecord> {
    this.fail()
  }
}

// --- In-Memory Store (for automated security & workflow tests) ---

function computeOverviewFromReports(
  reports: AdminModerationReport[],
  backend: 'memory' | 'postgres-rest',
  now: Date
): ModerationOverviewStats {
  const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  let totalPending = 0
  let urgent = 0
  let underReview = 0
  let resolved = 0
  let rejected = 0
  let escalated = 0
  let receivedToday = 0
  let resolutionHoursSum = 0
  let resolvedSampleCount = 0

  for (const r of reports) {
    const isPending = r.reviewStatus === 'pending' || r.reviewStatus === 'open'
    const isResolved = r.reviewStatus === 'resolved' || r.reviewStatus === 'actioned'
    const isRejected = r.reviewStatus === 'rejected' || r.reviewStatus === 'dismissed'
    if (isPending) totalPending++
    if (r.reviewStatus === 'in_review') underReview++
    if (isResolved) resolved++
    if (isRejected) rejected++
    if (r.reviewStatus === 'escalated') escalated++
    if (!isTerminalCaseStatus(r.reviewStatus) && (r.severity === 'high' || r.severity === 'critical')) {
      urgent++
    }
    const createdMs = Date.parse(r.createdAtIso)
    if (Number.isFinite(createdMs) && createdMs >= startOfTodayUtc) {
      receivedToday++
    }
    if ((isResolved || isRejected) && r.resolvedAtIso && Number.isFinite(createdMs)) {
      const resolvedMs = Date.parse(r.resolvedAtIso)
      if (Number.isFinite(resolvedMs) && resolvedMs >= createdMs) {
        resolutionHoursSum += (resolvedMs - createdMs) / 3_600_000
        resolvedSampleCount++
      }
    }
  }

  return {
    totalPending,
    urgent,
    underReview,
    resolved,
    rejected,
    escalated,
    receivedToday,
    avgResolutionHours:
      resolvedSampleCount > 0
        ? Math.round((resolutionHoursSum / resolvedSampleCount) * 100) / 100
        : null,
    resolvedSampleCount,
    storeConfigured: true,
    storeBackend: backend,
  }
}

export class InMemoryAdminModerationStore implements AdminModerationStore {
  readonly kind = 'memory' as const
  private reports = new Map<string, AdminModerationReport>()
  private audits: AdminModerationAuditEntry[] = []
  private moderators = new Map<string, ModeratorRecord>()
  private userActions: ModerationUserActionRecord[] = []
  private nextAuditId = 1

  seedReport(report: AdminModerationReport): void {
    this.reports.set(report.reportId, { ...report })
  }

  seedModerator(moderator: ModeratorRecord): void {
    this.moderators.set(moderator.uid, { ...moderator })
  }

  getAllAuditsRaw(): ReadonlyArray<AdminModerationAuditEntry> {
    return this.audits.slice()
  }

  async getOverviewStats(now = new Date()): Promise<ModerationOverviewStats> {
    return computeOverviewFromReports(Array.from(this.reports.values()), 'memory', now)
  }

  async listReports(query: ListReportsQuery): Promise<PaginatedResult<AdminModerationReport>> {
    const search = (query.search || '').trim().toLowerCase()
    const statusFilter = (query.status || '').trim().toLowerCase()
    const categoryFilter = (query.category || '').trim().toLowerCase()
    const severityFilter = (query.severity || '').trim().toLowerCase()
    const fromMs = query.dateFrom ? Date.parse(query.dateFrom) : NaN
    const toMs = query.dateTo ? Date.parse(query.dateTo) : NaN

    let items = Array.from(this.reports.values()).filter((r) => {
      if (search) {
        const hay = `${r.caseRef} ${r.reportId} ${r.targetId} ${r.targetUid} ${r.contextType}`.toLowerCase()
        if (!hay.includes(search)) return false
      }
      if (categoryFilter && r.reason !== categoryFilter) return false
      if (severityFilter && r.severity !== severityFilter) return false
      if (statusFilter) {
        if (statusFilter === 'pending') {
          if (r.reviewStatus !== 'pending' && r.reviewStatus !== 'open') return false
        } else if (statusFilter === 'resolved') {
          if (r.reviewStatus !== 'resolved' && r.reviewStatus !== 'actioned') return false
        } else if (statusFilter === 'rejected') {
          if (r.reviewStatus !== 'rejected' && r.reviewStatus !== 'dismissed') return false
        } else if (r.reviewStatus !== statusFilter) {
          return false
        }
      }
      const createdMs = Date.parse(r.createdAtIso)
      if (Number.isFinite(fromMs) && (!Number.isFinite(createdMs) || createdMs < fromMs)) return false
      if (Number.isFinite(toMs) && (!Number.isFinite(createdMs) || createdMs > toMs)) return false
      return true
    })

    const sort = query.sort || 'newest'
    items.sort((a, b) => {
      if (sort === 'oldest') {
        return Date.parse(a.createdAtIso) - Date.parse(b.createdAtIso)
      }
      if (sort === 'severity') {
        const diff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0)
        if (diff !== 0) return diff
      }
      return Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso)
    })

    const total = items.length
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize))
    const page = Math.min(Math.max(1, query.page), totalPages)
    const offset = (page - 1) * query.pageSize
    return {
      items: items.slice(offset, offset + query.pageSize).map((r) => ({ ...r })),
      total,
      page,
      pageSize: query.pageSize,
      totalPages,
    }
  }

  async getReportById(reportId: string): Promise<AdminModerationReport | null> {
    const found = this.reports.get(reportId)
    return found ? { ...found } : null
  }

  async listRelatedReports(report: AdminModerationReport, limit = MAX_RELATED_REPORTS): Promise<AdminModerationReport[]> {
    return Array.from(this.reports.values())
      .filter(
        (r) =>
          r.reportId !== report.reportId &&
          (r.targetUid === report.targetUid || r.targetId === report.targetId)
      )
      .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
      .slice(0, limit)
      .map((r) => ({ ...r }))
  }

  async listAudit(query: ListAuditQuery): Promise<PaginatedResult<AdminModerationAuditEntry>> {
    let items = this.audits.filter((a) => {
      if (query.eventScope && a.eventScope !== query.eventScope) return false
      if (query.reportId && a.reportId !== query.reportId) return false
      if (query.actorUid && a.actorUid !== query.actorUid) return false
      return true
    })
    items = items.slice().sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
    const total = items.length
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize))
    const page = Math.min(Math.max(1, query.page), totalPages)
    const offset = (page - 1) * query.pageSize
    return {
      items: items.slice(offset, offset + query.pageSize),
      total,
      page,
      pageSize: query.pageSize,
      totalPages,
    }
  }

  async listAuditForReport(reportId: string): Promise<AdminModerationAuditEntry[]> {
    return this.audits
      .filter((a) => a.reportId === reportId)
      .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
  }

  async listUserActionsForReport(reportId: string): Promise<ModerationUserActionRecord[]> {
    return this.userActions
      .filter((a) => a.reportId === reportId)
      .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
      .map((a) => ({ ...a }))
  }

  async listUserActionsForTarget(targetUid: string): Promise<ModerationUserActionRecord[]> {
    return this.userActions
      .filter((a) => a.targetUid === targetUid)
      .sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso))
      .map((a) => ({ ...a }))
  }

  async appendAudit(entry: Omit<AdminModerationAuditEntry, 'id'>): Promise<void> {
    this.audits.push(
      Object.freeze({
        id: this.nextAuditId++,
        ...entry,
      })
    )
  }

  async applyReportMutation(params: {
    reportId: string
    expectedVersion: number
    patch: {
      reviewStatus?: ReportReviewStatus
      assignedAdminUid?: string | null
      resolutionReason?: string | null
      resolvedAtIso?: string | null
      enforcementAction?: 'none' | 'warning_issued' | 'content_removed' | 'temp_restricted' | null
    }
    audit: Omit<AdminModerationAuditEntry, 'id'>
    userAction?: Omit<ModerationUserActionRecord, 'createdAtIso'>
  }): Promise<AdminModerationReport> {
    const existing = this.reports.get(params.reportId)
    if (!existing) {
      throw new StoreError('NOT_FOUND', 'Report not found.', 404)
    }
    if (existing.version !== params.expectedVersion) {
      throw new StoreError(
        'CONFLICT',
        'This report was updated by another moderator. Please refresh the case and try again.',
        409
      )
    }
    const nowIso = params.audit.createdAtIso || new Date().toISOString()
    const updated: AdminModerationReport = {
      ...existing,
      ...(params.patch.reviewStatus !== undefined ? { reviewStatus: params.patch.reviewStatus } : {}),
      ...(params.patch.assignedAdminUid !== undefined ? { assignedAdminUid: params.patch.assignedAdminUid } : {}),
      ...(params.patch.resolutionReason !== undefined ? { resolutionReason: params.patch.resolutionReason } : {}),
      ...(params.patch.resolvedAtIso !== undefined ? { resolvedAtIso: params.patch.resolvedAtIso } : {}),
      ...(params.patch.enforcementAction !== undefined ? { enforcementAction: params.patch.enforcementAction } : {}),
      version: existing.version + 1,
      updatedAtIso: nowIso,
    }
    this.reports.set(params.reportId, updated)
    if (params.userAction) {
      if (params.userAction.idempotencyKey) {
        const dup = this.userActions.find(
          (a) => a.idempotencyKey === params.userAction!.idempotencyKey
        )
        if (dup) {
          throw new StoreError(
            'CONFLICT',
            'An enforcement action for this report target already exists.',
            409
          )
        }
      }
      this.userActions.push(
        Object.freeze({
          ...params.userAction,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        })
      )
    }
    await this.appendAudit(params.audit)
    return { ...updated }
  }

  async getModeratorByUid(uid: string): Promise<ModeratorRecord | null> {
    const found = this.moderators.get(uid)
    return found ? { ...found } : null
  }

  async listModerators(): Promise<ModeratorRecord[]> {
    return Array.from(this.moderators.values())
      .sort((a, b) => a.uid.localeCompare(b.uid))
      .map((m) => ({ ...m }))
  }

  async upsertModerator(
    record: ModeratorRecord,
    audit: Omit<AdminModerationAuditEntry, 'id'>
  ): Promise<ModeratorRecord> {
    const existing = this.moderators.get(record.uid)
    const saved: ModeratorRecord = {
      ...record,
      createdAtIso: existing?.createdAtIso || record.createdAtIso,
      updatedAtIso: new Date().toISOString(),
    }
    this.moderators.set(record.uid, saved)
    await this.appendAudit(audit)
    return { ...saved }
  }

  async countActiveSeniorModerators(): Promise<number> {
    let count = 0
    for (const m of this.moderators.values()) {
      if (m.status === 'active' && m.role === 'senior_moderator') count++
    }
    return count
  }

  async updateUserActionEnforcement(params: {
    actionId: string
    enforcementStatus: EnforcementStatus
    upstreamPath: string | null
    errorCode: string | null
    errorMessage: string | null
    attemptCount: number
    executedAtIso: string | null
    audit: Omit<AdminModerationAuditEntry, 'id'>
  }): Promise<ModerationUserActionRecord> {
    const idx = this.userActions.findIndex((a) => a.actionId === params.actionId)
    if (idx === -1) {
      throw new StoreError('NOT_FOUND', 'Enforcement action not found.', 404)
    }
    const existing = this.userActions[idx]
    const updated: ModerationUserActionRecord = Object.freeze({
      ...existing,
      enforcementStatus: params.enforcementStatus,
      upstreamPath: params.upstreamPath,
      errorCode: params.errorCode,
      errorMessage: params.errorMessage,
      attemptCount: params.attemptCount,
      executedAtIso: params.executedAtIso,
      updatedAtIso: params.audit.createdAtIso || new Date().toISOString(),
    })
    this.userActions[idx] = updated
    await this.appendAudit(params.audit)
    return { ...updated }
  }
}

// --- PostgreSQL / Supabase PostgREST Store (server-side service key only) ---

function parseContentRangeTotal(header: string | null, fallback: number): number {
  if (!header) return fallback
  const m = /\/(\d+)$/.exec(header.trim())
  return m ? Number(m[1]) || 0 : fallback
}

function escapePostgrestIlike(raw: string): string {
  // Strict allowlist prevents any PostgREST filter operator injection via or=(...) syntax.
  return raw
    .replace(/[^a-zA-Z0-9_\-@. ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

export class PostgresRestAdminModerationStore implements AdminModerationStore {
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

  private async request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(SQL_TIMEOUT_MS),
      })
    } catch {
      throw new StoreError('UNAVAILABLE', 'Moderation database is temporarily unreachable.', 503)
    }
  }

  private async countExact(table: string, filters: string[]): Promise<number> {
    const query = [...filters, 'select=report_id'].join('&')
    const res = await this.request(`${this.baseUrl}/rest/v1/${table}?${query}`, {
      method: 'HEAD',
      headers: this.headers({ Prefer: 'count=exact' }),
    })
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Moderation count failed (HTTP ${res.status}).`, 503)
    }
    return parseContentRangeTotal(res.headers.get('content-range'), 0)
  }

  async getOverviewStats(now = new Date()): Promise<ModerationOverviewStats> {
    const startOfTodayIso = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    ).toISOString()

    const [
      totalPending,
      underReview,
      resolved,
      rejected,
      escalated,
      receivedToday,
      urgent,
      resolvedSampleRes,
    ] = await Promise.all([
      this.countExact('moderation_reports', ['review_status=in.(pending,open)']),
      this.countExact('moderation_reports', ['review_status=eq.in_review']),
      this.countExact('moderation_reports', ['review_status=in.(resolved,actioned)']),
      this.countExact('moderation_reports', ['review_status=in.(rejected,dismissed)']),
      this.countExact('moderation_reports', ['review_status=eq.escalated']),
      this.countExact('moderation_reports', [`created_at=gte.${encodeURIComponent(startOfTodayIso)}`]),
      this.countExact('moderation_reports', [
        'severity=in.(high,critical)',
        'review_status=in.(pending,open,in_review,escalated)',
      ]),
      this.request(
        `${this.baseUrl}/rest/v1/moderation_reports?select=created_at,resolved_at&resolved_at=not.is.null&review_status=in.(resolved,actioned,rejected,dismissed)&order=resolved_at.desc&limit=500`,
        { method: 'GET', headers: this.headers() }
      ),
    ])

    let avgResolutionHours: number | null = null
    let resolvedSampleCount = 0
    if (resolvedSampleRes.ok) {
      const rows = (await resolvedSampleRes.json()) as any[]
      let sumHours = 0
      for (const row of Array.isArray(rows) ? rows : []) {
        const createdMs = Date.parse(String(row.created_at || ''))
        const resolvedMs = Date.parse(String(row.resolved_at || ''))
        if (Number.isFinite(createdMs) && Number.isFinite(resolvedMs) && resolvedMs >= createdMs) {
          sumHours += (resolvedMs - createdMs) / 3_600_000
          resolvedSampleCount++
        }
      }
      if (resolvedSampleCount > 0) {
        avgResolutionHours = Math.round((sumHours / resolvedSampleCount) * 100) / 100
      }
    }

    return {
      totalPending,
      urgent,
      underReview,
      resolved,
      rejected,
      escalated,
      receivedToday,
      avgResolutionHours,
      resolvedSampleCount,
      storeConfigured: true,
      storeBackend: 'postgres-rest',
    }
  }

  async listReports(query: ListReportsQuery): Promise<PaginatedResult<AdminModerationReport>> {
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, query.pageSize || DEFAULT_PAGE_SIZE))
    const page = Math.max(1, query.page || 1)
    const offset = (page - 1) * pageSize
    const filters: string[] = []

    const cleanSearch = escapePostgrestIlike(query.search || '')
    if (cleanSearch) {
      filters.push(
        `or=(case_ref.ilike.*${encodeURIComponent(cleanSearch)}*,report_id.ilike.*${encodeURIComponent(cleanSearch)}*,target_id.ilike.*${encodeURIComponent(cleanSearch)}*,target_uid.ilike.*${encodeURIComponent(cleanSearch)}*)`
      )
    }
    if (query.category) filters.push(`reason=eq.${encodeURIComponent(query.category)}`)
    if (query.severity) filters.push(`severity=eq.${encodeURIComponent(query.severity)}`)
    if (query.status === 'pending') {
      filters.push('review_status=in.(pending,open)')
    } else if (query.status === 'resolved') {
      filters.push('review_status=in.(resolved,actioned)')
    } else if (query.status === 'rejected') {
      filters.push('review_status=in.(rejected,dismissed)')
    } else if (query.status) {
      filters.push(`review_status=eq.${encodeURIComponent(query.status)}`)
    }
    if (query.dateFrom && Number.isFinite(Date.parse(query.dateFrom))) {
      filters.push(`created_at=gte.${encodeURIComponent(new Date(Date.parse(query.dateFrom)).toISOString())}`)
    }
    if (query.dateTo && Number.isFinite(Date.parse(query.dateTo))) {
      filters.push(`created_at=lte.${encodeURIComponent(new Date(Date.parse(query.dateTo)).toISOString())}`)
    }

    const orderParam =
      query.sort === 'oldest'
        ? 'order=created_at.asc'
        : query.sort === 'severity'
          ? 'order=severity.desc,created_at.desc'
          : 'order=created_at.desc'
    filters.push(orderParam, `limit=${pageSize}`, `offset=${offset}`)

    const res = await this.request(`${this.baseUrl}/rest/v1/moderation_reports?${filters.join('&')}`, {
      method: 'GET',
      headers: this.headers({ Prefer: 'count=exact' }),
    })
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to query moderation reports (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    const items = Array.isArray(rows) ? rows.map(mapReportRow) : []
    const total = parseContentRangeTotal(res.headers.get('content-range'), items.length)
    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  async getReportById(reportId: string): Promise<AdminModerationReport | null> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(reportId)}&limit=1`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to fetch report (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) && rows[0] ? mapReportRow(rows[0]) : null
  }

  async listRelatedReports(report: AdminModerationReport, limit = MAX_RELATED_REPORTS): Promise<AdminModerationReport[]> {
    const encodedTargetUid = encodeURIComponent(report.targetUid)
    const encodedTargetId = encodeURIComponent(report.targetId)
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_reports?report_id=neq.${encodeURIComponent(report.reportId)}&or=(target_uid.eq.${encodedTargetUid},target_id.eq.${encodedTargetId})&order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) return []
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapReportRow) : []
  }

  async listAudit(query: ListAuditQuery): Promise<PaginatedResult<AdminModerationAuditEntry>> {
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, query.pageSize || DEFAULT_PAGE_SIZE))
    const page = Math.max(1, query.page || 1)
    const offset = (page - 1) * pageSize
    const filters: string[] = ['order=created_at.desc', `limit=${pageSize}`, `offset=${offset}`]
    if (query.eventScope) filters.push(`event_scope=eq.${encodeURIComponent(query.eventScope)}`)
    if (query.reportId) filters.push(`report_id=eq.${encodeURIComponent(query.reportId)}`)
    if (query.actorUid) filters.push(`actor_uid=eq.${encodeURIComponent(query.actorUid)}`)

    const res = await this.request(`${this.baseUrl}/rest/v1/moderation_audit_log?${filters.join('&')}`, {
      method: 'GET',
      headers: this.headers({ Prefer: 'count=exact' }),
    })
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to query audit history (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    const items = Array.isArray(rows) ? rows.map(mapAuditRow) : []
    const total = parseContentRangeTotal(res.headers.get('content-range'), items.length)
    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  async listAuditForReport(reportId: string): Promise<AdminModerationAuditEntry[]> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_audit_log?report_id=eq.${encodeURIComponent(reportId)}&order=created_at.desc&limit=100`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) return []
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapAuditRow) : []
  }

  async listUserActionsForReport(reportId: string): Promise<ModerationUserActionRecord[]> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_user_actions?report_id=eq.${encodeURIComponent(reportId)}&order=created_at.desc&limit=50`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) return []
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapUserActionRow) : []
  }

  async listUserActionsForTarget(targetUid: string): Promise<ModerationUserActionRecord[]> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_user_actions?target_uid=eq.${encodeURIComponent(targetUid)}&order=created_at.desc&limit=50`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) return []
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapUserActionRow) : []
  }

  async appendAudit(entry: Omit<AdminModerationAuditEntry, 'id'>): Promise<void> {
    const res = await this.request(`${this.baseUrl}/rest/v1/moderation_audit_log`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({
        report_id: entry.reportId,
        case_ref: entry.caseRef,
        event_scope: entry.eventScope,
        actor_uid: entry.actorUid,
        target_uid: entry.targetUid,
        action: entry.action,
        previous_status: entry.previousStatus,
        new_status: entry.newStatus,
        notes: entry.notes,
        created_at: entry.createdAtIso,
      }),
    })
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Failed to write audit log (HTTP ${res.status}).`, 503)
    }
  }

  async applyReportMutation(params: {
    reportId: string
    expectedVersion: number
    patch: {
      reviewStatus?: ReportReviewStatus
      assignedAdminUid?: string | null
      resolutionReason?: string | null
      resolvedAtIso?: string | null
      enforcementAction?: 'none' | 'warning_issued' | 'content_removed' | 'temp_restricted' | null
    }
    audit: Omit<AdminModerationAuditEntry, 'id'>
    userAction?: Omit<ModerationUserActionRecord, 'createdAtIso'>
  }): Promise<AdminModerationReport> {
    const nowIso = params.audit.createdAtIso || new Date().toISOString()
    const body: Record<string, unknown> = {
      version: params.expectedVersion + 1,
      updated_at: nowIso,
    }
    if (params.patch.reviewStatus !== undefined) body.review_status = params.patch.reviewStatus
    if (params.patch.assignedAdminUid !== undefined) body.assigned_admin_uid = params.patch.assignedAdminUid
    if (params.patch.resolutionReason !== undefined) body.resolution_reason = params.patch.resolutionReason
    if (params.patch.resolvedAtIso !== undefined) body.resolved_at = params.patch.resolvedAtIso
    if (params.patch.enforcementAction !== undefined) body.enforcement_action = params.patch.enforcementAction

    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(params.reportId)}&version=eq.${params.expectedVersion}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify(body),
      }
    )
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Failed to update report (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    if (!Array.isArray(rows) || rows.length === 0) {
      const current = await this.getReportById(params.reportId)
      if (!current) {
        throw new StoreError('NOT_FOUND', 'Report not found.', 404)
      }
      throw new StoreError(
        'CONFLICT',
        'This report was updated by another moderator. Please refresh the case and try again.',
        409
      )
    }

    if (params.userAction) {
      const actPayload: Record<string, unknown> = {
        action_id: params.userAction.actionId,
        report_id: params.userAction.reportId,
        target_uid: params.userAction.targetUid,
        target_type: params.userAction.targetType,
        target_id: params.userAction.targetId,
        action_type: params.userAction.actionType,
        reason: params.userAction.reason,
        actor_uid: params.userAction.actorUid,
        expires_at: params.userAction.expiresAtIso,
        status: params.userAction.status,
        created_at: nowIso,
        updated_at: nowIso,
      }
      if (params.userAction.enforcementStatus !== undefined) {
        actPayload.enforcement_status = params.userAction.enforcementStatus
      }
      if (params.userAction.upstreamPath !== undefined) {
        actPayload.upstream_path = params.userAction.upstreamPath
      }
      if (params.userAction.errorCode !== undefined) {
        actPayload.error_code = params.userAction.errorCode
      }
      if (params.userAction.errorMessage !== undefined) {
        actPayload.error_message = params.userAction.errorMessage
      }
      if (params.userAction.attemptCount !== undefined) {
        actPayload.attempt_count = params.userAction.attemptCount
      }
      if (params.userAction.executedAtIso !== undefined) {
        actPayload.executed_at = params.userAction.executedAtIso
      }
      if (params.userAction.idempotencyKey !== undefined) {
        actPayload.idempotency_key = params.userAction.idempotencyKey
      }

      const actRes = await this.request(`${this.baseUrl}/rest/v1/moderation_user_actions`, {
        method: 'POST',
        headers: this.headers({ Prefer: 'return=minimal' }),
        body: JSON.stringify(actPayload),
      })
      if (actRes.status === 409) {
        throw new StoreError(
          'CONFLICT',
          'An enforcement action for this report target already exists.',
          409
        )
      }
      if (!actRes.ok) {
        throw new StoreError('UNAVAILABLE', `Failed to record enforcement action (HTTP ${actRes.status}).`, 503)
      }
    }

    await this.appendAudit(params.audit)
    return mapReportRow(rows[0])
  }

  async getModeratorByUid(uid: string): Promise<ModeratorRecord | null> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_moderators?uid=eq.${encodeURIComponent(uid)}&limit=1`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) {
      if (res.status === 404) return null
      throw new StoreError('UNAVAILABLE', `Unable to verify moderator role (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) && rows[0] ? mapModeratorRow(rows[0]) : null
  }

  async listModerators(): Promise<ModeratorRecord[]> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_moderators?order=created_at.asc&limit=200`,
      { method: 'GET', headers: this.headers() }
    )
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to list moderators (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    return Array.isArray(rows) ? rows.map(mapModeratorRow) : []
  }

  async upsertModerator(
    record: ModeratorRecord,
    audit: Omit<AdminModerationAuditEntry, 'id'>
  ): Promise<ModeratorRecord> {
    const nowIso = new Date().toISOString()
    const res = await this.request(`${this.baseUrl}/rest/v1/moderation_moderators?on_conflict=uid`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'resolution=merge-duplicates,return=representation' }),
      body: JSON.stringify({
        uid: record.uid,
        email: record.email,
        display_name: record.displayName,
        role: record.role,
        status: record.status,
        added_by_uid: record.addedByUid,
        updated_at: nowIso,
      }),
    })
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to update moderator record (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    await this.appendAudit(audit)
    return Array.isArray(rows) && rows[0] ? mapModeratorRow(rows[0]) : { ...record, updatedAtIso: nowIso }
  }

  async countActiveSeniorModerators(): Promise<number> {
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_moderators?select=uid&status=eq.active&role=eq.senior_moderator`,
      { method: 'HEAD', headers: this.headers({ Prefer: 'count=exact' }) }
    )
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Unable to verify senior moderators (HTTP ${res.status}).`, 503)
    }
    return parseContentRangeTotal(res.headers.get('content-range'), 0)
  }

  async updateUserActionEnforcement(params: {
    actionId: string
    enforcementStatus: EnforcementStatus
    upstreamPath: string | null
    errorCode: string | null
    errorMessage: string | null
    attemptCount: number
    executedAtIso: string | null
    audit: Omit<AdminModerationAuditEntry, 'id'>
  }): Promise<ModerationUserActionRecord> {
    const nowIso = params.audit.createdAtIso || new Date().toISOString()
    const res = await this.request(
      `${this.baseUrl}/rest/v1/moderation_user_actions?action_id=eq.${encodeURIComponent(params.actionId)}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify({
          enforcement_status: params.enforcementStatus,
          upstream_path: params.upstreamPath,
          error_code: params.errorCode,
          error_message: params.errorMessage,
          attempt_count: params.attemptCount,
          executed_at: params.executedAtIso,
          updated_at: nowIso,
        }),
      }
    )
    if (!res.ok) {
      throw new StoreError('UNAVAILABLE', `Failed to update enforcement state (HTTP ${res.status}).`, 503)
    }
    const rows = (await res.json()) as any[]
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new StoreError('NOT_FOUND', 'Enforcement action not found.', 404)
    }
    await this.appendAudit(params.audit)
    return mapUserActionRow(rows[0])
  }
}

export function createDefaultAdminModerationStore(): AdminModerationStore {
  const pgUrl = String(process.env.CREDENTIALS_STORE_URL || process.env.SUPABASE_URL || '').trim()
  const pgKey = String(
    process.env.CREDENTIALS_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim()
  if (pgUrl.startsWith('https://') && pgKey) {
    return new PostgresRestAdminModerationStore(pgUrl, pgKey)
  }
  return new UnconfiguredAdminModerationStore()
}

// --- Bootstrap allowlist & RBAC resolution (zero defaults; never trusts client flags) ---

function parseCsvEnvSet(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )
}

export function resolveBootstrapModeratorUids(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return parseCsvEnvSet(env.MODERATION_BOOTSTRAP_UIDS)
}

export function resolveBootstrapModeratorEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(
    Array.from(parseCsvEnvSet(env.MODERATION_BOOTSTRAP_EMAILS)).map((e) => e.toLowerCase())
  )
}

export async function resolveModeratorPrincipal(
  user: VerifiedAuthUser,
  store: AdminModerationStore,
  options?: { bootstrapUids?: Set<string>; bootstrapEmails?: Set<string> }
): Promise<ModeratorPrincipal | null> {
  // 1. Check authoritative server-side RBAC table when configured
  if (store.kind !== 'unconfigured') {
    const dbRow = await store.getModeratorByUid(user.uid)
    if (dbRow) {
      if (dbRow.status !== 'active') {
        // Explicit revocation in DB overrides env bootstrap
        return null
      }
      return {
        uid: user.uid,
        email: user.email,
        role: dbRow.role,
        source: 'database',
      }
    }
  }

  // 2. Fallback to explicit protected env bootstrap allowlist (empty by default; no hardcoded admin)
  const bootstrapUids = options?.bootstrapUids ?? resolveBootstrapModeratorUids()
  const bootstrapEmails = options?.bootstrapEmails ?? resolveBootstrapModeratorEmails()
  if (bootstrapUids.has(user.uid)) {
    return {
      uid: user.uid,
      email: user.email,
      role: 'senior_moderator',
      source: 'env_bootstrap',
    }
  }
  if (
    user.emailVerified &&
    user.email &&
    bootstrapEmails.has(user.email.trim().toLowerCase())
  ) {
    return {
      uid: user.uid,
      email: user.email,
      role: 'senior_moderator',
      source: 'env_bootstrap',
    }
  }

  return null
}

function hasRole(principal: ModeratorPrincipal, minRole: ModeratorRole): boolean {
  return ROLE_RANK[principal.role] >= ROLE_RANK[minRole]
}

const CLIENT_FORBIDDEN_AUTH_FIELDS = ['isAdmin', 'isModerator', 'role', 'actorUid'] as const

function rejectClientPrivilegeFields(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const record = body as Record<string, unknown>
  for (const field of CLIENT_FORBIDDEN_AUTH_FIELDS) {
    if (record[field] !== undefined) {
      return `Client-supplied privilege field "${field}" is forbidden.`
    }
  }
  return null
}

function safeLogModerationEvent(event: string, meta: Record<string, unknown>): void {
  console.info(JSON.stringify({ scope: 'admin_moderation', event, ...meta }))
}

function generateActionId(): string {
  return `act_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`
}

function parsePositiveInt(val: unknown, fallback: number, max: number): number {
  const n = Number(val)
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(max, Math.floor(n))
}

function handleRouteError(res: express.Response, err: unknown): void {
  if (err instanceof StoreError) {
    res.status(err.status).json({
      code: err.code,
      error: err.message,
      ...(err.status === 503 ? { retryable: true } : {}),
    })
    return
  }
  res.status(503).json({
    code: 'UNAVAILABLE',
    error: 'Moderation service is temporarily unavailable.',
    retryable: true,
  })
}

export interface AdminModerationRouterOptions {
  store?: AdminModerationStore
  contentExecutor?: ContentRemovalExecutor
  bootstrapUids?: Set<string>
  bootstrapEmails?: Set<string>
}

export function createAdminModerationRouter(
  options: AdminModerationRouterOptions = {}
): express.Router {
  const router = express.Router()
  const store = options.store || createDefaultAdminModerationStore()
  const contentExecutor = options.contentExecutor || createDefaultContentRemovalExecutor()

  // Never allow caching of privileged moderation responses
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  // Every route requires verified Firebase Auth AND an authorized human moderator role.
  // Machine ops tokens (READINESS_ADMIN_TOKEN) are intentionally NOT accepted here.
  const requireModerator = (minRole: ModeratorRole) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
      const user = req.authUser
      if (!user) {
        res.status(401).json({ code: 'TOKEN_MISSING', error: 'Authentication is required.' })
        return
      }
      void resolveModeratorPrincipal(user, store, {
        bootstrapUids: options.bootstrapUids,
        bootstrapEmails: options.bootstrapEmails,
      })
        .then((principal) => {
          if (!principal) {
            safeLogModerationEvent('access_denied', { actorUid: user.uid, path: req.path })
            res.status(403).json({
              code: 'MODERATOR_REQUIRED',
              error: 'Authorized moderator access is required.',
            })
            return
          }
          if (!hasRole(principal, minRole)) {
            safeLogModerationEvent('insufficient_role', {
              actorUid: principal.uid,
              role: principal.role,
              requiredRole: minRole,
              path: req.path,
            })
            res.status(403).json({
              code: 'INSUFFICIENT_ROLE',
              error: `This action requires ${minRole.replace('_', ' ')} permissions.`,
            })
            return
          }
          ;(req as express.Request & { moderator?: ModeratorPrincipal }).moderator = principal
          next()
        })
        .catch((err) => handleRouteError(res, err))
    }
  }

  const getPrincipal = (req: express.Request): ModeratorPrincipal =>
    (req as express.Request & { moderator: ModeratorPrincipal }).moderator

  // Apply verified Firebase Auth & rate limiting to all moderation dashboard endpoints
  router.use(requireVerifiedFirebaseAuth)
  router.use(async (req, res, next) => {
    const ok = await enforceHttpRateLimit(
      req,
      res,
      [{ policy: RATE_LIMIT_POLICIES.adminModeration(), key: req.authUser!.uid }],
      'Too many moderation requests. Please pause briefly.'
    )
    if (ok) next()
  })

  // GET /api/admin/moderation/me — Session & role introspection
  router.get('/me', requireModerator('viewer'), (req, res) => {
    const principal = getPrincipal(req)
    return res.json({
      uid: principal.uid,
      email: principal.email,
      role: principal.role,
      source: principal.source,
      storeConfigured: store.kind !== 'unconfigured',
      storeBackend: store.kind,
    })
  })

  // GET /api/admin/moderation/overview — Real DB metrics only
  router.get('/overview', requireModerator('viewer'), async (_req, res) => {
    try {
      const stats = await store.getOverviewStats()
      return res.json(stats)
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // GET /api/admin/moderation/reports — Server-side filtered, sorted, paginated queue
  router.get('/reports', requireModerator('viewer'), async (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 128) : undefined
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined
      const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : undefined
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : undefined
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : undefined
      const rawSort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest'
      const sort: ListReportsQuery['sort'] =
        rawSort === 'oldest' || rawSort === 'severity' ? rawSort : 'newest'
      const page = parsePositiveInt(req.query.page, 1, 10_000)
      const pageSize = parsePositiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)

      if (category && !normalizeReportReason(category)) {
        return res.status(400).json({ code: 'INVALID_CATEGORY', error: 'Invalid category filter.' })
      }
      if (severity && !(REPORT_SEVERITIES as readonly string[]).includes(severity)) {
        return res.status(400).json({ code: 'INVALID_SEVERITY', error: 'Invalid severity filter.' })
      }

      const result = await store.listReports({
        search,
        category: category ? normalizeReportReason(category) || undefined : undefined,
        severity,
        status,
        dateFrom,
        dateTo,
        sort,
        page,
        pageSize,
      })
      return res.json(result)
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // GET /api/admin/moderation/reports/:reportId — Full case investigation view
  router.get('/reports/:reportId', requireModerator('viewer'), async (req, res) => {
    const reportId = String(req.params.reportId || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(reportId)) {
      return res.status(400).json({ code: 'INVALID_ID', error: 'Valid reportId is required.' })
    }
    try {
      const report = await store.getReportById(reportId)
      if (!report) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Report not found.' })
      }
      const [relatedReports, auditHistory, enforcementActions, targetHistory] = await Promise.all([
        store.listRelatedReports(report),
        store.listAuditForReport(report.reportId),
        store.listUserActionsForReport(report.reportId),
        store.listUserActionsForTarget(report.targetUid),
      ])
      return res.json({
        report,
        relatedReports,
        auditHistory,
        enforcementActions,
        priorTargetActions: targetHistory.filter((a) => a.reportId !== report.reportId),
      })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // GET /api/admin/moderation/reports/:reportId/evidence
  // Restricted to moderator+; ALWAYS writes immutable evidence_accessed audit row before returning.
  // Never exposes unrelated conversations or fabricates private message content.
  router.get('/reports/:reportId/evidence', requireModerator('moderator'), async (req, res) => {
    const principal = getPrincipal(req)
    const reportId = String(req.params.reportId || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(reportId)) {
      return res.status(400).json({ code: 'INVALID_ID', error: 'Valid reportId is required.' })
    }
    try {
      const report = await store.getReportById(reportId)
      if (!report) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Report not found.' })
      }
      const nowIso = new Date().toISOString()
      await store.appendAudit({
        reportId: report.reportId,
        caseRef: report.caseRef,
        eventScope: 'evidence',
        actorUid: principal.uid,
        targetUid: report.targetUid,
        action: 'evidence_accessed',
        previousStatus: report.reviewStatus,
        newStatus: report.reviewStatus,
        notes: `Evidence reference accessed (${report.contextType}) by ${principal.role}.`,
        createdAtIso: nowIso,
      })
      safeLogModerationEvent('evidence_accessed', {
        reportId: report.reportId,
        caseRef: report.caseRef,
        contextType: report.contextType,
        actorUid: principal.uid,
      })

      return res.json({
        reportId: report.reportId,
        caseRef: report.caseRef,
        contextType: report.contextType,
        targetId: report.targetId,
        contextId: report.contextId,
        evidenceRef: report.evidenceRef,
        accessedAtIso: nowIso,
        accessedByUid: principal.uid,
        messageBodyAvailable: false,
        note:
          report.contextType === 'message'
            ? 'Private message bodies are not stored in the moderation database and require privileged Firestore Admin IAM access on a dedicated project to inspect directly. Unrelated conversations are never exposed.'
            : 'Direct content snapshots require privileged Firestore Admin IAM access on a dedicated project.',
      })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // POST /api/admin/moderation/reports/:reportId/actions — Optimistically locked moderation actions
  router.post('/reports/:reportId/actions', requireModerator('moderator'), async (req, res) => {
    const principal = getPrincipal(req)
    const reportId = String(req.params.reportId || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(reportId)) {
      return res.status(400).json({ code: 'INVALID_ID', error: 'Valid reportId is required.' })
    }

    const forbiddenFieldError = rejectClientPrivilegeFields(req.body)
    if (forbiddenFieldError) {
      return res.status(403).json({ code: 'FORBIDDEN_FIELD', error: forbiddenFieldError })
    }

    const action = String(req.body?.action || '').trim() as ModerationActionKind
    if (!VALID_ACTIONS.has(action)) {
      return res.status(400).json({ code: 'INVALID_ACTION', error: 'Unsupported moderation action.' })
    }

    const expectedVersion = Number(req.body?.expectedVersion)
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return res.status(400).json({
        code: 'VERSION_REQUIRED',
        error: 'A valid expectedVersion integer is required to prevent conflicting updates.',
      })
    }

    const rawReason = typeof req.body?.reason === 'string' ? sanitizeReportDetails(req.body.reason) : ''
    if (rawReason.length > MAX_REPORT_DETAILS_LENGTH) {
      return res.status(400).json({ code: 'REASON_TOO_LONG', error: 'Reason is too long.' })
    }

    try {
      const existing = await store.getReportById(reportId)
      if (!existing) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Report not found.' })
      }
      if (existing.version !== expectedVersion) {
        return res.status(409).json({
          code: 'CONFLICT',
          error: 'This report was updated by another moderator. Please refresh the case and try again.',
        })
      }

      const nowIso = new Date().toISOString()

      if (action === 'start_review') {
        if (!canTransitionCaseStatus(existing.reviewStatus, 'in_review')) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: `Cannot move report from "${existing.reviewStatus}" to "in_review".`,
          })
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'in_review',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'report',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'triaged',
            previousStatus: existing.reviewStatus,
            newStatus: 'in_review',
            notes: rawReason || 'Case placed under review.',
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'assign') {
        const assigneeUid =
          typeof req.body?.assigneeUid === 'string' && req.body.assigneeUid.trim()
            ? req.body.assigneeUid.trim()
            : principal.uid
        if (!SAFE_REPORT_ID_PATTERN.test(assigneeUid)) {
          return res.status(400).json({ code: 'INVALID_ASSIGNEE', error: 'Valid assignee UID is required.' })
        }
        if (assigneeUid !== principal.uid && !hasRole(principal, 'senior_moderator')) {
          return res.status(403).json({
            code: 'INSUFFICIENT_ROLE',
            error: 'Only senior moderators can assign cases to other moderators.',
          })
        }
        if (assigneeUid !== principal.uid) {
          const targetMod = await store.getModeratorByUid(assigneeUid)
          if (!targetMod || targetMod.status !== 'active') {
            return res.status(400).json({
              code: 'INVALID_ASSIGNEE',
              error: 'Assignee must be an active authorized moderator.',
            })
          }
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: { assignedAdminUid: assigneeUid },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'report',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'assigned',
            previousStatus: existing.reviewStatus,
            newStatus: existing.reviewStatus,
            notes: rawReason || `Assigned to ${assigneeUid}.`,
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'resolve') {
        if (!canTransitionCaseStatus(existing.reviewStatus, 'resolved')) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: `Cannot resolve report in status "${existing.reviewStatus}".`,
          })
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'resolved',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
            resolutionReason: rawReason || 'Reviewed and resolved.',
            resolvedAtIso: nowIso,
            enforcementAction: existing.enforcementAction || 'none',
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'report',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'resolved',
            previousStatus: existing.reviewStatus,
            newStatus: 'resolved',
            notes: rawReason || 'Reviewed and resolved.',
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'reject') {
        if (!rawReason) {
          return res.status(400).json({
            code: 'REASON_REQUIRED',
            error: 'A clear reason is required when rejecting a report.',
          })
        }
        if (!canTransitionCaseStatus(existing.reviewStatus, 'rejected')) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: `Cannot reject report in status "${existing.reviewStatus}".`,
          })
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'rejected',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
            resolutionReason: rawReason,
            resolvedAtIso: nowIso,
            enforcementAction: 'none',
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'report',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'rejected',
            previousStatus: existing.reviewStatus,
            newStatus: 'rejected',
            notes: rawReason,
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'escalate') {
        if (!canTransitionCaseStatus(existing.reviewStatus, 'escalated')) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: `Cannot escalate report in status "${existing.reviewStatus}".`,
          })
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'escalated',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'report',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'escalated',
            previousStatus: existing.reviewStatus,
            newStatus: 'escalated',
            notes: rawReason || 'Escalated for senior moderator review.',
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'warn_user') {
        if (!rawReason) {
          return res.status(400).json({
            code: 'REASON_REQUIRED',
            error: 'A reason is required to issue a user warning.',
          })
        }
        if (isTerminalCaseStatus(existing.reviewStatus)) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: 'Cannot issue a warning on a closed report.',
          })
        }
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'resolved',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
            resolutionReason: rawReason,
            resolvedAtIso: nowIso,
            enforcementAction: 'warning_issued',
          },
          userAction: {
            actionId: generateActionId(),
            reportId,
            targetUid: existing.targetUid,
            targetType: 'user',
            targetId: existing.targetUid,
            actionType: 'warning_issued',
            reason: rawReason,
            actorUid: principal.uid,
            expiresAtIso: null,
            status: 'active',
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'enforcement',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'warned_user',
            previousStatus: existing.reviewStatus,
            newStatus: 'resolved',
            notes: rawReason,
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated })
      }

      if (action === 'remove_content') {
        if (!hasRole(principal, 'senior_moderator')) {
          return res.status(403).json({
            code: 'INSUFFICIENT_ROLE',
            error: 'Only senior moderators can remove reported content.',
          })
        }
        if (!rawReason) {
          return res.status(400).json({
            code: 'REASON_REQUIRED',
            error: 'A reason is required to remove content.',
          })
        }
        if (existing.contextType === 'user' || existing.contextType === 'call') {
          return res.status(400).json({
            code: 'INVALID_TARGET_TYPE',
            error: 'Content removal applies to posts, reels, stories, or comments.',
          })
        }
        if (existing.contextType === 'message') {
          return res.status(400).json({
            code: 'PRIVATE_CONTENT_BLOCKED',
            error: 'Private direct messages cannot be retrieved or deleted automatically from the moderation console.',
          })
        }
        if (isTerminalCaseStatus(existing.reviewStatus)) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: 'Cannot remove content on a closed report.',
          })
        }

        const actionId = generateActionId()
        const idempotencyKey = computeEnforcementIdempotencyKey({
          reportId,
          targetType: existing.contextType,
          targetId: existing.targetId,
          contextId: existing.contextId,
        })

        // Phase 1: Atomically claim case version & persist 'requested' enforcement record BEFORE calling upstream.
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'resolved',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
            resolutionReason: rawReason,
            resolvedAtIso: nowIso,
            enforcementAction: 'content_removed',
          },
          userAction: {
            actionId,
            reportId,
            targetUid: existing.targetUid,
            targetType: existing.contextType,
            targetId: existing.targetId,
            actionType: 'content_removed',
            reason: rawReason,
            actorUid: principal.uid,
            expiresAtIso: null,
            status: 'active',
            enforcementStatus: 'requested',
            upstreamPath: null,
            errorCode: null,
            errorMessage: null,
            attemptCount: 1,
            executedAtIso: null,
            idempotencyKey,
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'enforcement',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'enforcement_requested',
            previousStatus: existing.reviewStatus,
            newStatus: 'resolved',
            notes: rawReason,
            createdAtIso: nowIso,
          },
        })

        // Phase 2: Invoke pluggable authorized content removal executor and persist truthful outcome.
        const enforcement = await contentExecutor.removeContent({
          reportId,
          caseRef: existing.caseRef,
          actionId,
          actorUid: principal.uid,
          targetUid: existing.targetUid,
          targetType: existing.contextType,
          targetId: existing.targetId,
          contextId: existing.contextId,
          reason: rawReason,
        })

        const outcomeAuditAction =
          enforcement.status === 'executed'
            ? 'enforcement_executed'
            : enforcement.status === 'pending'
              ? 'enforcement_pending_iam'
              : 'enforcement_failed'

        const outcomeTimeIso = enforcement.executedAtIso || new Date().toISOString()
        const savedAction = await store.updateUserActionEnforcement({
          actionId,
          enforcementStatus: enforcement.status,
          upstreamPath: enforcement.upstreamPath,
          errorCode: enforcement.errorCode,
          errorMessage: enforcement.errorMessage,
          attemptCount: 1,
          executedAtIso: enforcement.executedAtIso,
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'enforcement',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: outcomeAuditAction,
            previousStatus: 'requested',
            newStatus: enforcement.status,
            notes:
              enforcement.status === 'executed'
                ? enforcement.alreadyRemoved
                  ? `Target content already absent at ${enforcement.upstreamPath || 'upstream'} (idempotent success).`
                  : `Target content removed from ${enforcement.upstreamPath || 'upstream'}.`
                : enforcement.errorMessage || `Enforcement ended in state "${enforcement.status}".`,
            createdAtIso: outcomeTimeIso,
          },
        })

        safeLogModerationEvent(outcomeAuditAction, {
          reportId,
          caseRef: existing.caseRef,
          actionId,
          targetType: existing.contextType,
          enforcementStatus: enforcement.status,
          executed: enforcement.executed,
          errorCode: enforcement.errorCode,
        })

        return res.json({
          ok: true,
          report: updated,
          enforcementAction: savedAction,
          enforcementStatus: enforcement.status,
          upstreamContentDeletionExecuted: enforcement.executed,
          note:
            enforcement.status === 'executed'
              ? enforcement.alreadyRemoved
                ? 'Target content was already removed upstream; enforcement confirmed idempotently.'
                : 'Target content has been removed upstream and recorded in the immutable audit log.'
              : enforcement.errorMessage ||
                'Removal request recorded; upstream deletion has not been executed.',
        })
      }

      if (action === 'temp_restrict') {
        if (!hasRole(principal, 'senior_moderator')) {
          return res.status(403).json({
            code: 'INSUFFICIENT_ROLE',
            error: 'Only senior moderators can temporarily restrict accounts.',
          })
        }
        if (!rawReason) {
          return res.status(400).json({
            code: 'REASON_REQUIRED',
            error: 'A reason is required for a temporary restriction.',
          })
        }
        const durationHours = Number(req.body?.durationHours)
        if (
          !Number.isInteger(durationHours) ||
          durationHours < 1 ||
          durationHours > MAX_TEMP_RESTRICTION_HOURS
        ) {
          return res.status(400).json({
            code: 'INVALID_DURATION',
            error: `Temporary restriction duration must be between 1 and ${MAX_TEMP_RESTRICTION_HOURS} hours. Permanent bans are not permitted.`,
          })
        }
        if (isTerminalCaseStatus(existing.reviewStatus)) {
          return res.status(400).json({
            code: 'INVALID_TRANSITION',
            error: 'Cannot restrict an account from a closed report.',
          })
        }
        const expiresAtIso = new Date(Date.now() + durationHours * 3_600_000).toISOString()
        const updated = await store.applyReportMutation({
          reportId,
          expectedVersion,
          patch: {
            reviewStatus: 'resolved',
            assignedAdminUid: existing.assignedAdminUid || principal.uid,
            resolutionReason: `${rawReason} (Temporary restriction: ${durationHours}h)`,
            resolvedAtIso: nowIso,
            enforcementAction: 'temp_restricted',
          },
          userAction: {
            actionId: generateActionId(),
            reportId,
            targetUid: existing.targetUid,
            targetType: 'user',
            targetId: existing.targetUid,
            actionType: 'temp_restricted',
            reason: rawReason,
            actorUid: principal.uid,
            expiresAtIso,
            status: 'active',
          },
          audit: {
            reportId,
            caseRef: existing.caseRef,
            eventScope: 'enforcement',
            actorUid: principal.uid,
            targetUid: existing.targetUid,
            action: 'account_restricted_temp',
            previousStatus: existing.reviewStatus,
            newStatus: 'resolved',
            notes: `${rawReason} (durationHours=${durationHours}, expiresAt=${expiresAtIso})`,
            createdAtIso: nowIso,
          },
        })
        return res.json({ ok: true, report: updated, expiresAtIso, durationHours })
      }

      return res.status(400).json({ code: 'INVALID_ACTION', error: 'Unsupported moderation action.' })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // POST /api/admin/moderation/reports/:reportId/enforcement/retry — Idempotent retry for pending/failed removals
  router.post(
    '/reports/:reportId/enforcement/retry',
    requireModerator('senior_moderator'),
    async (req, res) => {
      const principal = getPrincipal(req)
      const reportId = String(req.params.reportId || '').trim()
      if (!SAFE_REPORT_ID_PATTERN.test(reportId)) {
        return res.status(400).json({ code: 'INVALID_ID', error: 'Valid reportId is required.' })
      }
      try {
        const report = await store.getReportById(reportId)
        if (!report) {
          return res.status(404).json({ code: 'NOT_FOUND', error: 'Report not found.' })
        }
        const actions = await store.listUserActionsForReport(reportId)
        const targetAction = actions.find((a) => a.actionType === 'content_removed')
        if (!targetAction) {
          return res.status(404).json({
            code: 'ENFORCEMENT_NOT_FOUND',
            error: 'No content removal enforcement action exists for this report.',
          })
        }
        if (targetAction.enforcementStatus === 'executed') {
          return res.json({
            ok: true,
            alreadyExecuted: true,
            enforcementAction: targetAction,
            enforcementStatus: 'executed',
            upstreamContentDeletionExecuted: true,
            note: 'Content removal was already executed upstream.',
          })
        }

        const nextAttempt = (targetAction.attemptCount || 1) + 1
        const enforcement = await contentExecutor.removeContent({
          reportId,
          caseRef: report.caseRef,
          actionId: targetAction.actionId,
          actorUid: principal.uid,
          targetUid: targetAction.targetUid,
          targetType: targetAction.targetType,
          targetId: targetAction.targetId,
          contextId: report.contextId,
          reason: targetAction.reason,
        })

        const outcomeAuditAction =
          enforcement.status === 'executed'
            ? 'enforcement_executed'
            : enforcement.status === 'pending'
              ? 'enforcement_pending_iam'
              : 'enforcement_failed'

        const savedAction = await store.updateUserActionEnforcement({
          actionId: targetAction.actionId,
          enforcementStatus: enforcement.status,
          upstreamPath: enforcement.upstreamPath,
          errorCode: enforcement.errorCode,
          errorMessage: enforcement.errorMessage,
          attemptCount: nextAttempt,
          executedAtIso: enforcement.executedAtIso,
          audit: {
            reportId,
            caseRef: report.caseRef,
            eventScope: 'enforcement',
            actorUid: principal.uid,
            targetUid: targetAction.targetUid,
            action: outcomeAuditAction,
            previousStatus: targetAction.enforcementStatus || 'pending',
            newStatus: enforcement.status,
            notes:
              enforcement.status === 'executed'
                ? enforcement.alreadyRemoved
                  ? `Retry #${nextAttempt}: content already absent at ${enforcement.upstreamPath || 'upstream'}.`
                  : `Retry #${nextAttempt}: content removed from ${enforcement.upstreamPath || 'upstream'}.`
                : `Retry #${nextAttempt}: ${enforcement.errorMessage || enforcement.status}`,
            createdAtIso: enforcement.executedAtIso || new Date().toISOString(),
          },
        })

        return res.json({
          ok: true,
          enforcementAction: savedAction,
          enforcementStatus: enforcement.status,
          upstreamContentDeletionExecuted: enforcement.executed,
          note:
            enforcement.status === 'executed'
              ? 'Content removal confirmed upstream.'
              : enforcement.errorMessage || 'Upstream deletion remains incomplete.',
        })
      } catch (err) {
        return handleRouteError(res, err)
      }
    }
  )

  // GET /api/admin/moderation/audit — Append-only audit log
  router.get('/audit', requireModerator('viewer'), async (req, res) => {
    try {
      const eventScope = typeof req.query.eventScope === 'string' ? req.query.eventScope.trim() : undefined
      const reportId = typeof req.query.reportId === 'string' ? req.query.reportId.trim() : undefined
      const actorUid = typeof req.query.actorUid === 'string' ? req.query.actorUid.trim() : undefined
      if (eventScope && !VALID_AUDIT_SCOPES.has(eventScope)) {
        return res.status(400).json({ code: 'INVALID_SCOPE', error: 'Invalid audit event scope.' })
      }
      const page = parsePositiveInt(req.query.page, 1, 10_000)
      const pageSize = parsePositiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)
      const result = await store.listAudit({ eventScope, reportId, actorUid, page, pageSize })
      return res.json(result)
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  // Explicit immutable denial for audit mutation attempts
  const denyAuditMutation = (_req: express.Request, res: express.Response) => {
    res.status(403).json({
      code: 'AUDIT_IMMUTABLE',
      error: 'Moderation audit history is append-only and cannot be modified or deleted.',
    })
  }
  router.put('/audit', requireModerator('viewer'), denyAuditMutation)
  router.patch('/audit', requireModerator('viewer'), denyAuditMutation)
  router.delete('/audit', requireModerator('viewer'), denyAuditMutation)
  router.put('/audit/:auditId', requireModerator('viewer'), denyAuditMutation)
  router.patch('/audit/:auditId', requireModerator('viewer'), denyAuditMutation)
  router.delete('/audit/:auditId', requireModerator('viewer'), denyAuditMutation)

  // --- Moderator RBAC management ---

  router.get('/moderators', requireModerator('viewer'), async (_req, res) => {
    try {
      const moderators = await store.listModerators()
      return res.json({ items: moderators })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  router.post('/moderators', requireModerator('senior_moderator'), async (req, res) => {
    const principal = getPrincipal(req)
    const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : ''
    const role = String(req.body?.role || '').trim() as ModeratorRole
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : ''
    const displayName = typeof req.body?.displayName === 'string' ? sanitizeReportDetails(req.body.displayName).slice(0, 100) : ''

    if (!SAFE_REPORT_ID_PATTERN.test(uid)) {
      return res.status(400).json({ code: 'INVALID_UID', error: 'Valid Firebase UID is required.' })
    }
    if (!(MODERATOR_ROLES as readonly string[]).includes(role)) {
      return res.status(400).json({ code: 'INVALID_ROLE', error: 'Role must be viewer, moderator, or senior_moderator.' })
    }
    if (email && !SAFE_EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ code: 'INVALID_EMAIL', error: 'Invalid email address format.' })
    }
    if (uid === principal.uid && ROLE_RANK[role] > ROLE_RANK[principal.role]) {
      return res.status(403).json({ code: 'SELF_ESCALATION_DENIED', error: 'Cannot promote your own role.' })
    }

    try {
      const existing = await store.getModeratorByUid(uid)
      const nowIso = new Date().toISOString()
      const saved = await store.upsertModerator(
        {
          uid,
          email: email || existing?.email || null,
          displayName: displayName || existing?.displayName || null,
          role,
          status: 'active',
          addedByUid: principal.uid,
          createdAtIso: existing?.createdAtIso || nowIso,
          updatedAtIso: nowIso,
        },
        {
          reportId: null,
          caseRef: null,
          eventScope: 'moderator',
          actorUid: principal.uid,
          targetUid: uid,
          action: existing ? 'moderator_role_changed' : 'moderator_added',
          previousStatus: existing ? `${existing.role}:${existing.status}` : null,
          newStatus: `${role}:active`,
          notes: `Moderator ${existing ? 'updated' : 'added'} by ${principal.uid}.`,
          createdAtIso: nowIso,
        }
      )
      return res.status(existing ? 200 : 201).json({ ok: true, moderator: saved })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  router.patch('/moderators/:uid', requireModerator('senior_moderator'), async (req, res) => {
    const principal = getPrincipal(req)
    const uid = String(req.params.uid || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(uid)) {
      return res.status(400).json({ code: 'INVALID_UID', error: 'Valid moderator UID is required.' })
    }
    try {
      const existing = await store.getModeratorByUid(uid)
      if (!existing) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Moderator not found.' })
      }
      const nextRole = req.body?.role !== undefined ? (String(req.body.role).trim() as ModeratorRole) : existing.role
      const nextStatus =
        req.body?.status !== undefined ? (String(req.body.status).trim() as 'active' | 'revoked') : existing.status
      if (!(MODERATOR_ROLES as readonly string[]).includes(nextRole)) {
        return res.status(400).json({ code: 'INVALID_ROLE', error: 'Invalid moderator role.' })
      }
      if (nextStatus !== 'active' && nextStatus !== 'revoked') {
        return res.status(400).json({ code: 'INVALID_STATUS', error: 'Status must be active or revoked.' })
      }
      if (uid === principal.uid && ROLE_RANK[nextRole] > ROLE_RANK[principal.role]) {
        return res.status(403).json({ code: 'SELF_ESCALATION_DENIED', error: 'Cannot promote your own role.' })
      }
      const wasActiveSenior = existing.status === 'active' && existing.role === 'senior_moderator'
      const willBeActiveSenior = nextStatus === 'active' && nextRole === 'senior_moderator'
      if (wasActiveSenior && !willBeActiveSenior) {
        const activeSeniors = await store.countActiveSeniorModerators()
        if (activeSeniors <= 1) {
          return res.status(400).json({
            code: 'LAST_SENIOR_MODERATOR',
            error: 'Cannot demote or revoke the last active senior moderator.',
          })
        }
      }

      const nowIso = new Date().toISOString()
      const saved = await store.upsertModerator(
        {
          ...existing,
          role: nextRole,
          status: nextStatus,
          addedByUid: existing.addedByUid || principal.uid,
          updatedAtIso: nowIso,
        },
        {
          reportId: null,
          caseRef: null,
          eventScope: 'moderator',
          actorUid: principal.uid,
          targetUid: uid,
          action: nextStatus === 'revoked' ? 'moderator_removed' : 'moderator_role_changed',
          previousStatus: `${existing.role}:${existing.status}`,
          newStatus: `${nextRole}:${nextStatus}`,
          notes: `Updated by ${principal.uid}.`,
          createdAtIso: nowIso,
        }
      )
      return res.json({ ok: true, moderator: saved })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  router.delete('/moderators/:uid', requireModerator('senior_moderator'), async (req, res) => {
    const principal = getPrincipal(req)
    const uid = String(req.params.uid || '').trim()
    if (!SAFE_REPORT_ID_PATTERN.test(uid)) {
      return res.status(400).json({ code: 'INVALID_UID', error: 'Valid moderator UID is required.' })
    }
    try {
      const existing = await store.getModeratorByUid(uid)
      if (!existing) {
        return res.status(404).json({ code: 'NOT_FOUND', error: 'Moderator not found.' })
      }
      if (existing.status === 'active' && existing.role === 'senior_moderator') {
        const activeSeniors = await store.countActiveSeniorModerators()
        if (activeSeniors <= 1) {
          return res.status(400).json({
            code: 'LAST_SENIOR_MODERATOR',
            error: 'Cannot remove the last active senior moderator.',
          })
        }
      }
      const nowIso = new Date().toISOString()
      const saved = await store.upsertModerator(
        {
          ...existing,
          status: 'revoked',
          updatedAtIso: nowIso,
        },
        {
          reportId: null,
          caseRef: null,
          eventScope: 'moderator',
          actorUid: principal.uid,
          targetUid: uid,
          action: 'moderator_removed',
          previousStatus: `${existing.role}:${existing.status}`,
          newStatus: `${existing.role}:revoked`,
          notes: `Access revoked by ${principal.uid}.`,
          createdAtIso: nowIso,
        }
      )
      return res.json({ ok: true, moderator: saved })
    } catch (err) {
      return handleRouteError(res, err)
    }
  })

  return router
}
