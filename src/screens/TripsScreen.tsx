import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Bell, BookOpen, Camera, ChevronUp, Film, Globe, LayoutGrid, Sparkles, X } from 'lucide-react'
import PremiumGlobe from '../components/PremiumGlobe'
import AITripPlannerNewScreen from '../components/AITripPlannerNewScreen'
import OngoingJourneyScreen from '../screens/OngoingJourneyScreen'
import JourneysCompletedScreen from '../screens/JourneysCompletedScreen'
import DigitalTravelJournalsScreen from '../screens/DigitalTravelJournalsScreen'
import TripNavigationMap from '../components/TripNavigationMap'
import { OFFICIAL_MARK_URL } from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { deleteUserTrip } from '../lib/profileStats'
import { loadLocalFollowState, type FollowUserEntry } from '../lib/followList'
import { buildActivityNotifications, loadReadNotificationIds } from '../lib/notificationsFeed'
import { loadUserProfile } from '../lib/profile'
import { shareCompletedTripToHome } from '../lib/sharedFeed'
import { subscribeToTripNotifications, type TripBuddyInvite } from '../lib/tripBuddies'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import { syncAllCompletedTripsToJournals } from '../utils/journalAutoDirector'
import {
  addOngoingTripInStorage,
  buildPostDraftFromTrip,
  completeOngoingTripInStorage,
  loadAllCompletedTripsCount,
  loadUnifiedOngoingTrips,
  loadUnifiedUserCompletedTrips,
  updateTripInStorage,
} from '../lib/tripStorage'

