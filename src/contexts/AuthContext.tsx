import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  ConfirmationResult,
  EmailAuthProvider,
  RecaptchaVerifier,
  User,
  applyActionCode,
  createUserWithEmailAndPassword,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut as firebaseSignOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth'
import { collection, getDocs, limit, query, where } from 'firebase/firestore'
import {
  BLUEPRINT_LIMITS,
  auth,
  db,
  fetchAuthoritativeEmailVerified,
  googleProvider,
} from '../lib/firebase'
import { subscribeToFollowLists } from '../lib/followList'
import { getDefaultProfile, saveUserProfile } from '../lib/profile'
import { syncFirestoreUserTripsIntoStorage } from '../lib/tripStorage'
import {
  clearUserSyncCache,
  ensureUserFirestoreDocs,
  fetchUserPrivateInfo,
  isFirebaseAccountEligibleForFirestore,
  readLocalPrivateState,
  sanitizeUsername,
  updateUserPrivateInfo,
  writeLocalPrivateState,
} from '../lib/userSync'

export interface AuthUser {
  id: string
  uid: string
  email?: string
  phoneNumber?: string
  displayName?: string
  photoURL?: string
  emailVerified: boolean
  user_metadata: {
    name: string
    full_name: string
    avatar_url?: string
  }
}

interface AuthContextValue {
  user: AuthUser | null
  firebaseUser: User | null
  loading: boolean
  isGuest: boolean
  hasEnteredApp: boolean
  hasPasswordLinked: boolean
  savedCredentialUsername: string | null
  showCredentialSetupModal: boolean
  credentialPromptAllowSkip: boolean
  authError: string | null
  authNotice: string | null
  signingIn: boolean
  signInWithGoogle: () => Promise<boolean>
  signInWithEmail: (identifier: string, password: string) => Promise<boolean>
  signUpWithEmail: (
    fullName: string,
    email: string,
    password: string,
    username?: string
  ) => Promise<boolean>
  sendPasswordReset: (email: string) => Promise<boolean>
  sendPhoneOtp: (phoneNumber: string, recaptchaContainerId: string) => Promise<boolean>
  confirmPhoneOtp: (
    code: string,
    initialDetails?: { fullName?: string; username?: string }
  ) => Promise<boolean>
  checkUsernameAvailability: (username: string) => Promise<{ available: boolean; reason?: string }>
  setupUsernameAndPassword: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>
  openCredentialSetupModal: (allowSkip?: boolean) => void
  dismissCredentialSetupModal: (persistDismiss?: boolean) => void
  signOut: () => Promise<void>
  continueAsGuest: () => void
  enterApp: () => void
  resetAppEntry: () => void
  clearAuthError: () => void
  resendVerificationEmail: () => Promise<{ ok: boolean; message: string }>
  refreshVerificationStatus: () => Promise<boolean>
  checkVerificationStatus: () => Promise<'verified' | 'unverified' | 'error'>
  isEmailVerified: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)
const GUEST_MODE_KEY = 'travelmate_guest_mode_v1'
const APP_ENTRY_KEY = 'travelmate_entered_app_v1'
const VERIFY_SENT_AT_PREFIX = 'tm_verify_sent_at_'
const VERIFY_RESEND_COOLDOWN_MS = 90_000

function readLastVerificationSentAt(uid: string): number {
  try {
    const raw = localStorage.getItem(`${VERIFY_SENT_AT_PREFIX}${uid}`)
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  } catch {
    return 0
  }
}

function writeLastVerificationSentAt(uid: string, ts: number): void {
  try {
    localStorage.setItem(`${VERIFY_SENT_AT_PREFIX}${uid}`, String(ts))
  } catch {}
}

function clearLastVerificationSentAt(uid: string): void {
  try {
    localStorage.removeItem(`${VERIFY_SENT_AT_PREFIX}${uid}`)
  } catch {}
}

function mapFirebaseUser(fbUser: User, overrideName?: string): AuthUser {
  const display =
    (overrideName || '').trim() ||
    (fbUser.displayName || '').trim() ||
    (fbUser.email ? fbUser.email.split('@')[0] : '') ||
    fbUser.phoneNumber ||
    'Traveler'
  return {
    id: fbUser.uid,
    uid: fbUser.uid,
    email: fbUser.email || undefined,
    phoneNumber: fbUser.phoneNumber || undefined,
    displayName: display,
    photoURL: fbUser.photoURL || undefined,
    emailVerified: Boolean(fbUser.emailVerified),
    user_metadata: {
      name: display,
      full_name: display,
      avatar_url: fbUser.photoURL || undefined,
    },
  }
}

function normalizeE164Phone(raw: string): string | null {
  const stripped = raw.trim().replace(/[\s\-()]/g, '')
  if (!stripped) return null
  let normalized = stripped
  if (!normalized.startsWith('+')) {
    if (/^0\d{10}$/.test(normalized)) {
      normalized = `+91${normalized.slice(1)}`
    } else if (/^\d{10}$/.test(normalized)) {
      normalized = `+91${normalized}`
    } else if (/^\d{11,15}$/.test(normalized)) {
      normalized = `+${normalized}`
    } else {
      return null
    }
  }
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? normalized : null
}

