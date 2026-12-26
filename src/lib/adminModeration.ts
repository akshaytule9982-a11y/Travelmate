import { auth } from './firebase'
import type {
  EnforcementStatus,
  ModerationActionKind,
  ModeratorRole,
  ReportContextType,
  ReportReason,
  ReportReviewStatus,
  ReportSeverity,
} from './safetyConstants'

export interface ModerationSessionInfo {
  uid: string
  email: string
  role: ModeratorRole
  source: 'database' | 'env_bootstrap'
  storeConfigured: boolean
  storeBackend: 'postgres-rest' | 'memory' | 'unconfigured'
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
  createdAtIso: string
  updatedAtIso?: string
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

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface ReportDetailResponse {
  report: AdminModerationReport
  relatedReports: AdminModerationReport[]
  auditHistory: AdminModerationAuditEntry[]
  enforcementActions: ModerationUserActionRecord[]
  priorTargetActions: ModerationUserActionRecord[]
}

export interface EvidenceReferenceResponse {
  reportId: string
  caseRef: string
  contextType: ReportContextType
  targetId: string
  contextId: string
  evidenceRef: string
  accessedAtIso: string
  accessedByUid: string
  messageBodyAvailable: boolean
  note: string
}

export class AdminModerationApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AdminModerationApiError'
    this.status = status
    this.code = code
  }
}

async function getBearerToken(): Promise<string> {
  const fbUser = auth.currentUser
  if (!fbUser) {
    throw new AdminModerationApiError(401, 'TOKEN_MISSING', 'Please sign in to access moderation tools.')
  }
  const token = await fbUser.getIdToken()
  if (!token) {
    throw new AdminModerationApiError(401, 'TOKEN_MISSING', 'Unable to obtain authentication token.')
  }
  return token
}

async function modRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken()
  const res = await fetch(`/api/admin/moderation${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, any>
  if (!res.ok) {
    throw new AdminModerationApiError(
      res.status,
      String(data.code || 'REQUEST_FAILED'),
      String(data.error || `Request failed (HTTP ${res.status}).`)
    )
  }
  return data as T
}

export function fetchModerationSession(): Promise<ModerationSessionInfo> {
  return modRequest<ModerationSessionInfo>('/me')
}

export function fetchModerationOverview(): Promise<ModerationOverviewStats> {
  return modRequest<ModerationOverviewStats>('/overview')
}

export interface FetchReportsParams {
  search?: string
  category?: string
  severity?: string
  status?: string
  dateFrom?: string
  dateTo?: string
  sort?: 'newest' | 'oldest' | 'severity'
  page?: number
  pageSize?: number
}

export function fetchModerationReports(
  params: FetchReportsParams
): Promise<PaginatedResult<AdminModerationReport>> {
  const qs = new URLSearchParams()
  if (params.search?.trim()) qs.set('search', params.search.trim())
  if (params.category) qs.set('category', params.category)
  if (params.severity) qs.set('severity', params.severity)
  if (params.status) qs.set('status', params.status)
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom)
  if (params.dateTo) qs.set('dateTo', params.dateTo)
  if (params.sort) qs.set('sort', params.sort)
  if (params.page) qs.set('page', String(params.page))
  if (params.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return modRequest<PaginatedResult<AdminModerationReport>>(`/reports${suffix}`)
}

export function fetchReportDetail(reportId: string): Promise<ReportDetailResponse> {
  return modRequest<ReportDetailResponse>(`/reports/${encodeURIComponent(reportId)}`)
}

export function fetchReportEvidence(reportId: string): Promise<EvidenceReferenceResponse> {
  return modRequest<EvidenceReferenceResponse>(`/reports/${encodeURIComponent(reportId)}/evidence`)
}

export interface ExecuteModerationActionPayload {
  action: ModerationActionKind
  expectedVersion: number
  reason?: string
  assigneeUid?: string
  durationHours?: number
}

export function executeModerationAction(
  reportId: string,
  payload: ExecuteModerationActionPayload
): Promise<{
  ok: boolean
  report: AdminModerationReport
  note?: string
  expiresAtIso?: string
  durationHours?: number
  enforcementAction?: ModerationUserActionRecord
  enforcementStatus?: EnforcementStatus
  upstreamContentDeletionExecuted?: boolean
}> {
  return modRequest(`/reports/${encodeURIComponent(reportId)}/actions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function retryContentEnforcement(reportId: string): Promise<{
  ok: boolean
  alreadyExecuted?: boolean
  enforcementAction: ModerationUserActionRecord
  enforcementStatus: EnforcementStatus
  upstreamContentDeletionExecuted: boolean
  note?: string
}> {
  return modRequest(`/reports/${encodeURIComponent(reportId)}/enforcement/retry`, {
    method: 'POST',
  })
}

export interface FetchAuditParams {
  eventScope?: string
  reportId?: string
  actorUid?: string
  page?: number
  pageSize?: number
}

export function fetchModerationAudit(
  params: FetchAuditParams
): Promise<PaginatedResult<AdminModerationAuditEntry>> {
  const qs = new URLSearchParams()
  if (params.eventScope) qs.set('eventScope', params.eventScope)
  if (params.reportId?.trim()) qs.set('reportId', params.reportId.trim())
  if (params.actorUid?.trim()) qs.set('actorUid', params.actorUid.trim())
  if (params.page) qs.set('page', String(params.page))
  if (params.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return modRequest<PaginatedResult<AdminModerationAuditEntry>>(`/audit${suffix}`)
}

export function fetchModerators(): Promise<{ items: ModeratorRecord[] }> {
  return modRequest<{ items: ModeratorRecord[] }>('/moderators')
}

export function addOrUpdateModerator(payload: {
  uid: string
  email?: string
  displayName?: string
  role: ModeratorRole
}): Promise<{ ok: boolean; moderator: ModeratorRecord }> {
  return modRequest('/moderators', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateModeratorRoleOrStatus(
  uid: string,
  payload: { role?: ModeratorRole; status?: 'active' | 'revoked' }
): Promise<{ ok: boolean; moderator: ModeratorRecord }> {
  return modRequest(`/moderators/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function revokeModerator(uid: string): Promise<{ ok: boolean; moderator: ModeratorRecord }> {
  return modRequest(`/moderators/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  })
}
