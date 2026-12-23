import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, MailCheck, RefreshCw, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'

export default function EmailVerificationBanner() {
  const {
    firebaseUser,
    isGuest,
    isEmailVerified,
    resendVerificationEmail,
    checkVerificationStatus,
  } = useAuth()

  const dismissKey = firebaseUser?.uid ? `tm_verify_banner_dismissed_${firebaseUser.uid}` : ''
  const [dismissed, setDismissed] = useState(false)
  const [sending, setSending] = useState(false)
  const [checking, setChecking] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!dismissKey) {
      setDismissed(false)
      return
    }
    try {
      setDismissed(sessionStorage.getItem(dismissKey) === '1')
    } catch {
      setDismissed(false)
    }
  }, [dismissKey])

  const isPhoneOnly = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'phone') && !firebaseUser?.email
  )

  if (
    dismissed ||
    isGuest ||
    !firebaseUser ||
    !firebaseUser.email ||
    isEmailVerified ||
    firebaseUser.emailVerified ||
    isPhoneOnly
  ) {
    return null
  }

  const handleDismiss = () => {
    setDismissed(true)
    if (dismissKey) {
      try {
        sessionStorage.setItem(dismissKey, '1')
      } catch {}
    }
  }

  const handleResend = async () => {
    if (sending) return
    setSending(true)
    setFeedback(null)
    try {
      const res = await resendVerificationEmail()
      setFeedback({ ok: res.ok, text: res.message })
    } finally {
      setSending(false)
    }
  }

  const handleCheck = async () => {
    if (checking) return
    setChecking(true)
    setFeedback(null)
    try {
      const status = await checkVerificationStatus()
      if (status === 'unverified') {
        setFeedback({
          ok: false,
          text: `Not verified yet for ${firebaseUser.email}. Only the newest verification email works (sending another email expires earlier links). Open the latest email, tap the link, then tap I've Verified.`,
        })
      } else if (status === 'error') {
        setFeedback({
          ok: false,
          text: 'Could not reach verification server right now. Check your connection and try again.',
        })
      }
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800/80 px-4 py-2.5 text-amber-950 dark:text-amber-100">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <MailCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0 text-xs leading-relaxed">
            <span className="font-bold">Verify {firebaseUser.email}</span>{' '}
            <span className="text-amber-800 dark:text-amber-200">
              by tapping the verification link sent to your email inbox.
            </span>
            {feedback && (
              <div
                className={`mt-1 font-medium ${
                  feedback.ok
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheck()}
            className="min-h-[32px] px-3 rounded-lg bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
          >
            {checking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>{checking ? 'Checking...' : "I've Verified"}</span>
          </button>

          <button
            type="button"
            disabled={sending}
            onClick={() => void handleResend()}
            className="min-h-[32px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-amber-100/60 dark:hover:bg-amber-900/40 cursor-pointer disabled:opacity-60 transition-colors"
          >
            {sending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Resend Email</span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss verification notice"
            className="w-8 h-8 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/50 flex items-center justify-center text-amber-700 dark:text-amber-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
