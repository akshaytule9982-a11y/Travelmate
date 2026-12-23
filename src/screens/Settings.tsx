import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Bell,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  Film,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  MapPin,
  Moon,
  Play,
  Ruler,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  Users,
  Wallet,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { loadReels, toggleReelBookmark, type CreatedReel } from '../lib/createStore'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import {
  getPermissionStatus,
  setPermissionStatus,
  type AppPermissionKind,
  type AppPermissionStatus,
} from '../lib/permissions'
import { loadUserProfile, type UserProfileData } from '../lib/profile'
import { getAllSavedReels, loadRemoteReelsForViewer } from '../lib/reelsSync'
import {
  toggleRemoteSharedItemBookmark,
  type FirestoreSharedFeedDoc,
} from '../lib/sharedFeed'
import { applyTheme, getSavedTheme, type AppTheme } from '../lib/theme'

function getProfileInitials(name?: string): string {
  const parts = String(name || 'T').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'T'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

const PREF_UNIT_KEY = 'travelmate_pref_unit'
const PREF_CURRENCY_KEY = 'travelmate_pref_currency'
const PREF_PRIVACY_KEY = 'travelmate_profile_privacy'
const PREF_ALERTS_KEY = 'travelmate_pref_alerts'

export default function Settings() {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    user,
    hasPasswordLinked,
    savedCredentialUsername,
    isEmailVerified,
    resendVerificationEmail,
    checkVerificationStatus,
    openCredentialSetupModal,
    signInWithGoogle,
    signOut,
    signingIn,
  } = useAuth()
  const [showSaved, setShowSaved] = useState<boolean>(() => searchParams.get('tab') === 'saved')
  const [localReels, setLocalReels] = useState<CreatedReel[]>(() => loadReels())
  const [remoteReelDocs, setRemoteReelDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const [feedTick, setFeedTick] = useState(0)
  const [sendingVerification, setSendingVerification] = useState(false)
  const [checkingVerification, setCheckingVerification] = useState(false)
  const [profile, setProfile] = useState<UserProfileData | null>(null)
  const [avatarLoadError, setAvatarLoadError] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [confirmClearChat, setConfirmClearChat] = useState(false)

  const [theme, setTheme] = useState<AppTheme>(() => getSavedTheme())
  const [distanceUnit, setDistanceUnit] = useState<'km' | 'mi'>(() => {
    try {
      return localStorage.getItem(PREF_UNIT_KEY) === 'mi' ? 'mi' : 'km'
    } catch {
      return 'km'
    }
  })
  const [currency, setCurrency] = useState<'INR' | 'USD' | 'EUR'>(() => {
    try {
      const c = localStorage.getItem(PREF_CURRENCY_KEY)
      return c === 'USD' || c === 'EUR' ? c : 'INR'
    } catch {
      return 'INR'
    }
  })
  const [isPublicProfile, setIsPublicProfile] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_PRIVACY_KEY) !== 'private'
    } catch {
      return true
    }
  })
  const [tripAlertsEnabled, setTripAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_ALERTS_KEY) !== 'off'
    } catch {
      return true
    }
  })

  const [permStates, setPermStates] = useState<Record<AppPermissionKind, AppPermissionStatus>>(() => ({
    location: getPermissionStatus('location'),
    media: getPermissionStatus('media'),
    contacts: getPermissionStatus('contacts'),
  }))

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2400)
  }

  useEffect(() => {
    const syncPerms = () => {
      setPermStates({
        location: getPermissionStatus('location', user?.id),
        media: getPermissionStatus('media', user?.id),
        contacts: getPermissionStatus('contacts', user?.id),
      })
    }
    syncPerms()
    window.addEventListener('travelmate_permissions_updated', syncPerms)
    return () => window.removeEventListener('travelmate_permissions_updated', syncPerms)
  }, [user?.id])

  useEffect(() => {
    const syncProfile = () => {
      loadUserProfile(user || undefined).then(({ profile: prof }) => {
        setProfile(prof)
        setAvatarLoadError(false)
      })
    }
    syncProfile()
    window.addEventListener('travelmate_profile_updated', syncProfile)
    return () => window.removeEventListener('travelmate_profile_updated', syncProfile)
  }, [user?.id])

  useEffect(() => {
    setShowSaved(searchParams.get('tab') === 'saved')
  }, [searchParams])

  useEffect(() => {
    const syncLocal = () => setLocalReels(loadReels())
    const syncFeed = () => setFeedTick((v) => v + 1)
    window.addEventListener('travelmate_reels_updated', syncLocal)
    window.addEventListener('travelmate_feed_updated', syncFeed)
    window.addEventListener('storage', syncLocal)

    let active = true
    if (user?.id) {
      loadRemoteReelsForViewer(user.id)
        .then((docs) => {
          if (active) setRemoteReelDocs(docs)
        })
        .catch(() => {})
    } else {
      setRemoteReelDocs([])
    }

    return () => {
      active = false
      window.removeEventListener('travelmate_reels_updated', syncLocal)
      window.removeEventListener('travelmate_feed_updated', syncFeed)
      window.removeEventListener('storage', syncLocal)
    }
  }, [user?.id])

  const savedReels = useMemo(
    () => getAllSavedReels(localReels, remoteReelDocs, user?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localReels, remoteReelDocs, user?.id, feedTick]
  )

  const openSavedView = () => {
    setShowSaved(true)
    const params = new URLSearchParams(searchParams)
    params.set('tab', 'saved')
    setSearchParams(params, { replace: true })
  }

  const closeSavedView = () => {
    setShowSaved(false)
    const params = new URLSearchParams(searchParams)
    params.delete('tab')
    setSearchParams(params, { replace: true })
  }

  const handleUnsaveReel = (reel: CreatedReel) => {
    if (localReels.some((r) => r.id === reel.id)) {
      setLocalReels(toggleReelBookmark(reel.id))
    }
    if (reel.isRemoteShared) {
      toggleRemoteSharedItemBookmark(reel.id)
    }
    setFeedTick((v) => v + 1)
    showToast('Removed from Saved')
  }

  const handleTogglePermission = async (kind: AppPermissionKind, label: string) => {
    const next: AppPermissionStatus = permStates[kind] === 'granted' ? 'denied' : 'granted'
    setPermStates((prev) => ({ ...prev, [kind]: next }))
    await setPermissionStatus(kind, next)
    showToast(`${label} permission ${next === 'granted' ? 'enabled' : 'disabled'}`)
  }

  const handleToggleTheme = (nextTheme?: AppTheme) => {
    const resolved: AppTheme = nextTheme || (theme === 'dark' ? 'light' : 'dark')
    setTheme(resolved)
    applyTheme(resolved)
    showToast(resolved === 'dark' ? 'Dark theme enabled' : 'Light theme enabled')
  }

  const toggleDistanceUnit = () => {
    const next = distanceUnit === 'km' ? 'mi' : 'km'
    setDistanceUnit(next)
    try {
      localStorage.setItem(PREF_UNIT_KEY, next)
      window.dispatchEvent(new Event('travelmate_prefs_updated'))
    } catch {}
    showToast(`Distance unit set to ${next}`)
  }

  const cycleCurrency = () => {
    const order: Array<'INR' | 'USD' | 'EUR'> = ['INR', 'USD', 'EUR']
    const next = order[(order.indexOf(currency) + 1) % order.length]
    setCurrency(next)
    try {
      localStorage.setItem(PREF_CURRENCY_KEY, next)
      window.dispatchEvent(new Event('travelmate_prefs_updated'))
    } catch {}
    showToast(`Default currency: ${next}`)
  }

  const togglePrivacy = () => {
    const next = !isPublicProfile
    setIsPublicProfile(next)
    try {
      localStorage.setItem(PREF_PRIVACY_KEY, next ? 'public' : 'private')
    } catch {}
    showToast(next ? 'Profile is Public' : 'Profile is Private')
  }

  const toggleAlerts = () => {
    const next = !tripAlertsEnabled
    setTripAlertsEnabled(next)
    try {
      localStorage.setItem(PREF_ALERTS_KEY, next ? 'on' : 'off')
    } catch {}
    showToast(next ? 'Trip alerts enabled' : 'Trip alerts muted')
  }

  const clearTravelAIChats = () => {
    try {
      localStorage.removeItem('TRAVELAI_HISTORY_V1')
      if (user?.id && user.id !== 'guest') {
        localStorage.removeItem(`TRAVELAI_HISTORY_V1_${user.id}`)
      }
    } catch {}
    setConfirmClearChat(false)
    showToast('TravelAI chat history cleared')
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      showToast('Signed out')
      nav('/welcome')
    } catch {
      showToast('Could not sign out')
    }
  }

  const handleSignIn = async () => {
    const ok = await signInWithGoogle()
    if (ok) {
      showToast('Signed in with Google')
    }
  }

  const resolvedAvatar = !avatarLoadError ? profile?.avatar_url || '' : ''

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 font-sans transition-colors duration-200">
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1250] bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium px-4 py-2 rounded-full shadow-lg">
          {toast}
        </div>
      )}

      {/* Top Sticky App Bar */}
      <header className="sticky top-0 z-30 h-[56px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800">
        <div className="max-w-2xl mx-auto h-full px-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => (showSaved ? closeSavedView() : nav('/profile'))}
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
            aria-label={showSaved ? 'Back to Settings' : 'Back to Profile'}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white">
            {showSaved ? 'Saved' : 'Settings'}
          </h1>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-6">
        {showSaved ? (
          savedReels.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Bookmark className="w-6 h-6" />
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                No saved reels yet
              </div>
              <button
                type="button"
                onClick={() => nav('/reels')}
                className="min-h-[40px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Browse Reels
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {savedReels.map((reel) => {
                const thumb = reel.coverFrame || reel.frames?.[0] || DESTINATION_COVERS.defaultMountain
                const isVideo = reel.mediaType === 'video' && /^https?:\/\//i.test(thumb)
                const cardLabel =
                  reel.caption || reel.title || reel.location || `@${reel.authorHandle.replace(/^@+/, '')}`
                return (
                  <div
                    key={reel.id}
                    className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200/60 dark:border-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => nav(`/reels/${encodeURIComponent(reel.id)}`)}
                      className="absolute inset-0 w-full h-full text-left cursor-pointer"
                    >
                      {isVideo ? (
                        <video
                          src={thumb}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={thumb}
                          alt={cardLabel}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                      <div className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full bg-black/45 backdrop-blur-xs text-white flex items-center justify-center">
                        {reel.mediaType === 'video' ? (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        ) : (
                          <Film className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 text-white space-y-0.5">
                        <div className="text-xs font-bold truncate">{cardLabel}</div>
                        <div className="text-[11px] text-white/80 truncate">
                          @{reel.authorHandle.replace(/^@+/, '')}
                        </div>
                        {reel.location && (
                          <div className="text-[10px] text-white/70 truncate flex items-center gap-1">
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{reel.location}</span>
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleUnsaveReel(reel)
                      }}
                      aria-label="Remove from Saved"
                      title="Remove from Saved"
                      className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/50 backdrop-blur-xs text-white hover:bg-black/75 flex items-center justify-center cursor-pointer z-10"
                    >
                      <Bookmark className="w-4 h-4 fill-white text-white" />
                    </button>
                  </div>
                )
              })}
            </div>
          )
        ) : (
        <>
        {/* WhatsApp-style Profile Summary Card */}
        {profile && (
          <button
            type="button"
            onClick={() => nav('/profile?edit=1')}
            className="w-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {resolvedAvatar ? (
              <img
                src={resolvedAvatar}
                alt={profile.full_name}
                referrerPolicy="no-referrer"
                onError={() => setAvatarLoadError(true)}
                className="w-14 h-14 rounded-full object-cover shrink-0 bg-slate-100 dark:bg-slate-800"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#0072FF] to-[#00C6FF] text-white font-bold text-lg flex items-center justify-center shrink-0">
                {getProfileInitials(profile.full_name)}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                {profile.full_name}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                @{profile.username}
                {profile.location ? ` · ${profile.location}` : ''}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}

        {/* Group 1: Appearance (Theme Button) */}
        <section>
          <h2 className="px-2 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Appearance
          </h2>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">Theme</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {theme === 'dark' ? 'Dark appearance active' : 'Light appearance active'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleTheme('light')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleTheme('dark')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-slate-950 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Group 2: Account */}
        <section>
          <h2 className="px-2 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Account
          </h2>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => nav('/profile?edit=1')}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0072FF] flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">Edit Profile</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Name, bio, location & photos
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {user?.email && (
              <button
                type="button"
                onClick={() => openCredentialSetupModal(false)}
                className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    Username &amp; Password
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {hasPasswordLinked && savedCredentialUsername
                      ? `@${savedCredentialUsername} · Password login enabled`
                      : 'Set a username and password for future login'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            )}

            {user?.email && (
              <div className="w-full min-h-[58px] px-4 py-2.5 flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    isEmailVerified
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {isEmailVerified ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <MailCheck className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    Email Verification
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {isEmailVerified
                      ? `${user.email} · Verified`
                      : `${user.email} · Pending verification`}
                  </div>
                </div>
                {!isEmailVerified && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={checkingVerification}
                      onClick={async () => {
                        setCheckingVerification(true)
                        try {
                          const status = await checkVerificationStatus()
                          if (status === 'verified') {
                            showToast('Your email is verified!')
                          } else if (status === 'error') {
                            showToast('Could not check verification right now. Try again.')
                          } else {
                            showToast('Not verified yet. Open the newest verification email first.')
                          }
                        } finally {
                          setCheckingVerification(false)
                        }
                      }}
                      className="px-3 py-1.5 rounded-full bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {checkingVerification ? 'Checking...' : "I've Verified"}
                    </button>
                    <button
                      type="button"
                      disabled={sendingVerification}
                      onClick={async () => {
                        setSendingVerification(true)
                        try {
                          const res = await resendVerificationEmail()
                          showToast(res.message)
                        } finally {
                          setSendingVerification(false)
                        }
                      }}
                      className="px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      {sendingVerification ? 'Sending...' : 'Resend'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={togglePrivacy}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Profile Visibility
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isPublicProfile ? 'Public Explorer' : 'Private Account'}
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  isPublicProfile ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={toggleAlerts}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Trip & Badge Alerts
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {tripAlertsEnabled ? 'Notifications active' : 'Muted'}
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  tripAlertsEnabled ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={openSavedView}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-sky-50 dark:bg-sky-950/60 text-[#0072FF] flex items-center justify-center shrink-0">
                <Bookmark className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Saved
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {savedReels.length > 0
                    ? `${savedReels.length} saved ${savedReels.length === 1 ? 'reel' : 'reels'}`
                    : 'View your saved reels'}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          </div>
        </section>

        {/* Group 3: Travel Preferences */}
        <section>
          <h2 className="px-2 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Travel Preferences
          </h2>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={toggleDistanceUnit}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Ruler className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Distance Units
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {distanceUnit === 'km' ? 'Kilometres (km)' : 'Miles (mi)'}
                </div>
              </div>
              <span className="text-xs font-semibold text-[#0072FF] uppercase shrink-0">
                {distanceUnit}
              </span>
            </button>

            <button
              type="button"
              onClick={cycleCurrency}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Preferred Currency
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Used for budget & expense previews
                </div>
              </div>
              <span className="text-xs font-semibold text-[#0072FF] shrink-0">{currency}</span>
            </button>
          </div>
        </section>

        {/* Group 4: Device Permissions */}
        <section>
          <h2 className="px-2 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Device Permissions
          </h2>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => void handleTogglePermission('location', 'Location')}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">Location Access</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {permStates.location === 'granted' ? 'Allowed for maps & navigation' : 'Ask before using GPS'}
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  permStates.location === 'granted' ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePermission('media', 'Media & Photos')}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">Photos &amp; Media</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {permStates.media === 'granted' ? 'Allowed for posts, stories & profile' : 'Ask before uploading media'}
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  permStates.media === 'granted' ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePermission('contacts', 'Contacts')}
              className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-white">Contacts &amp; Buddies</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {permStates.contacts === 'granted' ? 'Allowed for finding friends & buddies' : 'Ask before accessing contacts'}
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  permStates.contacts === 'granted' ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>
        </section>

        {/* Group 5: Data & Session */}
        <section>
          <h2 className="px-2 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Data & Session
          </h2>
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {!confirmClearChat ? (
              <button
                type="button"
                onClick={() => setConfirmClearChat(true)}
                className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    Clear TravelAI Chat History
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Remove saved AI conversations
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ) : (
              <div className="min-h-[58px] px-4 py-2.5 flex items-center justify-between gap-2 bg-red-50/70 dark:bg-red-950/30">
                <span className="text-xs font-medium text-red-700 dark:text-red-300">
                  Clear all AI chats?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={clearTravelAIChats}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-red-50/60 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <LogOut className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-red-600 dark:text-red-400">Sign Out</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {user.email || user.phoneNumber || 'Signed in'}
                  </div>
                </div>
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={handleSignIn}
                className="w-full min-h-[58px] px-4 flex items-center gap-3 text-left hover:bg-blue-50/60 dark:hover:bg-blue-950/30 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#0072FF] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-[#0072FF]">
                    {signingIn ? 'Signing in...' : 'Sign In with Google'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Sync your profile and trips
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            )}
          </div>
        </section>
        </>
        )}
      </main>
    </div>
  )
}
