import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  FileSearch,
  History,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import {
  addOrUpdateModerator,
  AdminModerationApiError,
  executeModerationAction,
  fetchModerationAudit,
  fetchModerationOverview,
  fetchModerationReports,
  fetchModerators,
  fetchModerationSession,
  fetchReportDetail,
  fetchReportEvidence,
  retryContentEnforcement,
  revokeModerator,
  updateModeratorRoleOrStatus,
  type AdminModerationAuditEntry,
  type AdminModerationReport,
  type EvidenceReferenceResponse,
  type ModerationOverviewStats,
  type ModerationSessionInfo,
  type ModeratorRecord,
  type PaginatedResult,
  type ReportDetailResponse,
} from '../lib/adminModeration'
import {
  canTransitionCaseStatus,
  isTerminalCaseStatus,
  MAX_TEMP_RESTRICTION_HOURS,
  MODERATOR_ROLES,
  REPORT_CATEGORY_LIST,
  REPORT_SEVERITIES,
  type EnforcementStatus,
  type ModerationActionKind,
  type ModeratorRole,
  type ReportReviewStatus,
  type ReportSeverity,
} from '../lib/safetyConstants'

function enforcementStatusBadge(status: EnforcementStatus | undefined): {
  label: string
  classes: string
} {
  switch (status) {
    case 'executed':
      return {
        label: 'Executed',
        classes: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      }
    case 'failed':
      return {
        label: 'Failed',
        classes: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
      }
    case 'requested':
      return {
        label: 'Requested',
        classes: 'bg-blue-50 text-[#0062E6] border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
      }
    case 'pending':
    default:
      return {
        label: 'Pending',
        classes: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      }
  }
}

type DashboardTab = 'overview' | 'queue' | 'audit' | 'moderators'

interface ConfirmDialogState {
  title: string
  description: string
  confirmLabel: string
  tone: 'primary' | 'danger' | 'amber'
  onConfirm: () => Promise<void>
}

const ROLE_LABELS: Record<ModeratorRole, string> = {
  viewer: 'Viewer',
  moderator: 'Moderator',
  senior_moderator: 'Senior Moderator',
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  open: 'Pending',
  in_review: 'Under Review',
  resolved: 'Resolved',
  actioned: 'Resolved',
  rejected: 'Rejected',
  dismissed: 'Rejected',
  escalated: 'Escalated',
}

function getCategoryLabel(reason: string): string {
  const match = REPORT_CATEGORY_LIST.find((c) => c.id === reason)
  return match ? match.label : reason.replace(/_/g, ' ')
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return '—'
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatAvgHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return '—'
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60))
    return `${mins}m`
  }
  return `${hours.toFixed(1)}h`
}