export default function TripsScreen() {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, firebaseUser } = useAuth()
  const uid = user?.uid || user?.id || 'guest'

  const initialToolParam = searchParams.get('tool')
  const initialJournalTripParam = searchParams.get('tripId') || undefined

  const [screen, setScreen] = useState<'home' | 'planner' | 'ongoing' | 'completed' | 'journals' | 'navigation'>(() =>
    initialToolParam === 'journals' ? 'journals' : 'home'
  )
  const [journalInitialTripId, setJournalInitialTripId] = useState<string | undefined>(initialJournalTripParam)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [unlockedBadges, setUnlockedBadges] = useState<Array<{ icon: string; title: string; description?: string }>>([])
  const [postPromptTrip, setPostPromptTrip] = useState<any | null>(null)
  const [sharingTripAudience, setSharingTripAudience] = useState<null | 'Public' | 'Friends'>(null)
  const [incomingInvites, setIncomingInvites] = useState<TripBuddyInvite[]>([])
  const [sentAcceptedInvites, setSentAcceptedInvites] = useState<TripBuddyInvite[]>([])
  const [followersList, setFollowersList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(uid).followers
  )
  const [notifReadIds, setNotifReadIds] = useState<Set<string>>(() => loadReadNotificationIds(uid))
  const [viewerHandle, setViewerHandle] = useState('traveler')

  const [ongoingTrips, setOngoingTrips] = useState<any[]>(() => loadUnifiedOngoingTrips(uid))
  const [completedTrips, setCompletedTrips] = useState<any[]>(() => loadUnifiedUserCompletedTrips(uid))
  const [totalCompletedStories, setTotalCompletedStories] = useState<number>(() => loadAllCompletedTripsCount(uid))

  const syncAllTrips = useCallback(() => {
    setOngoingTrips(loadUnifiedOngoingTrips(uid))
    const nextCompleted = loadUnifiedUserCompletedTrips(uid)
    setCompletedTrips(nextCompleted)
    setTotalCompletedStories(loadAllCompletedTripsCount(uid))
    if (nextCompleted.length > 0) {
      syncAllCompletedTripsToJournals(nextCompleted, { preloadLatestAudio: false })
    }
  }, [uid])

  useEffect(() => {
    if (initialToolParam === 'journals') {
      setScreen('journals')
      if (initialJournalTripParam) {
        setJournalInitialTripId(initialJournalTripParam)
      }
      setSearchParams({}, { replace: true })
    }
  }, [initialToolParam, initialJournalTripParam, setSearchParams])

  useEffect(() => {
    syncAllTrips()
    window.addEventListener('travelmate_trips_updated', syncAllTrips)
    window.addEventListener('storage', syncAllTrips)
    return () => {
      window.removeEventListener('travelmate_trips_updated', syncAllTrips)
      window.removeEventListener('storage', syncAllTrips)
    }
  }, [syncAllTrips])

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (active) setViewerHandle((profile.username || 'traveler').replace(/^@+/, ''))
    })
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    setFollowersList(loadLocalFollowState(uid).followers)
    setNotifReadIds(loadReadNotificationIds(uid))
    const syncFollow = () => setFollowersList(loadLocalFollowState(uid).followers)
    const syncRead = () => setNotifReadIds(loadReadNotificationIds(uid))
    window.addEventListener('travelmate_follow_updated', syncFollow)
    window.addEventListener('travelmate_notifications_updated', syncRead)
    return () => {
      window.removeEventListener('travelmate_follow_updated', syncFollow)
      window.removeEventListener('travelmate_notifications_updated', syncRead)
    }
  }, [uid])

  useEffect(() => {
    if (!isFirebaseAccountEligibleForFirestore(firebaseUser) || !user?.uid) {
      setIncomingInvites([])
      setSentAcceptedInvites([])
      return
    }
    return subscribeToTripNotifications(user.uid, (incoming, accepted) => {
      setIncomingInvites(incoming)
      setSentAcceptedInvites(accepted)
    })
  }, [firebaseUser, user?.uid])

  const pendingNotifs = buildActivityNotifications({
    viewerUid: uid,
    viewerHandle,
    incomingInvites,
    sentAccepted: sentAcceptedInvites,
    readIds: notifReadIds,
    followers: followersList,
  }).filter((item) => !item.isRead).length

  useEffect(() => {
    if (!toolsOpen && !postPromptTrip) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (postPromptTrip) setPostPromptTrip(null)
        else setToolsOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toolsOpen, postPromptTrip])

  const handleFinishOngoingTrip = async (trip: any) => {
    const { completedTrip } = completeOngoingTripInStorage(trip)
    syncAllTrips()
    try {
      const { getProfileStats, checkAndUnlockBadges } = await import('../lib/profileStats')
      const stats = await getProfileStats(uid)
      const newly = await checkAndUnlockBadges(uid, stats)
      if (newly.length > 0) setUnlockedBadges(newly)
      window.dispatchEvent(new Event('travelmate_badges_updated'))
    } catch {}
    setScreen('home')
    setPostPromptTrip(completedTrip)
  }

  const handleDeleteOngoingTrip = async (trip: any) => {
    if (!trip) return
    try {
      await deleteUserTrip(uid, trip)
    } catch {}
    syncAllTrips()
  }

  const handlePostAsPhotos = () => {
    if (!postPromptTrip) return
    const draft = buildPostDraftFromTrip(postPromptTrip)
    setPostPromptTrip(null)
    nav('/create/post', {
      state: {
        initialPhotos: draft.initialPhotos,
        location: draft.location,
        caption: draft.caption,
        hashtags: draft.hashtags,
      },
    })
  }

  const handlePostAsReel = () => {
    if (!postPromptTrip) return
    const draft = buildPostDraftFromTrip(postPromptTrip)
    setPostPromptTrip(null)
    nav('/create?tab=reel', {
      state: {
        openModal: 'reel',
        prefillTitle: draft.title,
        prefillLocation: draft.location,
        prefillCaption: draft.caption,
        prefillPhotos: draft.initialPhotos,
      },
    })
  }

  const handleShareCompletedTripToHome = async (audience: 'Public' | 'Friends') => {
    if (!postPromptTrip || sharingTripAudience) return
    setSharingTripAudience(audience)
    try {
      const { profile } = await loadUserProfile(
        user
          ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
          : undefined
      )
      await shareCompletedTripToHome(postPromptTrip, audience, {
        uid: user?.uid || user?.id,
        name: profile.full_name || 'Traveler',
        handle: profile.username || 'traveler',
        avatar: profile.avatar_url || undefined,
      })
      setPostPromptTrip(null)
      nav('/home')
    } finally {
      setSharingTripAudience(null)
    }
  }

  const postPromptModal = postPromptTrip ? (
    <div
      className="fixed inset-0 z-[1250] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={() => setPostPromptTrip(null)}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#E6EAF2] dark:border-slate-800 space-y-4 animate-in slide-in-from-bottom-4 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Journey Completed
              </div>
              <h3 className="text-base font-extrabold text-[#1A1D29] dark:text-white truncate">
                {postPromptTrip.title || postPromptTrip.destination || 'Completed Trip'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPostPromptTrip(null)}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Your trip highlight is now live on the <span className="font-semibold">TravelMate Globe</span>, saved to <span className="font-semibold">Journeys Completed</span>, and compiled into your <span className="font-semibold">Digital Travel Journal</span>.
        </p>

        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setPostPromptTrip(null)
              setScreen('home')
            }}
            className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span>View Highlight on Globe</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const targetId = String(postPromptTrip?.id || '')
              setPostPromptTrip(null)
              setJournalInitialTripId(targetId || undefined)
              setScreen('journals')
            }}
            className="w-full py-3 px-4 rounded-2xl bg-[#0A0C12] dark:bg-slate-800 border border-slate-800 dark:border-slate-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm hover:brightness-110 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#38BDF8]" />
            <span>Open Travel Journal</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={sharingTripAudience !== null}
              onClick={() => void handleShareCompletedTripToHome('Public')}
              className="py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <span>{sharingTripAudience === 'Public' ? 'Sharing...' : 'Share Publicly'}</span>
            </button>
            <button
              type="button"
              disabled={sharingTripAudience !== null}
              onClick={() => void handleShareCompletedTripToHome('Friends')}
              className="py-3 px-3 rounded-2xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <span>{sharingTripAudience === 'Friends' ? 'Sharing...' : 'Share w/ Friends'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handlePostAsPhotos}
            className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>Post Photo Story</span>
          </button>

          <button
            type="button"
            onClick={handlePostAsReel}
            className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
          >
            <Film className="w-4 h-4" />
            <span>Post a Reel</span>
          </button>

          <button
            type="button"
            onClick={() => setPostPromptTrip(null)}
            className="w-full py-2.5 px-4 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Don&apos;t Post (Keep in Completed Trips)
          </button>
        </div>
      </div>
    </div>
  ) : null

  // If user is on a full screen, show only that screen
  if (screen === 'planner') {
    return (
      <AITripPlannerNewScreen
        onClose={() => setScreen('home')}
        onStartJourney={(newTrip: any) => {
          addOngoingTripInStorage(newTrip)
          syncAllTrips()
        }}
      />
    )
  }

  if (screen === 'ongoing') {
    return (
      <>
        <OngoingJourneyScreen
          trips={ongoingTrips}
          onBack={() => setScreen('home')}
          onPlanNew={() => setScreen('planner')}
          onUpdateTrip={(updated) => {
            updateTripInStorage(updated)
            syncAllTrips()
          }}
          onFinish={handleFinishOngoingTrip}
          onDeleteTrip={handleDeleteOngoingTrip}
        />
        {postPromptModal}
      </>
    )
  }

  if (screen === 'completed') {
    return (
      <>
        <JourneysCompletedScreen
          onBack={() => setScreen('home')}
          onPostTrip={(trip) => setPostPromptTrip(trip)}
        />
        {postPromptModal}
        {unlockedBadges.length > 0 && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[350] w-[92vw] max-w-sm bg-white dark:bg-slate-900 border border-blue-200 dark:border-slate-700 rounded-2xl p-4 shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-slate-800 flex items-center justify-center text-2xl shrink-0">
              {unlockedBadges[0].icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0072FF]">
                Badge Unlocked
              </div>
              <div className="text-sm font-bold text-[#1A1D29] dark:text-white truncate">
                {unlockedBadges.map(b => b.title).join(', ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUnlockedBadges([])}
              className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white px-2 py-1 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </>
    )
  }

  if (screen === 'journals') {
    return (
      <DigitalTravelJournalsScreen
        initialTripId={journalInitialTripId}
        onBack={() => {
          setJournalInitialTripId(undefined)
          setScreen('home')
        }}
      />
    )
  }

  if (screen === 'navigation') {
    return <TripNavigationMap standalone onBack={() => setScreen('home')} />
  }

  const openTool = (next: 'planner' | 'ongoing' | 'completed' | 'journals' | 'navigation') => {
    setToolsOpen(false)
    setScreen(next)
  }

  const latestOngoingName = ongoingTrips[0]?.destination || ongoingTrips[0]?.title
  const ongoingSubtitle =
    ongoingTrips.length > 0
      ? `${ongoingTrips.length} Active${latestOngoingName ? ` · ${latestOngoingName}` : ''}`
      : '0 Active · Start a plan'

  const completedSubtitle =
    completedTrips.length > 0
      ? `${completedTrips.length} Yours · ${totalCompletedStories} Total`
      : `${totalCompletedStories} Completed`

  return (
    <div className="flex flex-col pb-[90px] bg-[#F8FAFF] dark:bg-slate-950 min-h-screen font-sans relative">
      <div className="p-4 bg-white dark:bg-slate-900 sticky top-0 z-20 border-b border-[#E6EAF2] dark:border-slate-800 flex justify-between items-center shadow-2xs">
        <div className="flex items-center gap-2">
          <img
            src={OFFICIAL_MARK_URL}
            alt="TravelMate"
            className="w-8 h-8 object-contain drop-shadow-[0_2px_8px_rgba(0,114,255,0.22)] shrink-0"
          />
          <h1 className="text-xl font-bold text-[#1A1D29] dark:text-white">Your Trips</h1>
        </div>
        <button
          type="button"
          onClick={() => nav('/notifications', { state: { from: '/trips' } })}
          aria-label="Trip Notifications"
          className="relative w-10 h-10 rounded-full bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
        >
          <Bell className="w-4 h-4" />
          {pendingNotifs > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm">
              {pendingNotifs > 9 ? '9+' : pendingNotifs}
            </span>
          )}
        </button>
      </div>

      <div className="px-4 pt-4">
        <PremiumGlobe />
      </div>

      {/* Bottom Button -> Opens Pop-Up Interface with all Trips Tool Grid Tabs */}
      <div className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-30">
        <button
          type="button"
          onClick={() => setToolsOpen(true)}
          className="h-12 px-5 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#E6EAF2] dark:border-slate-700 shadow-[0_10px_30px_rgba(15,23,42,0.18)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.55)] flex items-center gap-2.5 text-sm font-bold text-[#1A1D29] dark:text-white hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
        >
          <LayoutGrid className="w-4 h-4 text-[#0072FF]" />
          <span>Trip Tools</span>
          <ChevronUp className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {/* Pop-Up Interface with all Tabs of the Trips Tool Grid */}
      {toolsOpen && (
        <div
          className="fixed inset-0 z-[1100] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setToolsOpen(false)}
        >
          <div
            className="w-full sm:max-w-2xl bg-[#F8FAFF] dark:bg-slate-950 border-t sm:border border-[#E6EAF2] dark:border-slate-800 rounded-t-[28px] sm:rounded-[28px] p-4 sm:p-6 shadow-2xl animate-in slide-in-from-bottom-4 duration-200 max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />

            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#1A1D29] dark:text-white">
                  Trip Tools
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Plan, track, revisit, and create 30s travel journals
                </p>
              </div>
              <button
                type="button"
                onClick={() => setToolsOpen(false)}
                className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close Trip Tools"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div
                onClick={() => openTool('planner')}
                className="bg-white dark:bg-slate-900 rounded-[24px] border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:border-[#0072FF]/50"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#FFF7D6] rounded-2xl flex items-center justify-center text-2xl">
                  ✨
                </div>
                <div className="mt-6 sm:mt-8 font-bold text-[15px] sm:text-[18px] leading-tight text-[#1A1D29] dark:text-white">
                  AI Trip Planner
                </div>
                <div className="text-xs text-gray-400 mt-1">Plan with TravelAI</div>
              </div>

              <div
                onClick={() => openTool('navigation')}
                className="bg-white dark:bg-slate-900 rounded-[24px] border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:border-[#0072FF]/50"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#E0F2FE] rounded-2xl flex items-center justify-center text-2xl">
                  🧭
                </div>
                <div className="mt-6 sm:mt-8 font-bold text-[15px] sm:text-[18px] leading-tight text-[#1A1D29] dark:text-white">
                  Maps Navigation
                </div>
                <div className="text-xs text-gray-400 mt-1">Turn-by-turn routes &amp; GPS</div>
              </div>

              <div
                onClick={() => openTool('ongoing')}
                className="bg-white dark:bg-slate-900 rounded-[24px] border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:border-[#0072FF]/50"
              >
                <div className="flex items-start justify-between">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#E8F5E9] rounded-2xl flex items-center justify-center text-2xl">
                    🧳
                  </div>
                  {ongoingTrips.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {ongoingTrips.length} Live
                    </span>
                  )}
                </div>
                <div className="mt-6 sm:mt-8 font-bold text-[15px] sm:text-[18px] leading-tight text-[#1A1D29] dark:text-white">
                  Ongoing Journey
                </div>
                <div className="text-xs text-gray-400 mt-1 truncate">{ongoingSubtitle}</div>
              </div>

              <div
                onClick={() => openTool('completed')}
                className="bg-white dark:bg-slate-900 rounded-[24px] border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:border-[#0072FF]/50"
              >
                <div className="flex items-start justify-between">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#E3F2FD] rounded-2xl flex items-center justify-center text-2xl">
                    📍
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-[#0072FF] dark:bg-blue-950/60 dark:text-blue-300">
                    {totalCompletedStories}
                  </span>
                </div>
                <div className="mt-6 sm:mt-8 font-bold text-[15px] sm:text-[18px] leading-tight text-[#1A1D29] dark:text-white">
                  Journeys Completed
                </div>
                <div className="text-xs text-gray-400 mt-1 truncate">{completedSubtitle}</div>
              </div>

              <div
                onClick={() => openTool('journals')}
                className="col-span-2 sm:col-span-1 bg-white dark:bg-slate-900 rounded-[24px] border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:border-[#0072FF]/50"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-[#F3E8FF] rounded-2xl flex items-center justify-center text-2xl">
                  📖
                </div>
                <div className="mt-6 sm:mt-8 font-bold text-[15px] sm:text-[18px] leading-tight text-[#1A1D29] dark:text-white">
                  Digital Travel Journals
                </div>
                <div className="text-xs text-gray-400 mt-1">{totalCompletedStories} Stories · 30s Video</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {unlockedBadges.length > 0 && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[350] w-[92vw] max-w-sm bg-white dark:bg-slate-900 border border-blue-200 dark:border-slate-700 rounded-2xl p-4 shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-slate-800 flex items-center justify-center text-2xl shrink-0">
            {unlockedBadges[0].icon}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0072FF]">
              Badge Unlocked
            </div>
            <div className="text-sm font-bold text-[#1A1D29] dark:text-white truncate">
              {unlockedBadges.map(b => b.title).join(', ')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setUnlockedBadges([])}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white px-2 py-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {postPromptModal}
    </div>
  )
}

export { TripsScreen as TripsPage }