function formatReadableAuthError(err: any, context?: 'phone' | 'email' | 'google'): string {
  const code = String(err?.code || '')
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in was cancelled. Please try again.'
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up was blocked by your browser. Allow pop-ups to sign in with Google.'
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email/username or password. Please try again.'
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.'
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Please log in.'
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.'
  }
  if (code === 'auth/invalid-phone-number') {
    return 'Enter a valid phone number with country code (e.g. +919876543210).'
  }
  if (code === 'auth/invalid-verification-code') {
    return 'Invalid verification code. Please check and try again.'
  }
  if (code === 'auth/code-expired') {
    return 'Verification code expired. Please request a new code.'
  }
  if (code === 'auth/missing-phone-number') {
    return 'Please enter your phone number with country code.'
  }
  if (code === 'auth/captcha-check-failed' || code === 'auth/missing-app-credential' || code === 'auth/invalid-app-credential') {
    return 'reCAPTCHA verification failed. Please refresh the page and try again.'
  }
  if (code === 'auth/quota-exceeded') {
    return 'SMS quota exceeded for this project. Try again later or configure a test phone number in Firebase Console.'
  }
  if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
    if (context === 'phone') {
      return 'Phone sign-in is disabled in Firebase. Enable "Phone" under Firebase Console → Authentication → Sign-in method (project integrated-time-fwh4c), then retry.'
    }
    if (context === 'email') {
      return 'Email/Password sign-in is disabled in Firebase. Enable "Email/Password" under Firebase Console → Authentication → Sign-in method (project integrated-time-fwh4c), then retry.'
    }
    return 'This sign-in method is not enabled yet in Firebase Console → Authentication → Sign-in method.'
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain'
    return `Domain "${host}" is not authorized for Google/Phone sign-in. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains (project integrated-time-fwh4c).`
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.'
  }
  const msg = String(err?.message || '')
  if (msg.startsWith('{')) {
    return 'Unable to sync account right now. Please try again.'
  }
  return msg || 'Authentication failed. Please try again.'
}

async function fetchServerCredentialStatus(
  fbUser: User
): Promise<{ hasCredentials: boolean; username: string | null } | null> {
  try {
    let idToken = await fbUser.getIdToken()
    let res = await fetch('/api/auth/credential-status', {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(5000),
    })
    if (res.status === 401) {
      idToken = await fbUser.getIdToken(true)
      res = await fetch('/api/auth/credential-status', {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(5000),
      })
    }
    if (!res.ok) return null
    const data = await res.json()
    return {
      hasCredentials: Boolean(data?.hasCredentials),
      username: typeof data?.username === 'string' ? data.username : null,
    }
  } catch {
    return null
  }
}