function severityBadgeClasses(severity: ReportSeverity): string {
  switch (severity) {
    case 'critical':
      return 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
    case 'high':
      return 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800'
    case 'normal':
      return 'bg-blue-50 text-[#0055CC] border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  }
}

function statusBadgeClasses(status: ReportReviewStatus): string {
  switch (status) {
    case 'pending':
    case 'open':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
    case 'in_review':
      return 'bg-sky-50 text-[#0066CC] border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800'
    case 'escalated':
      return 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800'
    case 'resolved':
    case 'actioned':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
    case 'rejected':
    case 'dismissed':
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  }
}

export default function AdminModerationDashboard() {
  const nav = useNavigate()
  const { user, loading: authLoading } = useAuth()

  const [session, setSession] = useState<ModerationSessionInfo | null>(null)
  const [authState, setAuthState] = useState<'loading' | 'unauth' | 'forbidden' | 'ready' | 'error'>('loading')
  const [authErrorMsg, setAuthErrorMsg] = useState('')
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview')

  const [overview, setOverview] = useState<ModerationOverviewStats | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [overviewError, setOverviewError] = useState('')

  // Queue filters & state
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [filterSeverity, setFilterSeverity] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'severity'>('newest')
  const [queuePage, setQueuePage] = useState(1)
  const [queueData, setQueueData] = useState<PaginatedResult<AdminModerationReport> | null>(null)
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueError, setQueueError] = useState('')

  // Case investigation drawer state
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ReportDetailResponse | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [evidenceRefData, setEvidenceRefData] = useState<EvidenceReferenceResponse | null>(null)
  const [evidenceLoading, setEvidenceLoading] = useState(false)
  const [evidenceError, setEvidenceError] = useState('')

  // Action form state inside drawer
  const [actionReason, setActionReason] = useState('')
  const [assignTargetUid, setAssignTargetUid] = useState('')
  const [tempRestrictHours, setTempRestrictHours] = useState(24)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionFeedback, setActionFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

  // Audit history tab state
  const [auditScopeFilter, setAuditScopeFilter] = useState('')
  const [auditReportFilter, setAuditReportFilter] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const [auditData, setAuditData] = useState<PaginatedResult<AdminModerationAuditEntry> | null>(null)
  const [auditLoading, setAuditLoading] = useState(false)
  const [auditError, setAuditError] = useState('')

  // Moderators tab state
  const [moderators, setModerators] = useState<ModeratorRecord[]>([])
  const [moderatorsLoading, setModeratorsLoading] = useState(false)
  const [moderatorsError, setModeratorsError] = useState('')
  const [newModUid, setNewModUid] = useState('')
  const [newModEmail, setNewModEmail] = useState('')
  const [newModDisplayName, setNewModDisplayName] = useState('')
  const [newModRole, setNewModRole] = useState<ModeratorRole>('moderator')
  const [modFeedback, setModFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)

  const canModerate = session?.role === 'moderator' || session?.role === 'senior_moderator'
  const isSenior = session?.role === 'senior_moderator'
  const storeConfigured = session?.storeConfigured ?? false

  const verifySession = useCallback(async () => {
    if (authLoading) return
    if (!user) {
      setSession(null)
      setAuthState('unauth')
      return
    }
    setAuthState('loading')
    setAuthErrorMsg('')
    try {
      const info = await fetchModerationSession()
      setSession(info)
      setAuthState('ready')
    } catch (err) {
      if (err instanceof AdminModerationApiError) {
        if (err.status === 401) {
          setAuthState('unauth')
          return
        }
        if (err.status === 403) {
          setAuthErrorMsg(err.message)
          setAuthState('forbidden')
          return
        }
        setAuthErrorMsg(err.message)
      } else {
        setAuthErrorMsg('Unable to verify moderator permissions right now.')
      }
      setAuthState('error')
    }
  }, [authLoading, user])

  useEffect(() => {
    void verifySession()
  }, [verifySession])

  const loadOverview = useCallback(async () => {
    if (!session?.storeConfigured) {
      setOverview(null)
      setOverviewError('')
      return
    }
    setOverviewLoading(true)
    setOverviewError('')
    try {
      const stats = await fetchModerationOverview()
      setOverview(stats)
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.')
    } finally {
      setOverviewLoading(false)
    }
  }, [session?.storeConfigured])

  const loadQueue = useCallback(async () => {
    if (!session?.storeConfigured) {
      setQueueData(null)
      setQueueError('')
      return
    }
    setQueueLoading(true)
    setQueueError('')
    try {
      const result = await fetchModerationReports({
        search: appliedSearch,
        category: filterCategory,
        severity: filterSeverity,
        status: filterStatus,
        dateFrom: filterDateFrom || undefined,
        dateTo: filterDateTo ? `${filterDateTo}T23:59:59.999Z` : undefined,
        sort: sortOrder,
        page: queuePage,
        pageSize: 20,
      })
      setQueueData(result)
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Unable to load moderation queue.')
    } finally {
      setQueueLoading(false)
    }
  }, [
    session?.storeConfigured,
    appliedSearch,
    filterCategory,
    filterSeverity,
    filterStatus,
    filterDateFrom,
    filterDateTo,
    sortOrder,
    queuePage,
  ])

  const loadAudit = useCallback(async () => {
    if (!session?.storeConfigured) {
      setAuditData(null)
      setAuditError('')
      return
    }
    setAuditLoading(true)
    setAuditError('')
    try {
      const result = await fetchModerationAudit({
        eventScope: auditScopeFilter || undefined,
        reportId: auditReportFilter || undefined,
        page: auditPage,
        pageSize: 25,
      })
      setAuditData(result)
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to load audit history.')
    } finally {
      setAuditLoading(false)
    }
  }, [session?.storeConfigured, auditScopeFilter, auditReportFilter, auditPage])

  const loadModerators = useCallback(async () => {
    if (!session?.storeConfigured) {
      setModerators([])
      setModeratorsError('')
      return
    }
    setModeratorsLoading(true)
    setModeratorsError('')
    try {
      const result = await fetchModerators()
      setModerators(result.items)
    } catch (err) {
      setModeratorsError(err instanceof Error ? err.message : 'Unable to load moderators list.')
    } finally {
      setModeratorsLoading(false)
    }
  }, [session?.storeConfigured])

  useEffect(() => {
    if (authState !== 'ready') return
    if (activeTab === 'overview') void loadOverview()
    if (activeTab === 'queue') void loadQueue()
    if (activeTab === 'audit') void loadAudit()
    if (activeTab === 'moderators') void loadModerators()
  }, [authState, activeTab, loadOverview, loadQueue, loadAudit, loadModerators])

  const openReportDetail = useCallback(async (reportId: string) => {
    setSelectedReportId(reportId)
    setDetail(null)
    setDetailError('')
    setDetailLoading(true)
    setEvidenceRefData(null)
    setEvidenceError('')
    setActionFeedback(null)
    setActionReason('')
    setAssignTargetUid('')
    try {
      const res = await fetchReportDetail(reportId)
      setDetail(res)
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to load case details.')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const refreshActiveReportAndLists = useCallback(
    async (reportId: string) => {
      try {
        const res = await fetchReportDetail(reportId)
        setDetail(res)
      } catch {
        // leave current error state untouched
      }
      if (activeTab === 'queue') void loadQueue()
      void loadOverview()
    },
    [activeTab, loadQueue, loadOverview]
  )

  const handleLoadEvidence = async () => {
    if (!detail || !canModerate) return
    setEvidenceLoading(true)
    setEvidenceError('')
    try {
      const ev = await fetchReportEvidence(detail.report.reportId)
      setEvidenceRefData(ev)
      await refreshActiveReportAndLists(detail.report.reportId)
    } catch (err) {
      setEvidenceError(err instanceof Error ? err.message : 'Unable to access evidence reference.')
    } finally {
      setEvidenceLoading(false)
    }
  }

  const runCaseAction = async (
    action: ModerationActionKind,
    extras?: { assigneeUid?: string; durationHours?: number }
  ) => {
    if (!detail) return
    setActionBusy(true)
    setActionFeedback(null)
    try {
      const result = await executeModerationAction(detail.report.reportId, {
        action,
        expectedVersion: detail.report.version,
        reason: actionReason.trim() || undefined,
        assigneeUid: extras?.assigneeUid,
        durationHours: extras?.durationHours,
      })
      setActionFeedback({
        kind: 'success',
        message: result.note || `Action "${action.replace(/_/g, ' ')}" recorded successfully.`,
      })
      setActionReason('')
      await refreshActiveReportAndLists(detail.report.reportId)
    } catch (err) {
      const message =
        err instanceof AdminModerationApiError && err.status === 409
          ? 'Conflict: another moderator updated this case first. Refreshing latest state...'
          : err instanceof Error
            ? err.message
            : 'Unable to complete moderation action.'
      setActionFeedback({ kind: 'error', message })
      if (err instanceof AdminModerationApiError && err.status === 409) {
        await refreshActiveReportAndLists(detail.report.reportId)
      }
    } finally {
      setActionBusy(false)
    }
  }

  const requestActionWithConfirm = (
    action: ModerationActionKind,
    opts: { title: string; description: string; confirmLabel: string; tone: 'primary' | 'danger' | 'amber'; durationHours?: number }
  ) => {
    if (!detail) return
    setConfirmDialog({
      title: opts.title,
      description: opts.description,
      confirmLabel: opts.confirmLabel,
      tone: opts.tone,
      onConfirm: () => runCaseAction(action, opts.durationHours ? { durationHours: opts.durationHours } : undefined),
    })
  }

  const handleConfirmExecute = async () => {
    if (!confirmDialog) return
    setConfirmBusy(true)
    try {
      await confirmDialog.onConfirm()
    } finally {
      setConfirmBusy(false)
      setConfirmDialog(null)
    }
  }

  const handleAddModerator = async (e: React.FormEvent) => {
    e.preventDefault()
    setModFeedback(null)
    try {
      await addOrUpdateModerator({
        uid: newModUid.trim(),
        email: newModEmail.trim() || undefined,
        displayName: newModDisplayName.trim() || undefined,
        role: newModRole,
      })
      setNewModUid('')
      setNewModEmail('')
      setNewModDisplayName('')
      setModFeedback({ kind: 'success', message: 'Moderator access saved and audit-logged.' })
      void loadModerators()
    } catch (err) {
      setModFeedback({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to save moderator.' })
    }
  }

  // --- Gate screens ---

  if (authLoading || authState === 'loading') {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex flex-col items-center justify-center p-6">
        <div className="w-8 h-8 rounded-full border-2 border-[#0072FF] border-t-transparent animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Verifying moderator permissions...
        </p>
      </div>
    )
  }

  if (authState === 'unauth') {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-8 shadow-sm text-center space-y-5">
          <div className="flex justify-center">
            <TravelMateLogo variant="inline" size="sm" showTagline={false} />
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-[#0072FF] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[#1A1D29] dark:text-white">
              Internal Moderation Console
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sign in with an authorized moderator account to continue.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => nav('/login')}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0072FF] hover:bg-[#005DD1] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => nav('/home')}
              className="w-full py-2.5 px-4 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Return to TravelMate
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (authState === 'forbidden' || authState === 'error') {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-8 shadow-sm text-center space-y-5">
          <div className="flex justify-center">
            <TravelMateLogo variant="inline" size="sm" showTagline={false} />
          </div>
          <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[#1A1D29] dark:text-white">
              {authState === 'forbidden' ? 'Access Restricted' : 'Verification Error'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {authErrorMsg || 'Your account is not authorized to access the moderation console.'}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            {authState === 'error' && (
              <button
                type="button"
                onClick={() => void verifySession()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0072FF] hover:bg-[#005DD1] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Retry Verification
              </button>
            )}
            <button
              type="button"
              onClick={() => nav('/home')}
              className="w-full py-2.5 px-4 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Return to TravelMate
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-[#1A1D29] dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-[#E6EAF2] dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <TravelMateLogo variant="inline" size="sm" showTagline={false} />
            <span className="hidden sm:inline-block h-5 w-px bg-[#E6EAF2] dark:bg-slate-700" />
            <div className="hidden sm:flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
              <Shield className="w-4 h-4 text-[#0072FF] shrink-0" />
              <span>Moderation Console</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {session && (
              <div className="flex items-center gap-2 text-xs">
                <span className="hidden md:inline text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                  {session.email || session.uid}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-blue-50 text-[#0062E6] border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 font-semibold">
                  {ROLE_LABELS[session.role]}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => nav('/home')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back to App</span>
            </button>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto border-t border-[#F1F5F9] dark:border-slate-800/80">
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'queue', label: 'Report Queue', icon: FileSearch },
              { id: 'audit', label: 'Audit History', icon: History },
              { id: 'moderators', label: 'Moderators', icon: UserCog },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#0072FF] text-[#0072FF]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            )
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Honest PostgreSQL unconfigured banner */}
        {!storeConfigured && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 sm:p-5 flex items-start gap-3">
            <Database className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Durable PostgreSQL moderation database is not configured
              </p>
              <p className="text-amber-800 dark:text-amber-300/90 text-xs sm:text-sm leading-relaxed">
                Live metrics, report queue records, audit history, and moderator management require{' '}
                <code className="font-mono text-xs">CREDENTIALS_STORE_URL</code> and{' '}
                <code className="font-mono text-xs">CREDENTIALS_SERVICE_KEY</code> with migrations{' '}
                <code className="font-mono text-xs">20261221_moderation_reports_audit.sql</code>,{' '}
                <code className="font-mono text-xs">20261223_phase31_reporting_outbox.sql</code>,{' '}
                <code className="font-mono text-xs">20261223_phase32_admin_moderation.sql</code>, and{' '}
                <code className="font-mono text-xs">20261224_phase33_enforcement_lifecycle.sql</code> applied.
                No placeholder or fabricated data is shown.
              </p>
            </div>
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <section className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold text-[#1A1D29] dark:text-white">Moderation Overview</h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Live counts sourced directly from the moderation database.
                </p>
              </div>
              {storeConfigured && (
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  disabled={overviewLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              )}
            </div>

            {overviewError && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-700 dark:text-red-300">
                {overviewError}
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {[
                { label: 'Pending Reports', value: overview ? String(overview.totalPending) : '—', icon: Clock, accent: 'text-amber-600' },
                { label: 'Urgent (High / Critical)', value: overview ? String(overview.urgent) : '—', icon: AlertTriangle, accent: 'text-red-600' },
                { label: 'Under Investigation', value: overview ? String(overview.underReview) : '—', icon: FileSearch, accent: 'text-[#0072FF]' },
                { label: 'Escalated Cases', value: overview ? String(overview.escalated) : '—', icon: ShieldAlert, accent: 'text-purple-600' },
                { label: 'Resolved Reports', value: overview ? String(overview.resolved) : '—', icon: CheckCircle2, accent: 'text-emerald-600' },
                { label: 'Rejected Reports', value: overview ? String(overview.rejected) : '—', icon: XCircle, accent: 'text-slate-600' },
                { label: 'Received Today (UTC)', value: overview ? String(overview.receivedToday) : '—', icon: ShieldCheck, accent: 'text-cyan-600' },
                {
                  label: 'Avg. Time to Resolution',
                  value: overview ? formatAvgHours(overview.avgResolutionHours) : '—',
                  sub: overview && overview.resolvedSampleCount === 0 ? 'Insufficient resolved data' : undefined,
                  icon: Clock,
                  accent: 'text-[#0072FF]',
                },
              ].map((card) => {
                const Icon = card.icon
                return (
                  <div
                    key={card.label}
                    className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {card.label}
                      </span>
                      <Icon className={`w-4 h-4 ${card.accent}`} />
                    </div>
                    <div className="text-2xl font-extrabold text-[#1A1D29] dark:text-white tabular-nums">
                      {overviewLoading ? '…' : card.value}
                    </div>
                    {card.sub && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{card.sub}</p>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* REPORT QUEUE TAB */}
        {activeTab === 'queue' && (
          <section className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setQueuePage(1)
                  setAppliedSearch(searchInput.trim())
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search case ref, report ID, or target ID..."
                    aria-label="Search reports"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#0072FF]/30"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#0072FF] hover:bg-[#005DD1] text-white text-sm font-semibold cursor-pointer"
                >
                  Search
                </button>
              </form>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                <select
                  aria-label="Filter by status"
                  value={filterStatus}
                  onChange={(e) => {
                    setFilterStatus(e.target.value)
                    setQueuePage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="in_review">Under Review</option>
                  <option value="escalated">Escalated</option>
                  <option value="resolved">Resolved</option>
                  <option value="rejected">Rejected</option>
                </select>

                <select
                  aria-label="Filter by severity"
                  value={filterSeverity}
                  onChange={(e) => {
                    setFilterSeverity(e.target.value)
                    setQueuePage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="">All Severities</option>
                  {REPORT_SEVERITIES.map((sev) => (
                    <option key={sev} value={sev}>
                      {sev.charAt(0).toUpperCase() + sev.slice(1)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by category"
                  value={filterCategory}
                  onChange={(e) => {
                    setFilterCategory(e.target.value)
                    setQueuePage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="">All Categories</option>
                  {REPORT_CATEGORY_LIST.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  aria-label="Submitted from date"
                  value={filterDateFrom}
                  onChange={(e) => {
                    setFilterDateFrom(e.target.value)
                    setQueuePage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                />

                <select
                  aria-label="Sort order"
                  value={sortOrder}
                  onChange={(e) => {
                    setSortOrder(e.target.value as 'newest' | 'oldest' | 'severity')
                    setQueuePage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="newest">Sort: Newest</option>
                  <option value="oldest">Sort: Oldest</option>
                  <option value="severity">Sort: Severity</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <label htmlFor="queue-date-to" className="font-medium">To date:</label>
                  <input
                    id="queue-date-to"
                    type="date"
                    value={filterDateTo}
                    onChange={(e) => {
                      setFilterDateTo(e.target.value)
                      setQueuePage(1)
                    }}
                    className="px-2 py-1 rounded-lg border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('')
                    setAppliedSearch('')
                    setFilterCategory('')
                    setFilterSeverity('')
                    setFilterStatus('')
                    setFilterDateFrom('')
                    setFilterDateTo('')
                    setSortOrder('newest')
                    setQueuePage(1)
                  }}
                  className="text-[#0072FF] font-semibold hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            </div>

            {queueError && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-700 dark:text-red-300">
                {queueError}
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl overflow-hidden">
              {!storeConfigured ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Connect PostgreSQL moderation storage to browse submitted reports.
                </div>
              ) : queueLoading ? (
                <div className="p-10 text-center text-sm text-slate-500">Loading reports...</div>
              ) : !queueData || queueData.items.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No reports match the current filters.
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFF] dark:bg-slate-950 border-b border-[#E6EAF2] dark:border-slate-800 text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Case Ref</th>
                          <th className="px-4 py-3 font-semibold">Category</th>
                          <th className="px-4 py-3 font-semibold">Target</th>
                          <th className="px-4 py-3 font-semibold">Severity</th>
                          <th className="px-4 py-3 font-semibold">Submitted</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 font-semibold">Assigned</th>
                          <th className="px-4 py-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
                        {queueData.items.map((r) => (
                          <tr
                            key={r.reportId}
                            className="hover:bg-[#F8FAFF] dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <td className="px-4 py-3 font-mono font-semibold text-[#1A1D29] dark:text-white whitespace-nowrap">
                              {r.caseRef}
                              {r.suspiciousFlag && (
                                <span
                                  title={r.suspiciousReason || 'Flagged for review'}
                                  className="ml-1.5 inline-flex items-center text-amber-600"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 max-w-[180px] truncate">{getCategoryLabel(r.reason)}</td>
                            <td className="px-4 py-3">
                              <span className="font-semibold capitalize">{r.contextType}</span>
                              <span className="text-slate-500 ml-1 font-mono">{r.targetId.slice(0, 18)}</span>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${severityBadgeClasses(r.severity)}`}>
                                {r.severity}
                              </span>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                              {formatDateTime(r.createdAtIso)}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClasses(r.reviewStatus)}`}>
                                {STATUS_LABELS[r.reviewStatus] || r.reviewStatus}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400 max-w-[120px] truncate">
                              {r.assignedAdminUid || 'Unassigned'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => void openReportDetail(r.reportId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0062E6] dark:bg-blue-950/60 dark:text-blue-300 font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Review
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden divide-y divide-[#F1F5F9] dark:divide-slate-800">
                    {queueData.items.map((r) => (
                      <div key={r.reportId} className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold">{r.caseRef}</span>
                          <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${severityBadgeClasses(r.severity)}`}>
                            {r.severity}
                          </span>
                        </div>
                        <p className="text-sm font-semibold">{getCategoryLabel(r.reason)}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="capitalize">{r.contextType}:</span>
                          <span className="font-mono truncate">{r.targetId}</span>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadgeClasses(r.reviewStatus)}`}>
                            {STATUS_LABELS[r.reviewStatus] || r.reviewStatus}
                          </span>
                          <button
                            type="button"
                            onClick={() => void openReportDetail(r.reportId)}
                            className="px-3 py-1.5 rounded-lg bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                          >
                            Inspect Case
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Pagination */}
                  <div className="px-4 py-3 border-t border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      Page {queueData.page} of {queueData.totalPages} ({queueData.total} total)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={queueData.page <= 1}
                        onClick={() => setQueuePage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={queueData.page >= queueData.totalPages}
                        onClick={() => setQueuePage((p) => p + 1)}
                        className="px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* AUDIT HISTORY TAB */}
        {activeTab === 'audit' && (
          <section className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="flex flex-wrap gap-2.5">
                <select
                  aria-label="Filter audit scope"
                  value={auditScopeFilter}
                  onChange={(e) => {
                    setAuditScopeFilter(e.target.value)
                    setAuditPage(1)
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="">All Scopes</option>
                  <option value="report">Report Decisions</option>
                  <option value="evidence">Evidence Access</option>
                  <option value="enforcement">Enforcement Actions</option>
                  <option value="moderator">Moderator Role Changes</option>
                </select>
                <input
                  type="text"
                  aria-label="Filter by report ID"
                  value={auditReportFilter}
                  onChange={(e) => {
                    setAuditReportFilter(e.target.value)
                    setAuditPage(1)
                  }}
                  placeholder="Filter by report ID..."
                  className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-xs"
                />
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Lock className="w-3.5 h-3.5" /> Append-only immutable ledger
              </span>
            </div>

            {auditError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
                {auditError}
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl overflow-hidden">
              {!storeConfigured ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Connect PostgreSQL moderation storage to view immutable audit history.
                </div>
              ) : auditLoading ? (
                <div className="p-10 text-center text-sm text-slate-500">Loading audit log...</div>
              ) : !auditData || auditData.items.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">No audit entries found.</div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFF] dark:bg-slate-950 border-b border-[#E6EAF2] dark:border-slate-800 text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Timestamp</th>
                          <th className="px-4 py-3 font-semibold">Scope</th>
                          <th className="px-4 py-3 font-semibold">Action</th>
                          <th className="px-4 py-3 font-semibold">Moderator / Actor</th>
                          <th className="px-4 py-3 font-semibold">Case / Target</th>
                          <th className="px-4 py-3 font-semibold">Transition</th>
                          <th className="px-4 py-3 font-semibold">Reason / Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
                        {auditData.items.map((a, idx) => (
                          <tr key={`${a.id ?? idx}-${a.createdAtIso}`}>
                            <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                              {formatDateTime(a.createdAtIso)}
                            </td>
                            <td className="px-4 py-3 capitalize font-medium">{a.eventScope}</td>
                            <td className="px-4 py-3 font-mono font-semibold">{a.action}</td>
                            <td className="px-4 py-3 font-mono">{a.actorUid}</td>
                            <td className="px-4 py-3 font-mono">{a.caseRef || a.reportId || a.targetUid || '—'}</td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {a.previousStatus || a.newStatus ? `${a.previousStatus || '—'} → ${a.newStatus || '—'}` : '—'}
                            </td>
                            <td className="px-4 py-3 max-w-xs break-words">{a.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="px-4 py-3 border-t border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Page {auditData.page} of {auditData.totalPages} ({auditData.total} entries)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={auditData.page <= 1}
                        onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={auditData.page >= auditData.totalPages}
                        onClick={() => setAuditPage((p) => p + 1)}
                        className="px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* MODERATORS TAB */}
        {activeTab === 'moderators' && (
          <section className="space-y-5">
            {modFeedback && (
              <div
                className={`rounded-xl p-3.5 text-sm border ${
                  modFeedback.kind === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {modFeedback.message}
              </div>
            )}

            {isSenior && storeConfigured && (
              <form
                onSubmit={handleAddModerator}
                className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0072FF]" />
                  <h2 className="text-sm font-bold">Add Authorized Moderator</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    required
                    type="text"
                    placeholder="Firebase UID"
                    aria-label="Moderator Firebase UID"
                    value={newModUid}
                    onChange={(e) => setNewModUid(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="email"
                    placeholder="Email (optional)"
                    aria-label="Moderator email"
                    value={newModEmail}
                    onChange={(e) => setNewModEmail(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Display name (optional)"
                    aria-label="Moderator display name"
                    value={newModDisplayName}
                    onChange={(e) => setNewModDisplayName(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-xs"
                  />
                  <select
                    aria-label="Moderator role"
                    value={newModRole}
                    onChange={(e) => setNewModRole(e.target.value as ModeratorRole)}
                    className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                  >
                    {MODERATOR_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#0072FF] hover:bg-[#005DD1] text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Moderator
                  </button>
                </div>
              </form>
            )}

            {moderatorsError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
                {moderatorsError}
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl overflow-hidden">
              {!storeConfigured ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Connect PostgreSQL moderation storage to manage authorized moderator roles.
                </div>
              ) : moderatorsLoading ? (
                <div className="p-10 text-center text-sm text-slate-500">Loading moderators...</div>
              ) : moderators.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No moderators are stored in the database yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFF] dark:bg-slate-950 border-b border-[#E6EAF2] dark:border-slate-800 text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                      <tr>
                        <th className="px-4 py-3 font-semibold">UID</th>
                        <th className="px-4 py-3 font-semibold">Display Name / Email</th>
                        <th className="px-4 py-3 font-semibold">Role</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Updated</th>
                        {isSenior && <th className="px-4 py-3 font-semibold text-right">Manage</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
                      {moderators.map((m) => (
                        <tr key={m.uid}>
                          <td className="px-4 py-3 font-mono font-semibold">{m.uid}</td>
                          <td className="px-4 py-3">
                            <div className="font-medium">{m.displayName || '—'}</div>
                            <div className="text-slate-500">{m.email || '—'}</div>
                          </td>
                          <td className="px-4 py-3">
                            {isSenior ? (
                              <select
                                aria-label={`Change role for ${m.uid}`}
                                value={m.role}
                                onChange={(e) => {
                                  const nextRole = e.target.value as ModeratorRole
                                  setConfirmDialog({
                                    title: 'Change moderator role?',
                                    description: `Update ${m.uid} from ${ROLE_LABELS[m.role]} to ${ROLE_LABELS[nextRole]}. This change is audit-logged.`,
                                    confirmLabel: 'Update Role',
                                    tone: 'primary',
                                    onConfirm: async () => {
                                      setModFeedback(null)
                                      try {
                                        await updateModeratorRoleOrStatus(m.uid, { role: nextRole })
                                        setModFeedback({ kind: 'success', message: `Role updated for ${m.uid}.` })
                                        void loadModerators()
                                      } catch (err) {
                                        setModFeedback({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to update role.' })
                                      }
                                    },
                                  })
                                }}
                                className="px-2 py-1 rounded-lg border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              >
                                {MODERATOR_ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {ROLE_LABELS[r]}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              ROLE_LABELS[m.role]
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${
                                m.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {m.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                            {formatDateTime(m.updatedAtIso)}
                          </td>
                          {isSenior && (
                            <td className="px-4 py-3 text-right">
                              {m.status === 'active' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDialog({
                                      title: 'Revoke moderator access?',
                                      description: `This immediately revokes dashboard access for ${m.uid}. The change is recorded in the immutable audit log.`,
                                      confirmLabel: 'Revoke Access',
                                      tone: 'danger',
                                      onConfirm: async () => {
                                        setModFeedback(null)
                                        try {
                                          await revokeModerator(m.uid)
                                          setModFeedback({ kind: 'success', message: `Access revoked for ${m.uid}.` })
                                          void loadModerators()
                                        } catch (err) {
                                          setModFeedback({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to revoke moderator.' })
                                        }
                                      },
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                                >
                                  Revoke
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setModFeedback(null)
                                    try {
                                      await updateModeratorRoleOrStatus(m.uid, { status: 'active' })
                                      setModFeedback({ kind: 'success', message: `Access restored for ${m.uid}.` })
                                      void loadModerators()
                                    } catch (err) {
                                      setModFeedback({ kind: 'error', message: err instanceof Error ? err.message : 'Unable to restore access.' })
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-[#E6EAF2] text-[#0072FF] hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                                >
                                  Restore
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* CASE INVESTIGATION DRAWER */}
      {selectedReportId && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Case investigation panel"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 h-full overflow-y-auto shadow-2xl border-l border-[#E6EAF2] dark:border-slate-800 flex flex-col">
            <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-[#E6EAF2] dark:border-slate-800 px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">
                  {detail ? detail.report.caseRef : 'Case Investigation'}
                </h2>
                {detail && (
                  <p className="text-xs font-mono text-slate-500">
                    {detail.report.reportId} · v{detail.report.version}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close case details"
                onClick={() => setSelectedReportId(null)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-6 flex-1">
              {detailLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">Loading case record...</div>
              ) : detailError ? (
                <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
                  {detailError}
                </div>
              ) : detail ? (
                <>
                  {/* Status badges */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${statusBadgeClasses(detail.report.reviewStatus)}`}>
                      {STATUS_LABELS[detail.report.reviewStatus] || detail.report.reviewStatus}
                    </span>
                    <span className={`px-2.5 py-1 rounded-full border text-xs font-semibold capitalize ${severityBadgeClasses(detail.report.severity)}`}>
                      Severity: {detail.report.severity}
                    </span>
                    {detail.report.suspiciousFlag && (
                      <span className="px-2.5 py-1 rounded-full border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold">
                        Abuse signal: {detail.report.suspiciousReason || 'flagged'}
                      </span>
                    )}
                  </div>

                  {/* Metadata Grid (all user content safely escaped as plain React text nodes) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F8FAFF] dark:bg-slate-950 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-4">
                    <div>
                      <span className="text-slate-500 block">Category</span>
                      <span className="font-semibold">{getCategoryLabel(detail.report.reason)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Submitted</span>
                      <span className="font-semibold">{formatDateTime(detail.report.createdAtIso)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Reporter UID (Moderators only)</span>
                      <span className="font-mono font-semibold break-all">{detail.report.reporterUid}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Reported User UID</span>
                      <span className="font-mono font-semibold break-all">{detail.report.targetUid}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Target Type / ID</span>
                      <span className="font-mono font-semibold break-all">
                        {detail.report.contextType}: {detail.report.targetId}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Assigned Moderator</span>
                      <span className="font-mono font-semibold break-all">
                        {detail.report.assignedAdminUid || 'Unassigned'}
                      </span>
                    </div>
                  </div>

                  {/* Explanation */}
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Reporter Explanation
                    </h3>
                    <div className="rounded-xl border border-[#E6EAF2] dark:border-slate-800 p-3.5 text-sm whitespace-pre-wrap break-words">
                      {detail.report.details || 'No additional explanation provided.'}
                    </div>
                  </div>

                  {/* Resolution summary if closed */}
                  {detail.report.resolutionReason && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Resolution Summary
                      </h3>
                      <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3.5 text-sm whitespace-pre-wrap break-words">
                        {detail.report.resolutionReason}
                      </div>
                    </div>
                  )}

                  {/* Audited Evidence Access */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Evidence Reference
                      </h3>
                      {canModerate && (
                        <button
                          type="button"
                          onClick={() => void handleLoadEvidence()}
                          disabled={evidenceLoading}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {evidenceLoading ? 'Logging access...' : 'Load Evidence Reference (Audited)'}
                        </button>
                      )}
                    </div>
                    {evidenceError && (
                      <p className="text-xs text-red-600">{evidenceError}</p>
                    )}
                    {evidenceRefData ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/60 dark:bg-amber-950/30 dark:border-amber-800 p-3.5 text-xs space-y-1.5">
                        <div className="font-mono font-semibold break-all">{evidenceRefData.evidenceRef}</div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{evidenceRefData.note}</p>
                        <p className="text-[11px] text-slate-500">
                          Access logged for {evidenceRefData.accessedByUid} at {formatDateTime(evidenceRefData.accessedAtIso)}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        {canModerate
                          ? 'Click "Load Evidence Reference" to view the privacy-minimal pointer. Every access is recorded in the immutable audit log.'
                          : 'Viewer accounts cannot access private evidence pointers.'}
                      </p>
                    )}
                  </div>

                  {/* Moderation Actions Panel */}
                  {canModerate && (
                    <div className="space-y-3 border-t border-[#E6EAF2] dark:border-slate-800 pt-5">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Moderation Actions
                      </h3>
                      {actionFeedback && (
                        <div
                          className={`rounded-xl p-3 text-xs border ${
                            actionFeedback.kind === 'success'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-red-50 border-red-200 text-red-700'
                          }`}
                        >
                          {actionFeedback.message}
                        </div>
                      )}

                      <textarea
                        value={actionReason}
                        onChange={(e) => setActionReason(e.target.value)}
                        rows={2}
                        maxLength={1000}
                        placeholder="Decision reason or audit note (required for reject, warn, remove content, or temporary restriction)..."
                        aria-label="Moderation action reason"
                        className="w-full px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-950 text-xs resize-none"
                      />

                      <div className="flex flex-wrap gap-2">
                        {canTransitionCaseStatus(detail.report.reviewStatus, 'in_review') && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void runCaseAction('start_review')}
                            className="px-3 py-2 rounded-xl bg-[#0072FF] hover:bg-[#005DD1] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Start Review
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void runCaseAction('assign')}
                          className="px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                        >
                          Assign to Me
                        </button>
                        {canTransitionCaseStatus(detail.report.reviewStatus, 'escalated') && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void runCaseAction('escalate')}
                            className="px-3 py-2 rounded-xl border border-purple-200 text-purple-700 hover:bg-purple-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Escalate
                          </button>
                        )}
                        {canTransitionCaseStatus(detail.report.reviewStatus, 'resolved') && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              requestActionWithConfirm('resolve', {
                                title: 'Resolve this report?',
                                description: `Case ${detail.report.caseRef} will be marked as resolved.`,
                                confirmLabel: 'Resolve Case',
                                tone: 'primary',
                              })
                            }
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Resolve
                          </button>
                        )}
                        {canTransitionCaseStatus(detail.report.reviewStatus, 'rejected') && (
                          <button
                            type="button"
                            disabled={actionBusy || !actionReason.trim()}
                            onClick={() =>
                              requestActionWithConfirm('reject', {
                                title: 'Reject this report?',
                                description: `Case ${detail.report.caseRef} will be rejected with the provided reason.`,
                                confirmLabel: 'Reject Case',
                                tone: 'amber',
                              })
                            }
                            className="px-3 py-2 rounded-xl border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-semibold cursor-pointer disabled:opacity-40"
                          >
                            Reject
                          </button>
                        )}
                        {!isTerminalCaseStatus(detail.report.reviewStatus) && (
                          <button
                            type="button"
                            disabled={actionBusy || !actionReason.trim()}
                            onClick={() =>
                              requestActionWithConfirm('warn_user', {
                                title: 'Issue warning to user?',
                                description: `Record an official warning for ${detail.report.targetUid} and resolve this case.`,
                                confirmLabel: 'Issue Warning',
                                tone: 'amber',
                              })
                            }
                            className="px-3 py-2 rounded-xl border border-orange-300 text-orange-800 hover:bg-orange-50 text-xs font-semibold cursor-pointer disabled:opacity-40"
                          >
                            Warn User
                          </button>
                        )}
                      </div>

                      {/* Senior Moderator Assignment + Enforcement Controls */}
                      {isSenior && !isTerminalCaseStatus(detail.report.reviewStatus) && (
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-[#E6EAF2] dark:border-slate-800 p-3.5 space-y-3">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={assignTargetUid}
                              onChange={(e) => setAssignTargetUid(e.target.value)}
                              placeholder="Assign to active moderator UID..."
                              aria-label="Assign to moderator UID"
                              className="flex-1 px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                            <button
                              type="button"
                              disabled={actionBusy || !assignTargetUid.trim()}
                              onClick={() => void runCaseAction('assign', { assigneeUid: assignTargetUid.trim() })}
                              className="px-3 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-40"
                            >
                              Assign
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E6EAF2] dark:border-slate-800">
                            {['post', 'reel', 'story', 'comment'].includes(detail.report.contextType) && (
                              <button
                                type="button"
                                disabled={actionBusy || !actionReason.trim()}
                                onClick={() =>
                                  requestActionWithConfirm('remove_content', {
                                    title: 'Execute content removal?',
                                    description: `Submits a verified removal request for ${detail.report.contextType} (${detail.report.targetId}). If upstream IAM enforcement is not active, status is truthfully recorded as Pending.`,
                                    confirmLabel: 'Remove Content',
                                    tone: 'danger',
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                              >
                                Remove Content
                              </button>
                            )}
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={MAX_TEMP_RESTRICTION_HOURS}
                                value={tempRestrictHours}
                                onChange={(e) => setTempRestrictHours(Math.max(1, Math.min(MAX_TEMP_RESTRICTION_HOURS, Number(e.target.value) || 24)))}
                                aria-label="Temporary restriction duration in hours"
                                className="w-20 px-2 py-1.5 rounded-lg border border-[#E6EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              />
                              <span className="text-[11px] text-slate-500">hrs (max {MAX_TEMP_RESTRICTION_HOURS})</span>
                              <button
                                type="button"
                                disabled={actionBusy || !actionReason.trim()}
                                onClick={() =>
                                  requestActionWithConfirm('temp_restrict', {
                                    title: `Temporarily restrict for ${tempRestrictHours}h?`,
                                    description: `Apply a bounded temporary restriction on ${detail.report.targetUid}. Permanent bans are disabled.`,
                                    confirmLabel: 'Apply Restriction',
                                    tone: 'danger',
                                    durationHours: tempRestrictHours,
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-40"
                              >
                                Temp Restrict
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Related Reports & Prior Enforcement */}
                  <div className="space-y-2 border-t border-[#E6EAF2] dark:border-slate-800 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Related Reports ({detail.relatedReports.length})
                    </h3>
                    {detail.relatedReports.length === 0 ? (
                      <p className="text-xs text-slate-500">No related reports found.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {detail.relatedReports.map((rel) => (
                          <button
                            key={rel.reportId}
                            type="button"
                            onClick={() => void openReportDetail(rel.reportId)}
                            className="w-full text-left px-3 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-800 hover:bg-[#F8FAFF] dark:hover:bg-slate-800/60 flex items-center justify-between text-xs cursor-pointer"
                          >
                            <span className="font-mono font-semibold">{rel.caseRef}</span>
                            <span className="text-slate-500">{getCategoryLabel(rel.reason)}</span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusBadgeClasses(rel.reviewStatus)}`}>
                              {STATUS_LABELS[rel.reviewStatus] || rel.reviewStatus}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Prior Moderation Actions */}
                  <div className="space-y-2 border-t border-[#E6EAF2] dark:border-slate-800 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Enforcement Actions ({detail.enforcementActions.length + detail.priorTargetActions.length})
                    </h3>
                    {detail.enforcementActions.length + detail.priorTargetActions.length === 0 ? (
                      <p className="text-xs text-slate-500">No prior moderation actions recorded.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {[...detail.enforcementActions, ...detail.priorTargetActions].map((act) => {
                          const isRemoval = act.actionType === 'content_removed'
                          const badge = isRemoval ? enforcementStatusBadge(act.enforcementStatus) : null
                          const canRetry =
                            isSenior &&
                            isRemoval &&
                            act.reportId === detail.report.reportId &&
                            (act.enforcementStatus === 'pending' || act.enforcementStatus === 'failed')
                          return (
                            <div
                              key={act.actionId}
                              className="rounded-xl border border-[#E6EAF2] dark:border-slate-800 p-2.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 font-semibold">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono">{act.actionType}</span>
                                  {badge && (
                                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.classes}`}>
                                      {badge.label}
                                    </span>
                                  )}
                                </div>
                                <span className="text-slate-500 whitespace-nowrap">{formatDateTime(act.createdAtIso)}</span>
                              </div>
                              <p className="text-slate-700 dark:text-slate-300">{act.reason}</p>
                              {isRemoval && act.upstreamPath && (
                                <p className="text-[11px] font-mono text-slate-500 break-all">
                                  Target path: {act.upstreamPath}
                                </p>
                              )}
                              {isRemoval && act.errorMessage && act.enforcementStatus !== 'executed' && (
                                <p className="text-[11px] text-amber-800 dark:text-amber-300 break-words">
                                  {act.errorMessage}
                                </p>
                              )}
                              {act.expiresAtIso && (
                                <p className="text-[11px] text-slate-500">Expires: {formatDateTime(act.expiresAtIso)}</p>
                              )}
                              {canRetry && (
                                <div className="pt-1">
                                  <button
                                    type="button"
                                    disabled={actionBusy}
                                    onClick={() => {
                                      setActionBusy(true)
                                      setActionFeedback(null)
                                      void retryContentEnforcement(detail.report.reportId)
                                        .then((res) => {
                                          setActionFeedback({
                                            kind: res.upstreamContentDeletionExecuted ? 'success' : 'error',
                                            message: res.note || `Enforcement status: ${res.enforcementStatus}.`,
                                          })
                                          return refreshActiveReportAndLists(detail.report.reportId)
                                        })
                                        .catch((err) => {
                                          setActionFeedback({
                                            kind: 'error',
                                            message: err instanceof Error ? err.message : 'Unable to retry content enforcement.',
                                          })
                                        })
                                        .finally(() => setActionBusy(false))
                                    }}
                                    className="px-2.5 py-1 rounded-lg border border-[#E6EAF2] dark:border-slate-700 text-[#0072FF] hover:bg-blue-50 dark:hover:bg-blue-950/50 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Retry Upstream Removal
                                  </button>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Case Audit Trail */}
                  <div className="space-y-2 border-t border-[#E6EAF2] dark:border-slate-800 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Case Audit History ({detail.auditHistory.length})
                    </h3>
                    <div className="space-y-1.5">
                      {detail.auditHistory.map((a, idx) => (
                        <div
                          key={`${a.id ?? idx}-${a.createdAtIso}`}
                          className="rounded-xl bg-[#F8FAFF] dark:bg-slate-950 border border-[#E6EAF2] dark:border-slate-800 p-2.5 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold">{a.action}</span>
                            <span className="text-slate-500 whitespace-nowrap">{formatDateTime(a.createdAtIso)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            Actor: {a.actorUid}
                            {a.previousStatus || a.newStatus ? ` · ${a.previousStatus || '—'} → ${a.newStatus || '—'}` : ''}
                          </div>
                          {a.notes && <p className="text-slate-700 dark:text-slate-300 break-words">{a.notes}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label={confirmDialog.title}
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-[#E6EAF2] dark:border-slate-800 p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-[#1A1D29] dark:text-white">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">{confirmDialog.description}</p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmExecute()}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmDialog.tone === 'amber'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#0072FF] hover:bg-[#005DD1]'
                }`}
              >
                {confirmBusy ? 'Processing...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
