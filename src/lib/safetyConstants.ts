export const REPORT_CATEGORY_LIST = [
  {
    id: 'harassment',
    label: 'Harassment or bullying',
    description: 'Targeted abuse, intimidation, or unwanted persistent contact.',
    defaultSeverity: 'high',
  },
  {
    id: 'hate_discrimination',
    label: 'Hate or discrimination',
    description: 'Slurs, dehumanizing language, or hatred toward protected groups.',
    defaultSeverity: 'high',
  },
  {
    id: 'sexual_inappropriate',
    label: 'Sexual or inappropriate content',
    description: 'Explicit, sexually suggestive, or otherwise unsafe content.',
    defaultSeverity: 'high',
  },
  {
    id: 'scam_fraud',
    label: 'Scam or fraud',
    description: 'Phishing, fake bookings, payment scams, or deceptive schemes.',
    defaultSeverity: 'high',
  },
  {
    id: 'spam',
    label: 'Spam',
    description: 'Repetitive promotional content, bots, or irrelevant flooding.',
    defaultSeverity: 'low',
  },
  {
    id: 'impersonation',
    label: 'Fake identity or impersonation',
    description: 'Pretending to be another traveler, brand, or public figure.',
    defaultSeverity: 'high',
  },
  {
    id: 'dangerous_travel_info',
    label: 'Dangerous or misleading travel information',
    description: 'Unsafe route advice, false hazard alerts, or harmful guidance.',
    defaultSeverity: 'normal',
  },
  {
    id: 'threats_violence',
    label: 'Threats or violence',
    description: 'Credible threats, self-harm encouragement, or violent content.',
    defaultSeverity: 'critical',
  },
  {
    id: 'privacy_violation',
    label: 'Privacy violation',
    description: 'Sharing private personal details, locations, or IDs without consent.',
    defaultSeverity: 'high',
  },
  {
    id: 'other',
    label: 'Other',
    description: 'Another safety concern not covered by the categories above.',
    defaultSeverity: 'normal',
  },
] as const

export type ReportReason = (typeof REPORT_CATEGORY_LIST)[number]['id']

export type LegacyReportReason = ReportReason | 'inappropriate' | 'scam'

export type ReportContextType = 'user' | 'post' | 'reel' | 'story' | 'comment' | 'message' | 'call'

export type ReportSeverity = 'low' | 'normal' | 'high' | 'critical'

export type EnforcementStatus = 'requested' | 'pending' | 'executed' | 'failed'

export const ENFORCEMENT_STATUSES: ReadonlyArray<EnforcementStatus> = [
  'requested',
  'pending',
  'executed',
  'failed',
]

export type ReportReviewStatus =
  | 'pending'
  | 'open'
  | 'in_review'
  | 'resolved'
  | 'actioned'
  | 'rejected'
  | 'dismissed'
  | 'escalated'

export const REPORT_TARGET_TYPES: ReadonlyArray<ReportContextType> = [
  'user',
  'post',
  'reel',
  'story',
  'comment',
  'message',
  'call',
]

export const REPORT_REASON_IDS: ReadonlyArray<ReportReason> = REPORT_CATEGORY_LIST.map(
  (c) => c.id
)

export const LEGACY_REPORT_REASON_IDS: ReadonlyArray<LegacyReportReason> = [
  ...REPORT_REASON_IDS,
  'inappropriate',
  'scam',
]

export const REPORT_SEVERITIES: ReadonlyArray<ReportSeverity> = [
  'low',
  'normal',
  'high',
  'critical',
]

export const REPORT_REVIEW_STATUSES: ReadonlyArray<ReportReviewStatus> = [
  'pending',
  'open',
  'in_review',
  'resolved',
  'actioned',
  'rejected',
  'dismissed',
  'escalated',
]

export type ModeratorRole = 'viewer' | 'moderator' | 'senior_moderator'

export const MODERATOR_ROLES: ReadonlyArray<ModeratorRole> = [
  'viewer',
  'moderator',
  'senior_moderator',
]

export type ModerationActionKind =
  | 'start_review'
  | 'assign'
  | 'resolve'
  | 'reject'
  | 'escalate'
  | 'remove_content'
  | 'warn_user'
  | 'temp_restrict'

