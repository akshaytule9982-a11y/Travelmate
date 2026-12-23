import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  X,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { BLUEPRINT_LIMITS } from '../lib/firebase'
import { loadUserProfile } from '../lib/profile'
import { sanitizeUsername } from '../lib/userSync'

export default function SetupCredentialsModal() {
  const {
    user,
    firebaseUser,
    hasPasswordLinked,
    savedCredentialUsername,
    showCredentialSetupModal,
    credentialPromptAllowSkip,
    checkUsernameAvailability,
    setupUsernameAndPassword,
    dismissCredentialSetupModal,
  } = useAuth()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [checkingUsername, setCheckingUsername] = useState(false)
  const [usernameStatus, setUsernameStatus] = useState<{
    checkedValue: string
    available: boolean
    reason?: string
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!showCredentialSetupModal || !user) return
    setPassword('')
    setConfirmPassword('')
    setError(null)
    setUsernameStatus(null)

    if (savedCredentialUsername) {
      setUsername(savedCredentialUsername)
      return
    }
    let active = true
    loadUserProfile({
      id: user.id,
      email: user.email,
      user_metadata: user.user_metadata,
    })
      .then(({ profile }) => {
        if (!active) return
        const suggested =
          profile.username ||
          sanitizeUsername(user.displayName || user.email?.split('@')[0] || 'traveler', user.uid)
        setUsername(suggested)
      })
      .catch(() => {
        if (!active) return
        setUsername(
          sanitizeUsername(user.displayName || user.email?.split('@')[0] || 'traveler', user.uid)
        )
      })
    return () => {
      active = false
    }
  }, [showCredentialSetupModal, user?.uid, savedCredentialUsername])

  useEffect(() => {
    if (!showCredentialSetupModal) return
    const clean = username.trim().replace(/^@+/, '')
    if (!clean || clean.length < 2) {
      setUsernameStatus(null)
      return
    }
    if (!BLUEPRINT_LIMITS.usernamePattern.test(clean)) {
      setUsernameStatus({
        checkedValue: clean,
        available: false,
        reason: 'Use letters, numbers, dots, underscores, or hyphens only.',
      })
      return
    }

    let cancelled = false
    setCheckingUsername(true)
    const timer = window.setTimeout(() => {
      checkUsernameAvailability(clean)
        .then((res) => {
          if (cancelled) return
          setUsernameStatus({
            checkedValue: clean,
            available: res.available,
            reason: res.reason,
          })
        })
        .finally(() => {
          if (!cancelled) setCheckingUsername(false)
        })
    }, 320)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      setCheckingUsername(false)
    }
  }, [username, showCredentialSetupModal, checkUsernameAvailability])

  if (!showCredentialSetupModal || !user || !user.email) return null

  const cleanUsername = username.trim().replace(/^@+/, '')
  const isUpdatingExisting = hasPasswordLinked && Boolean(savedCredentialUsername)
  const isGoogleLinked = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'google.com')
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!BLUEPRINT_LIMITS.usernamePattern.test(cleanUsername)) {
      setError('Username must be 2–40 characters (letters, numbers, ., _, or -).')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      const res = await setupUsernameAndPassword(cleanUsername, password)
      if (!res.ok) {
        setError(res.error || 'Could not save credentials. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1100] bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!submitting) dismissCredentialSetupModal(true)
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-[#0072FF] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {isUpdatingExisting ? 'Update Login Credentials' : 'Set Username & Password'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Log in with your username and password next time.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => dismissCredentialSetupModal(true)}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Account Email */}
          <div className="rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 px-3.5 py-2.5 flex items-center gap-2.5 text-xs">
            <Mail className="w-4 h-4 text-[#0072FF] shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isGoogleLinked ? 'Linked Google Account' : 'Account Email'}
              </div>
              <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                {user.email}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Username Field */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Username
            </label>
            <div className="h-[48px] px-3.5 rounded-2xl bg-[#F3F5F8] dark:bg-slate-800 border border-transparent focus-within:border-[#0072FF] flex items-center gap-2.5">
              <AtSign className="w-4 h-4 text-[#0072FF] shrink-0" />
              <input
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.replace(/\s+/g, ''))
                  if (error) setError(null)
                }}
                placeholder="choose_username"
                disabled={submitting}
                autoComplete="username"
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                required
              />
              {checkingUsername && (
                <Loader2 className="w-4 h-4 animate-spin text-slate-400 shrink-0" />
              )}
              {!checkingUsername &&
                usernameStatus &&
                usernameStatus.checkedValue === cleanUsername &&
                (usernameStatus.available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                ))}
            </div>
            {usernameStatus && usernameStatus.checkedValue === cleanUsername && (
              <p
                className={`text-[11px] font-medium ${
                  usernameStatus.available
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {usernameStatus.available
                  ? `@${cleanUsername} is available`
                  : usernameStatus.reason || 'Username unavailable'}
              </p>
            )}
          </div>

          {/* Password Field */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              {isUpdatingExisting ? 'New Password' : 'Password'}
            </label>
            <div className="h-[48px] px-3.5 rounded-2xl bg-[#F3F5F8] dark:bg-slate-800 border border-transparent focus-within:border-[#0072FF] flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-[#0072FF] shrink-0" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="At least 6 characters"
                disabled={submitting}
                autoComplete="new-password"
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Confirm Password Field */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Confirm Password
            </label>
            <div className="h-[48px] px-3.5 rounded-2xl bg-[#F3F5F8] dark:bg-slate-800 border border-transparent focus-within:border-[#0072FF] flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-[#0072FF] shrink-0" />
              <input
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Re-enter password"
                disabled={submitting}
                autoComplete="new-password"
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                {showConfirm ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            </div>
            {confirmPassword && password !== confirmPassword && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                Passwords do not match yet
              </p>
            )}
          </div>

          <div className="pt-1 space-y-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#007BFF] via-[#0099FF] to-[#00D2FF] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer hover:brightness-105 disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {submitting
                  ? 'Saving Credentials...'
                  : isUpdatingExisting
                    ? 'Update Username & Password'
                    : 'Save & Continue'}
              </span>
            </button>

            {credentialPromptAllowSkip ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => dismissCredentialSetupModal(true)}
                className="w-full min-h-[40px] rounded-full text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Skip for now (you can set this anytime in Settings)
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => dismissCredentialSetupModal(false)}
                className="w-full min-h-[40px] rounded-full text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