async function registerServerCredentials(
  fbUser: User,
  username: string,
  password: string
): Promise<{ ok: boolean; username?: string; error?: string }> {
  try {
    const activeUser = auth.currentUser || fbUser
    let idToken = await activeUser.getIdToken(true)
    const callEndpoint = (token: string) =>
      fetch('/api/auth/register-credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(8000),
      })

    let res = await callEndpoint(idToken)
    if (res.status === 401) {
      await activeUser.reload().catch(() => {})
      const refreshedUser = auth.currentUser || activeUser
      idToken = await refreshedUser.getIdToken(true)
      res = await callEndpoint(idToken)
    }

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Could not save username credentials.' }
    }
    return { ok: true, username: data?.username || username }
  } catch {
    return { ok: false, error: 'Could not reach server to register username credentials.' }
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [signingIn, setSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authNotice, setAuthNotice] = useState<string | null>(null)
  const [savedCredentialUsername, setSavedCredentialUsername] = useState<string | null>(null)
  const [showCredentialSetupModal, setShowCredentialSetupModal] = useState(false)
  const [credentialPromptAllowSkip, setCredentialPromptAllowSkip] = useState(true)
  const [isEmailVerified, setIsEmailVerified] = useState(false)
  const confirmationRef = useRef<ConfirmationResult | null>(null)
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null)
  const lastVerificationSentAtRef = useRef<number>(0)
  const verificationSendingRef = useRef<boolean>(false)
  const processedOobCodesRef = useRef<Set<string>>(new Set())

  const [isGuest, setIsGuest] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(GUEST_MODE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [hasEnteredApp, setHasEnteredApp] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(APP_ENTRY_KEY) === '1' ||
        sessionStorage.getItem(APP_ENTRY_KEY) === '1'
      )
    } catch {
      return false
    }
  })

  const refreshCredentialPromptState = useCallback(
    async (fbUser: User) => {
      const hasPass = fbUser.providerData.some((p) => p.providerId === 'password')
      const cachedPrivate = readLocalPrivateState(fbUser.uid)
      const [status, remotePrivate] = await Promise.all([
        fetchServerCredentialStatus(fbUser),
        fetchUserPrivateInfo(fbUser),
      ])

      const effectiveUsername =
        status?.username || remotePrivate?.username || cachedPrivate?.username || null
      if (effectiveUsername) {
        setSavedCredentialUsername(effectiveUsername)
      }

      if (!fbUser.email) return

      const isGoogleUser = fbUser.providerData.some((p) => p.providerId === 'google.com')
      const alreadyHandledInitially = Boolean(
        hasPass ||
          status?.hasCredentials ||
          remotePrivate?.credentialSetupCompleted ||
          remotePrivate?.credentialPromptDismissed ||
          remotePrivate?.initialDetailsCompleted ||
          cachedPrivate?.credentialSetupCompleted ||
          cachedPrivate?.credentialPromptDismissed ||
          cachedPrivate?.initialDetailsCompleted
      )

      if (hasPass || status?.hasCredentials) {
        writeLocalPrivateState(fbUser.uid, {
          credentialSetupCompleted: true,
          initialDetailsCompleted: true,
          ...(effectiveUsername ? { username: effectiveUsername } : {}),
        })
        return
      }

      // Prompt at initial stage ONLY when user signed up with Google for the very first time
      if (isGoogleUser && !alreadyHandledInitially) {
        setCredentialPromptAllowSkip(true)
        setShowCredentialSetupModal(true)
      }
    },
    []
  )

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        setFirebaseUser(fbUser)
        setIsEmailVerified(Boolean(fbUser.emailVerified))
        setUser(mapFirebaseUser(fbUser))
        setIsGuest(false)
        setHasEnteredApp(true)
        try {
          sessionStorage.removeItem(GUEST_MODE_KEY)
          localStorage.setItem(APP_ENTRY_KEY, '1')
          sessionStorage.setItem(APP_ENTRY_KEY, '1')
        } catch {}
        setLoading(false)
        ensureUserFirestoreDocs(fbUser)
          .then(() => syncFirestoreUserTripsIntoStorage(fbUser.uid))
          .catch((err) => {
            console.error('Failed to sync user docs:', err)
          })
          .finally(() => {
            void refreshCredentialPromptState(fbUser)
          })
      } else {
        setFirebaseUser(null)
        setIsEmailVerified(false)
        setUser(null)
        setSavedCredentialUsername(null)
        setShowCredentialSetupModal(false)
        setLoading(false)
      }
    })
    return () => unsub()
  }, [refreshCredentialPromptState])

  const enterApp = useCallback(() => {
    setHasEnteredApp(true)
    try {
      localStorage.setItem(APP_ENTRY_KEY, '1')
      sessionStorage.setItem(APP_ENTRY_KEY, '1')
    } catch {}
  }, [])

  const resetAppEntry = useCallback(() => {
    setHasEnteredApp(false)
    try {
      localStorage.removeItem(APP_ENTRY_KEY)
      sessionStorage.removeItem(APP_ENTRY_KEY)
    } catch {}
  }, [])

  const applyAuthenticatedUser = useCallback(
    async (
      fbUser: User,
      options?: { initialUsername?: string; fullNameOverride?: string; recordLogin?: boolean }
    ) => {
      setFirebaseUser(fbUser)
      setIsEmailVerified(Boolean(fbUser.emailVerified))
      setUser(mapFirebaseUser(fbUser, options?.fullNameOverride))
      setIsGuest(false)
      try {
        sessionStorage.removeItem(GUEST_MODE_KEY)
      } catch {}
      enterApp()
      await ensureUserFirestoreDocs(fbUser, {
        initialUsername: options?.initialUsername,
        recordLogin: options?.recordLogin ?? true,
      })
      await syncFirestoreUserTripsIntoStorage(fbUser.uid).catch(() => {})
      window.dispatchEvent(new Event('travelmate_profile_updated'))
      window.dispatchEvent(new Event('travelmate_trips_updated'))
      window.dispatchEvent(new Event('travelmate_follow_updated'))
    },
    [enterApp]
  )

  // Real-time Firestore listener for followers/following + notifications sync
  useEffect(() => {
    if (!firebaseUser || !isFirebaseAccountEligibleForFirestore(firebaseUser)) return
    return subscribeToFollowLists(firebaseUser.uid)
  }, [firebaseUser])

  // Automatic verification watcher for newly registered Email/Password users
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.email || firebaseUser.emailVerified) return
    const isPhoneOnly = Boolean(
      firebaseUser.providerData?.some((p) => p.providerId === 'phone') && !firebaseUser.email
    )
    if (isPhoneOnly) return

    let cancelled = false
    let checking = false

    const checkVerification = async () => {
      if (cancelled || checking) return
      const active = auth.currentUser
      if (!active || active.uid !== firebaseUser.uid) return
      checking = true
      try {
        await active.reload()
        const latest = auth.currentUser
        if (!cancelled && latest && latest.emailVerified) {
          setIsEmailVerified(true)
          await latest.getIdToken(true).catch(() => {})
          clearUserSyncCache(latest.uid)
          await applyAuthenticatedUser(latest, { recordLogin: true })
          await refreshCredentialPromptState(latest)
        }
      } catch {
        // Ignore transient offline reload failure
      } finally {
        checking = false
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkVerification()
      }
    }
    const onFocus = () => {
      void checkVerification()
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkVerification()
      }
    }, 8000)

    void checkVerification()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [firebaseUser, applyAuthenticatedUser, refreshCredentialPromptState])

  // Auto-process email verification action links if redirected directly to the app
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const mode = params.get('mode')
    const oobCode = params.get('oobCode')
    if (mode !== 'verifyEmail' || !oobCode) return
    if (processedOobCodesRef.current.has(oobCode)) return
    processedOobCodesRef.current.add(oobCode)

    const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`
    window.history.replaceState({}, document.title, cleanUrl || '/')

    let cancelled = false
    const handleAction = async () => {
      try {
        await applyActionCode(auth, oobCode)
        if (cancelled) return
        await auth.authStateReady().catch(() => {})
        const active = auth.currentUser
        if (active) {
          await active.reload().catch(() => {})
          const latest = auth.currentUser || active
          const tokenResult = await latest.getIdTokenResult(true).catch(() => null)
          const verified = Boolean(latest.emailVerified || tokenResult?.claims?.email_verified)
          setIsEmailVerified(verified)
          if (verified) {
            clearLastVerificationSentAt(latest.uid)
          }
          clearUserSyncCache(latest.uid)
          await applyAuthenticatedUser(latest, { recordLogin: true })
          await refreshCredentialPromptState(latest)
        }
        setAuthNotice('Your email address has been verified.')
      } catch (err: any) {
        if (cancelled) return
        await auth.authStateReady().catch(() => {})
        const active = auth.currentUser
        if (active) {
          await active.reload().catch(() => {})
          const latest = auth.currentUser || active
          const tokenResult = await latest.getIdTokenResult(true).catch(() => null)
          const serverVerified = tokenResult?.token
            ? await fetchAuthoritativeEmailVerified(tokenResult.token)
            : null
          if (latest.emailVerified || tokenResult?.claims?.email_verified || serverVerified === true) {
            setIsEmailVerified(true)
            clearLastVerificationSentAt(latest.uid)
            clearUserSyncCache(latest.uid)
            await applyAuthenticatedUser(latest, { recordLogin: true })
            await refreshCredentialPromptState(latest)
            setAuthNotice('Your email address is verified.')
            return
          }
        }
        const code = String(err?.code || '')
        if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
          setAuthError('That verification link has expired or was already used. Tap Resend Email for a fresh link.')
        }
      }
    }

    void handleAction()
    return () => {
      cancelled = true
    }
  }, [applyAuthenticatedUser, refreshCredentialPromptState])

  const checkVerificationStatus = useCallback(async (): Promise<
    'verified' | 'unverified' | 'error'
  > => {
    try {
      await auth.authStateReady().catch(() => {})
      const active = auth.currentUser
      if (!active) return 'error'

      await active.reload()
      let latest = auth.currentUser || active
      let tokenResult = await latest.getIdTokenResult(true).catch(() => null)
      let verified = Boolean(latest.emailVerified || tokenResult?.claims?.email_verified)

      if (!verified && tokenResult?.token) {
        const serverVerified = await fetchAuthoritativeEmailVerified(tokenResult.token)
        if (serverVerified === true) {
          await latest.reload().catch(() => {})
          latest = auth.currentUser || latest
          tokenResult = await latest.getIdTokenResult(true).catch(() => tokenResult)
          verified = true
        }
      }

      if (verified) {
        setIsEmailVerified(true)
        clearLastVerificationSentAt(latest.uid)
        // Ensure Firestore only writes once the refreshed ID token carries email_verified
        if (tokenResult?.claims?.email_verified) {
          clearUserSyncCache(latest.uid)
          await applyAuthenticatedUser(latest, { recordLogin: true })
          await refreshCredentialPromptState(latest)
        } else {
          setFirebaseUser(latest)
          setUser(mapFirebaseUser(latest))
          window.dispatchEvent(new Event('travelmate_profile_updated'))
        }
        return 'verified'
      }

      setIsEmailVerified(false)
      return 'unverified'
    } catch (err: any) {
      console.warn('checkVerificationStatus failed:', err?.code, err?.message)
      return 'error'
    }
  }, [applyAuthenticatedUser, refreshCredentialPromptState])

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    return (await checkVerificationStatus()) === 'verified'
  }, [checkVerificationStatus])

  const resendVerificationEmail = useCallback(async (): Promise<{
    ok: boolean
    message: string
  }> => {
    if (verificationSendingRef.current) {
      return {
        ok: true,
        message: 'A verification email is already being sent. Check your inbox in a moment.',
      }
    }
    await auth.authStateReady().catch(() => {})
    const active = auth.currentUser
    if (!active || !active.email) {
      return { ok: false, message: 'No email account signed in right now.' }
    }
    verificationSendingRef.current = true
    try {
      const status = await checkVerificationStatus()
      const refreshed = auth.currentUser || active
      if (status === 'verified') {
        return {
          ok: true,
          message: `${refreshed.email} is already verified!`,
        }
      }
      const lastSentAt = Math.max(
        lastVerificationSentAtRef.current,
        readLastVerificationSentAt(refreshed.uid)
      )
      const elapsedMs = Date.now() - lastSentAt
      if (lastSentAt > 0 && elapsedMs < VERIFY_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((VERIFY_RESEND_COOLDOWN_MS - elapsedMs) / 1000)
        return {
          ok: true,
          message: `A verification link was just sent to ${refreshed.email}. Open only the newest email (sending again expires previous links) or wait ${waitSec}s to resend.`,
        }
      }
      await sendEmailVerification(refreshed)
      const sentAt = Date.now()
      lastVerificationSentAtRef.current = sentAt
      writeLastVerificationSentAt(refreshed.uid, sentAt)
      return {
        ok: true,
        message: `New verification email sent to ${refreshed.email}. Open only this newest email (older links expire immediately) and check Spam/Promotions too.`,
      }
    } catch (err: any) {
      const code = String(err?.code || '')
      console.warn('sendEmailVerification failed:', code, err?.message)
      if (code === 'auth/too-many-requests') {
        return {
          ok: false,
          message:
            'A verification email was just requested. Wait a few minutes before resending, and open only the newest email in Inbox/Spam.',
        }
      }
      if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
        return {
          ok: false,
          message:
            'Firebase rejected the verification link domain. Check Authorized domains in Firebase Console → Authentication → Settings.',
        }
      }
      if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          message:
            'Email verification is disabled in Firebase Console → Authentication → Sign-in method.',
        }
      }
      if (code === 'auth/network-request-failed') {
        return {
          ok: false,
          message: 'Network error while sending the verification email. Check your connection and try again.',
        }
      }
      return {
        ok: false,
        message: `${formatReadableAuthError(err, 'email')}${code ? ` (${code})` : ''}`,
      }
    } finally {
      verificationSendingRef.current = false
    }
  }, [checkVerificationStatus])

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null)
    setAuthNotice(null)
    setSigningIn(true)
    try {
      const cred = await signInWithPopup(auth, googleProvider)
      if (cred.user) {
        await applyAuthenticatedUser(cred.user, { recordLogin: true })
        await refreshCredentialPromptState(cred.user)
      }
      return true
    } catch (err: any) {
      setAuthError(formatReadableAuthError(err, 'google'))
      return false
    } finally {
      setSigningIn(false)
    }
  }, [applyAuthenticatedUser, refreshCredentialPromptState])

  const signInWithEmail = useCallback(
    async (identifier: string, password: string): Promise<boolean> => {
      setAuthError(null)
      setAuthNotice(null)
      const trimmed = identifier.trim()
      if (!trimmed || !password) {
        setAuthError('Please enter your email or username and password.')
        return false
      }

      setSigningIn(true)
      try {
        let emailToUse = trimmed
        let usedUsernameLogin = false

        const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)

        if (!looksLikeEmail) {
          const cleanUsername = trimmed.replace(/^@+/, '')
          if (!BLUEPRINT_LIMITS.usernamePattern.test(cleanUsername)) {
            setAuthError('Enter a valid email address or username (2–40 characters).')
            return false
          }
          const resolveRes = await fetch('/api/auth/login-with-username', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: cleanUsername, password }),
            signal: AbortSignal.timeout(8000),
          })
          const resolveData = await resolveRes.json().catch(() => ({}))
          if (!resolveRes.ok || !resolveData?.email) {
            setAuthError(resolveData?.error || 'Invalid username or password.')
            return false
          }
          emailToUse = String(resolveData.email)
          usedUsernameLogin = true
        }

        const cred = await signInWithEmailAndPassword(auth, emailToUse, password)
        if (cred.user) {
          await applyAuthenticatedUser(cred.user)

          // Keep server username-password credential record synced after email sign-in or password reset
          if (!usedUsernameLogin) {
            const status = await fetchServerCredentialStatus(cred.user)
            const localProf = getDefaultProfile(
              cred.user.uid,
              cred.user.email || undefined,
              cred.user.displayName || undefined
            )
            const targetUsername = status?.username || sanitizeUsername(localProf.username, cred.user.uid)
            const reg = await registerServerCredentials(cred.user, targetUsername, password)
            if (reg.ok && reg.username) {
              setSavedCredentialUsername(reg.username)
            }
          } else {
            const status = await fetchServerCredentialStatus(cred.user)
            if (status?.username) setSavedCredentialUsername(status.username)
          }
        }
        return true
      } catch (err: any) {
        const code = String(err?.code || '')
        if (
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) &&
          (code === 'auth/invalid-credential' || code === 'auth/wrong-password')
        ) {
          setAuthError(
            'Password mismatch with Firebase Auth. If you reset your password via email, sign in with your email address once to sync.'
          )
        } else {
          setAuthError(formatReadableAuthError(err, 'email'))
        }
        return false
      } finally {
        setSigningIn(false)
      }
    },
    [applyAuthenticatedUser]
  )

  const signUpWithEmail = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      rawUsername?: string
    ): Promise<boolean> => {
      setAuthError(null)
      setAuthNotice(null)
      const cleanEmail = email.trim()
      const cleanName = fullName.trim()
      const requestedUsername = String(rawUsername || '')
        .trim()
        .replace(/^@+/, '')
      if (!cleanEmail || !password) {
        setAuthError('Please enter your email and password.')
        return false
      }
      if (requestedUsername && !BLUEPRINT_LIMITS.usernamePattern.test(requestedUsername)) {
        setAuthError('Username must be 2–40 characters (letters, numbers, ., _, or -).')
        return false
      }
      setSigningIn(true)
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password)
        if (cred.user) {
          if (cleanName) {
            await updateProfile(cred.user, { displayName: cleanName }).catch(() => {})
          }
          const initialUsername = requestedUsername
            ? requestedUsername
            : sanitizeUsername(cleanName || cleanEmail.split('@')[0], cred.user.uid)

          writeLocalPrivateState(cred.user.uid, {
            username: initialUsername,
            credentialSetupCompleted: true,
            initialDetailsCompleted: true,
          })

          await saveUserProfile(cred.user.uid, {
            full_name: cleanName || cleanEmail.split('@')[0] || 'Traveler',
            username: initialUsername,
            bio: '',
            location: '',
            avatar_url: cred.user.photoURL || '',
            cover_url: '',
          }).catch(() => {})

          let verificationNotice = ''
          try {
            verificationSendingRef.current = true
            await sendEmailVerification(cred.user)
            const sentAt = Date.now()
            lastVerificationSentAtRef.current = sentAt
            writeLastVerificationSentAt(cred.user.uid, sentAt)
            verificationNotice = `Account created! We sent a verification email to ${cleanEmail} (check Spam/Junk too, and open only the newest link).`
          } catch (verifyErr: any) {
            const vCode = String(verifyErr?.code || '')
            console.warn('sendEmailVerification failed on signup:', vCode, verifyErr?.message)
            verificationNotice =
              vCode === 'auth/too-many-requests'
                ? 'Account created! Too many email requests right now — try Resend Email in a few minutes.'
                : `Account created! Could not send verification email automatically${vCode ? ` (${vCode})` : ''}. Tap Resend Email in the top banner to retry.`
          } finally {
            verificationSendingRef.current = false
          }

          clearUserSyncCache(cred.user.uid)
          await applyAuthenticatedUser(cred.user, {
            initialUsername,
            fullNameOverride: cleanName || undefined,
            recordLogin: true,
          })
          setAuthNotice(verificationNotice)

          const reg = await registerServerCredentials(cred.user, initialUsername, password)
          if (reg.ok && reg.username) {
            setSavedCredentialUsername(reg.username)
          } else {
            setSavedCredentialUsername(initialUsername)
          }
        }
        return true
      } catch (err: any) {
        setAuthError(formatReadableAuthError(err, 'email'))
        return false
      } finally {
        setSigningIn(false)
      }
    },
    [applyAuthenticatedUser]
  )

  const checkUsernameAvailability = useCallback(
    async (rawUsername: string): Promise<{ available: boolean; reason?: string }> => {
      const fbUser = auth.currentUser
      const clean = rawUsername.trim().replace(/^@+/, '')
      if (!BLUEPRINT_LIMITS.usernamePattern.test(clean)) {
        return {
          available: false,
          reason: 'Use 2–40 characters: letters, numbers, dots, underscores, or hyphens.',
        }
      }
      const lower = clean.toLowerCase()

      if (fbUser && !fbUser.isAnonymous) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'travelerDirectory'),
              where('isDiscoverable', '==', true),
              where('usernameLower', '==', lower),
              limit(2)
            )
          )
          const conflict = snap.docs.some((d) => d.id !== fbUser.uid)
          if (conflict) {
            return { available: false, reason: 'This username is already taken.' }
          }
        } catch {
          // Proceed to server check
        }

        try {
          let idToken = await fbUser.getIdToken()
          let res = await fetch(
            `/api/auth/check-username?username=${encodeURIComponent(clean)}`,
            {
              headers: { Authorization: `Bearer ${idToken}` },
              signal: AbortSignal.timeout(5000),
            }
          )
          if (res.status === 401) {
            idToken = await fbUser.getIdToken(true)
            res = await fetch(
              `/api/auth/check-username?username=${encodeURIComponent(clean)}`,
              {
                headers: { Authorization: `Bearer ${idToken}` },
                signal: AbortSignal.timeout(5000),
              }
            )
          }
          if (res.ok) {
            const data = await res.json()
            if (data?.available === false) {
              return { available: false, reason: 'This username is already taken.' }
            }
          }
        } catch {
          // Server unreachable; allow local/Firestore validation
        }
      }

      return { available: true }
    },
    []
  )

  const setupUsernameAndPassword = useCallback(
    async (rawUsername: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const fbUser = auth.currentUser
      if (!fbUser || !fbUser.email) {
        return { ok: false, error: 'Please sign in first.' }
      }

      const cleanUsername = rawUsername.trim().replace(/^@+/, '')
      if (!BLUEPRINT_LIMITS.usernamePattern.test(cleanUsername)) {
        return {
          ok: false,
          error: 'Username must be 2–40 characters (letters, numbers, ., _, or -).',
        }
      }
      if (!password || password.length < 6 || password.length > 128) {
        return { ok: false, error: 'Password must be between 6 and 128 characters.' }
      }

      const avail = await checkUsernameAvailability(cleanUsername)
      if (!avail.available) {
        return { ok: false, error: avail.reason || 'That username is already taken.' }
      }

      const linkEmailCredential = async () => {
        const target = auth.currentUser || fbUser
        const hasPassword = target.providerData.some((p) => p.providerId === 'password')
        if (!hasPassword) {
          try {
            await linkWithCredential(target, EmailAuthProvider.credential(target.email!, password))
          } catch (err: any) {
            if (err?.code === 'auth/provider-already-linked' || err?.code === 'auth/credential-already-in-use') {
              await updatePassword(target, password)
            } else {
              throw err
            }
          }
        } else {
          await updatePassword(target, password)
        }
      }

      try {
        try {
          await linkEmailCredential()
        } catch (err: any) {
          if (err?.code === 'auth/requires-recent-login') {
            const target = auth.currentUser || fbUser
            const hasPassword = target.providerData.some((p) => p.providerId === 'password')
            let reauthed = false
            if (hasPassword && target.email) {
              try {
                await reauthenticateWithCredential(
                  target,
                  EmailAuthProvider.credential(target.email, password)
                )
                reauthed = true
              } catch {
                reauthed = false
              }
            }
            if (!reauthed) {
              await reauthenticateWithPopup(target, googleProvider)
            }
            await linkEmailCredential()
          } else {
            throw err
          }
        }
      } catch (err: any) {
        return { ok: false, error: formatReadableAuthError(err, 'email') }
      }

      const postLinkUser = auth.currentUser || fbUser
      try {
        await postLinkUser.getIdToken(true)
      } catch {}
      try {
        await postLinkUser.reload()
      } catch {}
      const refreshedUser = auth.currentUser || postLinkUser
      try {
        await refreshedUser.getIdToken(true)
      } catch {}
      setFirebaseUser(refreshedUser)
      setUser(mapFirebaseUser(refreshedUser))

      const reg = await registerServerCredentials(refreshedUser, cleanUsername, password)
      if (!reg.ok) {
        return { ok: false, error: reg.error || 'Could not save username credentials.' }
      }

      await saveUserProfile(refreshedUser.uid, { username: cleanUsername }).catch(() => {})
      await updateUserPrivateInfo(refreshedUser, {
        username: cleanUsername,
        credentialSetupCompleted: true,
        credentialPromptDismissed: false,
        initialDetailsCompleted: true,
      })
      setSavedCredentialUsername(cleanUsername)
      setShowCredentialSetupModal(false)
      return { ok: true }
    },
    [checkUsernameAvailability]
  )

  const openCredentialSetupModal = useCallback((allowSkip = false) => {
    setCredentialPromptAllowSkip(allowSkip)
    setShowCredentialSetupModal(true)
  }, [])

  const dismissCredentialSetupModal = useCallback((persistDismiss = true) => {
    const active = auth.currentUser
    if (persistDismiss && active?.uid) {
      void updateUserPrivateInfo(active, {
        credentialPromptDismissed: true,
        initialDetailsCompleted: true,
      })
    }
    setShowCredentialSetupModal(false)
  }, [])

  const sendPasswordReset = useCallback(async (identifier: string): Promise<boolean> => {
    setAuthError(null)
    setAuthNotice(null)
    const cleanEmail = identifier.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Enter your registered email address above to receive a password reset link.')
      return false
    }
    setSigningIn(true)
    try {
      await sendPasswordResetEmail(auth, cleanEmail)
      setAuthNotice(`Password reset link sent to ${cleanEmail}.`)
      return true
    } catch (err: any) {
      setAuthError(formatReadableAuthError(err, 'email'))
      return false
    } finally {
      setSigningIn(false)
    }
  }, [])

  const clearRecaptcha = useCallback((containerId?: string) => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear()
      } catch {}
      recaptchaRef.current = null
    }
    if (containerId && typeof document !== 'undefined') {
      const el = document.getElementById(containerId)
      if (el) el.innerHTML = ''
    }
  }, [])

  const sendPhoneOtp = useCallback(
    async (phoneNumber: string, recaptchaContainerId: string): Promise<boolean> => {
      setAuthError(null)
      setAuthNotice(null)
      const normalizedPhone = normalizeE164Phone(phoneNumber)
      if (!normalizedPhone) {
        setAuthError('Enter a valid phone number with country code (e.g. +919876543210).')
        return false
      }
      const containerEl =
        typeof document !== 'undefined' ? document.getElementById(recaptchaContainerId) : null
      if (!containerEl) {
        setAuthError('Verification widget not ready. Please reopen and try again.')
        return false
      }
      setSigningIn(true)
      try {
        clearRecaptcha(recaptchaContainerId)
        const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
          size: 'invisible',
        })
        recaptchaRef.current = verifier
        await verifier.render()
        const confirmation = await signInWithPhoneNumber(auth, normalizedPhone, verifier)
        confirmationRef.current = confirmation
        setAuthNotice(`Verification code sent to ${normalizedPhone}.`)
        return true
      } catch (err: any) {
        clearRecaptcha(recaptchaContainerId)
        setAuthError(formatReadableAuthError(err, 'phone'))
        return false
      } finally {
        setSigningIn(false)
      }
    },
    [clearRecaptcha]
  )

  const confirmPhoneOtp = useCallback(
    async (
      code: string,
      initialDetails?: { fullName?: string; username?: string }
    ): Promise<boolean> => {
      setAuthError(null)
      setAuthNotice(null)
      if (!confirmationRef.current) {
        setAuthError('Please request a verification code first.')
        return false
      }
      const cleanCode = code.replace(/\s+/g, '')
      if (!cleanCode || cleanCode.length < 6) {
        setAuthError('Please enter the 6-digit verification code.')
        return false
      }
      setSigningIn(true)
      try {
        const cred = await confirmationRef.current.confirm(cleanCode)
        if (cred.user) {
          confirmationRef.current = null
          clearRecaptcha()
          const cleanName = String(initialDetails?.fullName || '').trim()
          const rawUser = String(initialDetails?.username || '')
            .trim()
            .replace(/^@+/, '')
          if (cleanName && !cred.user.displayName) {
            await updateProfile(cred.user, { displayName: cleanName }).catch(() => {})
          }
          const resolvedUsername =
            rawUser && BLUEPRINT_LIMITS.usernamePattern.test(rawUser)
              ? rawUser
              : sanitizeUsername(cleanName || cred.user.phoneNumber || 'traveler', cred.user.uid)

          writeLocalPrivateState(cred.user.uid, {
            username: resolvedUsername,
            phoneNumber: cred.user.phoneNumber || undefined,
            credentialSetupCompleted: true,
            initialDetailsCompleted: true,
          })

          if (cleanName || rawUser || !cred.user.displayName) {
            await saveUserProfile(cred.user.uid, {
              ...(cleanName ? { full_name: cleanName } : {}),
              username: resolvedUsername,
              bio: '',
              location: '',
              avatar_url: cred.user.photoURL || '',
              cover_url: '',
            }).catch(() => {})
          }

          await applyAuthenticatedUser(cred.user, {
            initialUsername: resolvedUsername,
            fullNameOverride: cleanName || undefined,
            recordLogin: true,
          })

          setSavedCredentialUsername(resolvedUsername)
        }
        return true
      } catch (err: any) {
        setAuthError(formatReadableAuthError(err, 'phone'))
        return false
      } finally {
        setSigningIn(false)
      }
    },
    [applyAuthenticatedUser, clearRecaptcha]
  )

  const signOut = useCallback(async () => {
    setAuthError(null)
    setAuthNotice(null)
    const uid = auth.currentUser?.uid
    try {
      await firebaseSignOut(auth)
    } finally {
      clearUserSyncCache(uid)
      setFirebaseUser(null)
      setUser(null)
      setSavedCredentialUsername(null)
      setShowCredentialSetupModal(false)
      setIsGuest(false)
      setHasEnteredApp(false)
      try {
        sessionStorage.removeItem(GUEST_MODE_KEY)
        sessionStorage.removeItem(APP_ENTRY_KEY)
        localStorage.removeItem(APP_ENTRY_KEY)
        localStorage.removeItem('travelmate_user')
        window.dispatchEvent(new Event('travelmate_profile_updated'))
        window.dispatchEvent(new Event('travelmate_trips_updated'))
        window.dispatchEvent(new Event('travelmate_stories_updated'))
        window.dispatchEvent(new Event('travelmate_feed_updated'))
      } catch {}
    }
  }, [])

  const continueAsGuest = useCallback(() => {
    setAuthError(null)
    setAuthNotice(null)
    setIsGuest(true)
    setHasEnteredApp(true)
    try {
      sessionStorage.setItem(GUEST_MODE_KEY, '1')
      localStorage.setItem(APP_ENTRY_KEY, '1')
      sessionStorage.setItem(APP_ENTRY_KEY, '1')
    } catch {}
  }, [])

  const clearAuthError = useCallback(() => {
    setAuthError(null)
    setAuthNotice(null)
  }, [])

  const hasPasswordLinked = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'password')
  )

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        isGuest,
        hasEnteredApp,
        hasPasswordLinked,
        savedCredentialUsername,
        showCredentialSetupModal,
        credentialPromptAllowSkip,
        authError,
        authNotice,
        signingIn,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        sendPhoneOtp,
        confirmPhoneOtp,
        checkUsernameAvailability,
        setupUsernameAndPassword,
        openCredentialSetupModal,
        dismissCredentialSetupModal,
        signOut,
        continueAsGuest,
        enterApp,
        resetAppEntry,
        clearAuthError,
        resendVerificationEmail,
        refreshVerificationStatus,
        checkVerificationStatus,
        isEmailVerified,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return ctx
}