export const MAX_TEMP_RESTRICTION_HOURS = 24 * 30 // 30 days max; no permanent bans in Phase 3.2

export const ALLOWED_CASE_TRANSITIONS: Record<ReportReviewStatus, ReadonlyArray<ReportReviewStatus>> = {
  pending: ['in_review', 'resolved', 'rejected', 'escalated'],
  open: ['in_review', 'resolved', 'rejected', 'escalated'],
  in_review: ['resolved', 'rejected', 'escalated'],
  escalated: ['in_review', 'resolved', 'rejected'],
  resolved: [],
  actioned: [],
  rejected: [],
  dismissed: [],
}

export function canTransitionCaseStatus(
  fromStatus: ReportReviewStatus,
  toStatus: ReportReviewStatus
): boolean {
  const allowed = ALLOWED_CASE_TRANSITIONS[fromStatus] || []
  return allowed.includes(toStatus)
}

export function isTerminalCaseStatus(status: ReportReviewStatus): boolean {
  return (
    status === 'resolved' ||
    status === 'actioned' ||
    status === 'rejected' ||
    status === 'dismissed'
  )
}

export const MAX_REPORT_DETAILS_LENGTH = 1000
export const MAX_REPORT_EVIDENCE_REF_LENGTH = 256
export const MAX_REPORT_BODY_BYTES = 4096
export const SAFE_REPORT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
export const SAFE_CASE_REF_PATTERN = /^CASE-[0-9]{8}-[A-Z0-9]{6,12}$/
export const SAFE_EVIDENCE_REF_PATTERN = /^[a-zA-Z0-9_:/-]{1,256}$/

const CATEGORY_MAP = new Map<string, (typeof REPORT_CATEGORY_LIST)[number]>(
  REPORT_CATEGORY_LIST.map((entry) => [entry.id, entry])
)

const LEGACY_ALIAS_MAP: Record<string, ReportReason> = {
  inappropriate: 'sexual_inappropriate',
  scam: 'scam_fraud',
}

export function isValidReportReason(value: unknown): value is ReportReason {
  return typeof value === 'string' && CATEGORY_MAP.has(value)
}

export function normalizeReportReason(value: unknown): ReportReason | null {
  if (typeof value !== 'string') return null
  const clean = value.trim().toLowerCase()
  if (CATEGORY_MAP.has(clean)) return clean as ReportReason
  return LEGACY_ALIAS_MAP[clean] || null
}

export function isValidReportTargetType(value: unknown): value is ReportContextType {
  return typeof value === 'string' && (REPORT_TARGET_TYPES as readonly string[]).includes(value)
}

export function getReportCategoryMeta(reason: ReportReason) {
  return CATEGORY_MAP.get(reason) || CATEGORY_MAP.get('other')!
}

export function classifyReportSeverity(reason: ReportReason): ReportSeverity {
  return getReportCategoryMeta(reason).defaultSeverity
}

/**
 * Strips ASCII control characters (except standard newlines/tabs) and trims details safely.
 */
export function sanitizeReportDetails(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
  return cleaned.slice(0, MAX_REPORT_DETAILS_LENGTH)
}

/**
 * Builds a minimal, privacy-safe evidence pointer without ever embedding private message content or PII.
 */
export function buildEvidenceRef(params: {
  targetType: ReportContextType
  targetId: string
  targetUid: string
  parentContextId?: string
}): string {
  const { targetType, targetId, targetUid, parentContextId } = params
  let candidate = ''
  switch (targetType) {
    case 'user':
      candidate = `user:${targetUid}`
      break
    case 'post':
      candidate = `post:${targetId}`
      break
    case 'reel':
      candidate = `reel:${targetId}`
      break
    case 'story':
      candidate = `story:${targetId}`
      break
    case 'comment':
      candidate = parentContextId
        ? `post:${parentContextId}/comment:${targetId}`
        : `comment:${targetId}`
      break
    case 'message':
      candidate = parentContextId
        ? `chat:${parentContextId}/msg:${targetId}`
        : `msg:${targetId}`
      break
    case 'call':
      candidate = `call:${targetId}`
      break
  }
  const safe = candidate.slice(0, MAX_REPORT_EVIDENCE_REF_LENGTH)
  return SAFE_EVIDENCE_REF_PATTERN.test(safe) ? safe : `target:${targetType}`
}
