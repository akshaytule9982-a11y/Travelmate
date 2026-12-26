import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Flag,
  Loader2,
  Lock,
  ShieldAlert,
  X,
} from 'lucide-react'
import {
  MAX_REPORT_DETAILS_LENGTH,
  REPORT_CATEGORY_LIST,
  submitUserReport,
  type ReportContextType,
  type ReportReason,
  type SubmitReportResult,
} from '../lib/safety'

export interface ReportTargetDescriptor {
  targetType: ReportContextType
  targetId: string
  targetUid: string
  parentContextId?: string
  /** Safe display label only (never pass private message contents here). */
  displayLabel: string
}

interface ReportModalProps {
  open: boolean
  target: ReportTargetDescriptor | null
  onClose: () => void
  onSubmitted?: (result: SubmitReportResult) => void
}

type ModalStep = 'category' | 'details' | 'review' | 'result'

const TARGET_TYPE_LABELS: Record<ReportContextType, string> = {
  user: 'User profile',
  post: 'Travel post',
  reel: 'Reel',
  story: 'Story',
  comment: 'Comment',
  message: 'Private message',
  call: 'Call',
}

export function ReportModal({ open, target, onClose, onSubmitted }: ReportModalProps) {
  const [step, setStep] = useState<ModalStep>('category')
  const [selectedCategory, setSelectedCategory] = useState<ReportReason | null>(null)
  const [details, setDetails] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<SubmitReportResult | null>(null)

  useEffect(() => {
    if (!open) return
    setStep('category')
    setSelectedCategory(null)
    setDetails('')
    setSubmitting(false)
    setResult(null)
  }, [open, target?.targetType, target?.targetId])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, submitting, onClose])

  if (!open || !target) return null

  const activeCategoryMeta = selectedCategory
    ? REPORT_CATEGORY_LIST.find((c) => c.id === selectedCategory) || null
    : null
  const targetLabel = TARGET_TYPE_LABELS[target.targetType]

  const handleSubmit = async () => {
    if (!selectedCategory || submitting) return
    setSubmitting(true)
    const res = await submitUserReport({
      contextType: target.targetType,
      targetId: target.targetId,
      targetUid: target.targetUid,
      parentContextId: target.parentContextId,
      reason: selectedCategory,
      details: details.trim() || undefined,
    })
    setSubmitting(false)
    setResult(res)
    setStep('result')
    if (res.ok) {
      onSubmitted?.(res)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1080] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!submitting) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Report ${targetLabel.toLowerCase()}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[88vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="pt-2 sm:pt-0 border-b border-[#E6EAF2] dark:border-slate-800 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-1 sm:hidden" />
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {(step === 'details' || step === 'review') && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep(step === 'review' ? 'details' : 'category')}
                  aria-label="Go back"
                  className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-40"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Flag className="w-4 h-4 text-[#0072FF] shrink-0" />
                  <span>Report {targetLabel.toLowerCase()}</span>
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {step === 'category' && 'Step 1 of 3 · Select a reason'}
                  {step === 'details' && 'Step 2 of 3 · Optional explanation'}
                  {step === 'review' && 'Step 3 of 3 · Review and submit'}
                  {step === 'result' && (result?.ok ? 'Report received' : 'Submission failed')}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close report dialog"
              className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-40 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
          {step === 'category' && (
            <>
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Lock className="w-4 h-4 text-[#0072FF] shrink-0" />
                <span>Your identity is kept private and is never shown to the reported account.</span>
              </div>

              <div className="space-y-2">
                {REPORT_CATEGORY_LIST.map((cat) => {
                  const selected = selectedCategory === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-2xl border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#0072FF] bg-[#0072FF]/8 dark:bg-[#0072FF]/15'
                          : 'border-[#E6EAF2] dark:border-slate-800 hover:border-[#0072FF]/45 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                        {cat.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {cat.description}
                      </div>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {step === 'details' && (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Selected category
                </div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {activeCategoryMeta?.label}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tm-report-details"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Additional context <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <textarea
                  id="tm-report-details"
                  value={details}
                  onChange={(e) => setDetails(e.target.value.slice(0, MAX_REPORT_DETAILS_LENGTH))}
                  rows={5}
                  maxLength={MAX_REPORT_DETAILS_LENGTH}
                  placeholder="Describe what happened so our safety team can review quickly. Do not include passwords or sensitive personal documents."
                  className="w-full rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#0072FF] resize-none"
                />
                <div className="text-[11px] text-slate-400 text-right tabular-nums">
                  {details.length} / {MAX_REPORT_DETAILS_LENGTH}
                </div>
              </div>
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-[#E6EAF2] dark:border-slate-800 bg-[#F8FAFF] dark:bg-slate-800/60 divide-y divide-[#E6EAF2] dark:divide-slate-800">
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Reporting</div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white mt-0.5 break-words">
                    {targetLabel} · {target.displayLabel}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Category</div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {activeCategoryMeta?.label}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Explanation</div>
                  <div className="text-xs text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap break-words">
                    {details.trim() || 'No additional explanation provided.'}
                  </div>
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                <ShieldAlert className="w-4 h-4 text-[#0072FF] shrink-0 mt-0.5" />
                <span>
                  Reports are reviewed confidentially. TravelMate only stores a minimal reference
                  pointer and never reveals who submitted a report.
                </span>
              </div>
            </div>
          )}

          {step === 'result' && result?.ok && (
            <div className="py-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {result.duplicate ? 'Report already submitted' : 'Thank you for reporting'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                  {result.duplicate
                    ? 'We already have an open report from you for this item and category. Our team will review it confidentially.'
                    : 'Your report has been received for confidential safety review. The reported account will not see your identity.'}
                </p>
              </div>
              {result.caseRef && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                  <span>Reference:</span>
                  <span className="text-[#0072FF] dark:text-sky-400">{result.caseRef}</span>
                </div>
              )}
            </div>
          )}

          {step === 'result' && !result?.ok && (
            <div className="py-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 mx-auto flex items-center justify-center">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Unable to submit report
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                  {result?.error || 'Something went wrong while submitting your report. Please try again.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[#E6EAF2] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2.5 shrink-0">
          {step === 'category' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[42px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedCategory}
                onClick={() => setStep('details')}
                className="flex-1 min-h-[42px] rounded-2xl bg-[#0072FF] disabled:bg-slate-200 dark:disabled:bg-slate-800 text-white disabled:text-slate-400 text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                Continue
              </button>
            </>
          )}

          {step === 'details' && (
            <>
              <button
                type="button"
                onClick={() => setStep('category')}
                className="min-h-[42px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep('review')}
                className="flex-1 min-h-[42px] rounded-2xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer hover:opacity-95 transition-opacity"
              >
                Review report
              </button>
            </>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep('details')}
                className="min-h-[42px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40"
              >
                Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="flex-1 min-h-[42px] rounded-2xl bg-[#0072FF] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 hover:opacity-95 transition-opacity"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <span>Submit report</span>
                )}
              </button>
            </>
          )}

          {step === 'result' && result?.ok && (
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[42px] rounded-2xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
            >
              Done
            </button>
          )}

          {step === 'result' && !result?.ok && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[42px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => setStep('review')}
                className="flex-1 min-h-[42px] rounded-2xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Try again
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default ReportModal
