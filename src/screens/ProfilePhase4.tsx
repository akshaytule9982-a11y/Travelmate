import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Award,
  BadgeCheck,
  Bell,
  Bookmark,
  CalendarRange,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Film,
  Globe2,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Lock,
  MapPin,
  MessageCircle,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Share2,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { CommentCardsPanel } from '../components/PostCommentsSheet'
import { useAuth } from '../hooks/useAuth'
import {
  fetchFollowLists,
  loadLocalFollowState,
  type FollowUserEntry,
} from '../lib/followList'
import { runWithMediaPermission } from '../lib/permissions'
import {
  FILTER_CSS,
  addPostComment,
  deleteFeedPost,
  deletePostComment,
  deleteReel,
  formatMusicClipLabel,
  formatRelativeTime,
  loadFeedPosts,
  loadReels,
  togglePostAllowComments,
  togglePostCommentLike,
  togglePostLike,
  toggleReelBookmark,
  type CreatedPost,
  type CreatedReel,
} from '../lib/createStore'
import { getAllSavedReels, loadRemoteReelsForViewer } from '../lib/reelsSync'
import {
  toggleRemoteSharedItemBookmark,
  type FirestoreSharedFeedDoc,
} from '../lib/sharedFeed'
import { musicPlayer, type PlaybackState } from '../lib/musicPlayer'
import {
  getProfileStats,
  checkAndUnlockBadges,
  groupTripsByYear,
  loadUserProfile,
  saveUserProfile,
  loadEarnedBadges,
  deleteUserTrip,
  type ProfileStats,
  type UserProfileData,
} from '../lib/profile'
import {
  buildWorldTourCountries,
  getCountryInfo,
  getVisitedStateOrCountry,
} from '../lib/countries'
import {
  DESTINATION_COVERS,
  PROFILE_BANNER_PRESETS,
  resolveTripCoverImage,
} from '../lib/destinationCovers'
import { SEED_BADGES, type BadgeRecord } from '../services/badges'
import { BLUEPRINT_LIMITS, auth } from '../lib/firebase'
import {
  DEFAULT_COVER_PHOTO,
  DEFAULT_PROFILE_AVATAR,
  compressImageToDataUri,
} from '../lib/profileMedia'
import { buildActivityNotifications, loadReadNotificationIds } from '../lib/notificationsFeed'
import { subscribeToTripNotifications, type TripBuddyInvite } from '../lib/tripBuddies'
import { syncFirestoreUserTripsIntoStorage } from '../lib/tripStorage'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'

const SAVED_TRIPS_KEY = 'travelmate_saved_trips_v1'
const PREF_UNIT_KEY = 'travelmate_pref_unit'

function getSavedTripsKey(userId?: string): string {
  return userId && userId !== 'guest' ? `${SAVED_TRIPS_KEY}_${userId}` : SAVED_TRIPS_KEY
}

function getProfileInitials(name?: string): string {
  const parts = String(name || 'T').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'T'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function loadSavedIds(userId?: string): Set<string> {
  try {
    const raw = localStorage.getItem(getSavedTripsKey(userId))
    const arr = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.map(String) : [])
  } catch {
    return new Set()
  }
}

function getMetricForBadge(stats: ProfileStats, badge: BadgeRecord): number {
  if (badge.threshold_type === 'trips_completed') return stats.completed
  if (badge.threshold_type === 'total_km') return stats.totalKm
  if (badge.threshold_type === 'countries') return stats.countries
  if (badge.threshold_type === 'cities') return stats.cities
  if (badge.threshold_type === 'mountain_trips') return stats.mountainTrips
  if (badge.threshold_type === 'temple_trips') return stats.templeTrips
  return 0
}

function formatDateRange(startRaw?: string, endRaw?: string, fallbackYear?: string): string {
  if (!startRaw) return fallbackYear || ''
  const start = new Date(startRaw)
  if (Number.isNaN(start.getTime())) return startRaw
  const startMonth = start.toLocaleDateString('en-US', { month: 'short' })
  const startDay = start.getDate()
  if (endRaw) {
    const end = new Date(endRaw)
    if (!Number.isNaN(end.getTime())) {
      const endMonth = end.toLocaleDateString('en-US', { month: 'short' })
      const endDay = end.getDate()
      if (startMonth === endMonth && start.getFullYear() === end.getFullYear()) {
        return `${startMonth} ${startDay}–${endDay}`
      }
      return `${startMonth} ${startDay} – ${endMonth} ${endDay}`
    }
  }
  return `${startMonth} ${startDay}`
}

function formatVisitedPlace(t: any): { flag: string; label: string; sublabel: string } {
  const visited = getVisitedStateOrCountry(t)
  return {
    flag: visited.flag,
    label: visited.title,
    sublabel: visited.subtitle !== visited.title ? `${visited.flag} ${visited.subtitle}` : visited.flag,
  }
}

async function readAndCompressImage(file: File, maxDimension: number, quality = 0.84): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file.')
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed to read image'))
    reader.readAsDataURL(file)
  })

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Invalid image'))
      el.src = rawDataUrl
    })

    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (!w || !h) return rawDataUrl

    const scale = Math.min(1, maxDimension / Math.max(w, h))
    const targetW = Math.max(1, Math.round(w * scale))
    const targetH = Math.max(1, Math.round(h * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) return rawDataUrl

    ctx.drawImage(img, 0, 0, targetW, targetH)
    const compressed = canvas.toDataURL('image/jpeg', quality)
    return compressed && compressed.length < rawDataUrl.length ? compressed : rawDataUrl
  } catch {
    return rawDataUrl
  }
}

export default function ProfilePhase4() {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, firebaseUser, signInWithGoogle, signingIn } = useAuth()
  const [profile, setProfile] = useState<UserProfileData | null>(null)
  const [stats, setStats] = useState<ProfileStats | null>(null)
  const [badges, setBadges] = useState<Array<BadgeRecord & { earned_at?: string }>>([])
  const [tab, setTab] = useState<'Completed' | 'Photos' | 'Reels' | 'Timeline' | 'Saved'>('Completed')
  const [savedFilter, setSavedFilter] = useState<'all' | 'reels' | 'trips'>('all')
  const [userPosts, setUserPosts] = useState<CreatedPost[]>([])
  const [userReels, setUserReels] = useState<CreatedReel[]>([])
  const [allLocalReels, setAllLocalReels] = useState<CreatedReel[]>(() => loadReels())
  const [remoteReelDocs, setRemoteReelDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const [savedTick, setSavedTick] = useState(0)
  const [selectedPhotoPost, setSelectedPhotoPost] = useState<CreatedPost | null>(null)
  const [selectedPhotoSlide, setSelectedPhotoSlide] = useState(0)
  const [profileCommentsExpanded, setProfileCommentsExpanded] = useState(true)
  const [followersList, setFollowersList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.id).followers
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.id).following
  )
  const [incomingInvites, setIncomingInvites] = useState<TripBuddyInvite[]>([])
  const [sentAcceptedInvites, setSentAcceptedInvites] = useState<TripBuddyInvite[]>([])
  const [notifReadIds, setNotifReadIds] = useState<Set<string>>(() =>
    loadReadNotificationIds(user?.uid || user?.id)
  )
  const [playback, setPlayback] = useState<PlaybackState>(() => musicPlayer.getState())
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [newBadge, setNewBadge] = useState<BadgeRecord | null>(null)
  const [selectedBadge, setSelectedBadge] = useState<BadgeRecord | null>(null)
  const [timelineYear, setTimelineYear] = useState<string | null>(null)
  const [showMilestones, setShowMilestones] = useState(false)
  const [showCountries, setShowCountries] = useState(false)
  const [actionSheetTrip, setActionSheetTrip] = useState<any | null>(null)
  const [confirmDeleteInSheet, setConfirmDeleteInSheet] = useState(false)
  const [deletingTrip, setDeletingTrip] = useState(false)
  const [photoPickerTarget, setPhotoPickerTarget] = useState<'avatar' | 'cover' | null>(null)
  const [photoSaveMode, setPhotoSaveMode] = useState<'immediate' | 'modal'>('immediate')
  const [toast, setToast] = useState<string | null>(null)
  const [savedIds, setSavedIds] = useState<Set<string>>(() => loadSavedIds(user?.id))
  const [avatarLoadError, setAvatarLoadError] = useState(false)
  const holdTimerRef = useRef<number | null>(null)
  const holdTriggeredRef = useRef(false)
  const pressStartRef = useRef<{ x: number; y: number } | null>(null)
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null)
  const coverFileInputRef = useRef<HTMLInputElement | null>(null)

  const [distanceUnit, setDistanceUnit] = useState<'km' | 'mi'>(() => {
    try {
      return localStorage.getItem(PREF_UNIT_KEY) === 'mi' ? 'mi' : 'km'
    } catch {
      return 'km'
    }
  })

  const [editForm, setEditForm] = useState({
    full_name: '',
    username: '',
    bio: '',
    location: '',
    avatar_url: '',
    cover_url: '',
    interestsText: '',
  })

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2600)
  }

  const formatDist = (km: number) => {
    const val = distanceUnit === 'mi' ? Math.round(km * 0.621371) : Math.round(km)
    return `${val.toLocaleString('en-IN')} ${distanceUnit}`
  }

  const matchesAuthor = (
    item: { isUserCreated?: boolean; authorId?: string; authorHandle?: string },
    prof: UserProfileData,
    authUid?: string
  ) => {
    const targetUid = authUid || (prof.id && prof.id !== 'guest' ? prof.id : '')
    if (targetUid) {
      if (item.authorId === targetUid) return true
      return false
    }
    if (item.authorId === 'guest' || item.authorId === 'local-user') return true
    const cleanHandle = prof.username ? `@${prof.username.replace(/^@/, '').toLowerCase()}` : ''
    if (cleanHandle && !item.authorId && item.authorHandle?.toLowerCase() === cleanHandle) return true
    return false
  }

  const profileRef = useRef<UserProfileData | null>(null)

  const syncUserMedia = (prof: UserProfileData | null, authUid?: string) => {
    if (!prof) {
      setUserPosts([])
      setUserReels([])
      setSelectedPhotoPost(null)
      return
    }
    const allPosts = loadFeedPosts()
    const allReels = loadReels()
    setAllLocalReels(allReels)
    const filteredPosts = allPosts.filter((p) => p.kind === 'photo' && matchesAuthor(p, prof, authUid))
    const filteredReels = allReels.filter((r) => matchesAuthor(r, prof, authUid))

    setUserPosts(filteredPosts)
    setUserReels(filteredReels)
    setSelectedPhotoPost((prev) =>
      prev ? filteredPosts.find((p) => p.id === prev.id) || null : null
    )
  }

  const load = async () => {
    const { userId, profile: prof } = await loadUserProfile(user || undefined)
    profileRef.current = prof
    setProfile(prof)
    setAvatarLoadError(false)
    setSavedIds(loadSavedIds(userId))
    setEditForm({
      full_name: prof.full_name,
      username: prof.username,
      bio: prof.bio,
      location: prof.location,
      avatar_url: prof.avatar_url,
      cover_url: prof.cover_url,
      interestsText: prof.interests.join(', '),
    })

    syncUserMedia(prof, user?.id)

    const s = await getProfileStats(userId)
    setStats(s)

    const followGraph = await fetchFollowLists(userId)
    setFollowersList(followGraph.followers)
    setFollowingList(followGraph.following)

    const unlocked = await checkAndUnlockBadges(userId, s)
    if (unlocked.length > 0) setNewBadge(unlocked[0])

    const earnedList = await loadEarnedBadges(userId)
    setBadges(earnedList)
  }

  useEffect(() => {
    const tabParam = searchParams.get('tab')?.toLowerCase()
    if (tabParam === 'completed' || tabParam === 'trips') {
      setTab('Completed')
    } else if (tabParam === 'photos') {
      setTab('Photos')
    } else if (tabParam === 'reels') {
      setTab('Reels')
    } else if (tabParam === 'timeline') {
      setTab('Timeline')
    } else if (tabParam === 'saved') {
      setTab('Saved')
    }
    if (searchParams.get('edit') === '1') {
      setEditing(true)
      const next = new URLSearchParams(searchParams)
      next.delete('edit')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  useEffect(() => {
    setSavedIds(loadSavedIds(user?.id))
    setNotifReadIds(loadReadNotificationIds(user?.uid || user?.id))
    if (isFirebaseAccountEligibleForFirestore(auth.currentUser)) {
      void syncFirestoreUserTripsIntoStorage(auth.currentUser!.uid)
    }
    load()
    const onUpdate = () => {
      load()
    }
    const onMediaUpdate = () => {
      syncUserMedia(profileRef.current, user?.id)
      setSavedTick((v) => v + 1)
    }
    let remoteActive = true
    if (user?.id) {
      loadRemoteReelsForViewer(user.id)
        .then((docs) => {
          if (remoteActive) setRemoteReelDocs(docs)
        })
        .catch(() => {})
    } else {
      setRemoteReelDocs([])
    }
    const onPrefsUpdate = () => {
      try {
        setDistanceUnit(localStorage.getItem(PREF_UNIT_KEY) === 'mi' ? 'mi' : 'km')
      } catch {}
    }
    const onFollowUpdate = () => {
      const next = loadLocalFollowState(profileRef.current?.id || user?.id)
      setFollowersList(next.followers)
      setFollowingList(next.following)
    }
    const onNotifUpdate = () => {
      setNotifReadIds(loadReadNotificationIds(user?.uid || user?.id))
    }
    const unsubAudio = musicPlayer.subscribe(setPlayback)
    const unsubInvites =
      isFirebaseAccountEligibleForFirestore(firebaseUser) && user?.uid
        ? subscribeToTripNotifications(user.uid, (incoming, accepted) => {
            setIncomingInvites(incoming)
            setSentAcceptedInvites(accepted)
          })
        : () => {}
    window.addEventListener('travelmate_profile_updated', onUpdate)
    window.addEventListener('travelmate_trips_updated', onUpdate)
    window.addEventListener('travelmate_badges_updated', onUpdate)
    window.addEventListener('travelmate_feed_updated', onMediaUpdate)
    window.addEventListener('travelmate_reels_updated', onMediaUpdate)
    window.addEventListener('travelmate_prefs_updated', onPrefsUpdate)
    window.addEventListener('travelmate_follow_updated', onFollowUpdate)
    window.addEventListener('travelmate_notifications_updated', onNotifUpdate)
    window.addEventListener('storage', onUpdate)
    window.addEventListener('storage', onPrefsUpdate)
    return () => {
      remoteActive = false
      window.removeEventListener('travelmate_profile_updated', onUpdate)
      window.removeEventListener('travelmate_trips_updated', onUpdate)
      window.removeEventListener('travelmate_badges_updated', onUpdate)
      window.removeEventListener('travelmate_feed_updated', onMediaUpdate)
      window.removeEventListener('travelmate_reels_updated', onMediaUpdate)
      window.removeEventListener('travelmate_prefs_updated', onPrefsUpdate)
      window.removeEventListener('travelmate_follow_updated', onFollowUpdate)
      window.removeEventListener('travelmate_notifications_updated', onNotifUpdate)
      window.removeEventListener('storage', onUpdate)
      window.removeEventListener('storage', onPrefsUpdate)
      unsubAudio()
      unsubInvites()
      musicPlayer.stop()
    }
  }, [user?.id, user?.uid, firebaseUser])

  const savedReelsList = useMemo(
    () => getAllSavedReels(allLocalReels, remoteReelDocs, user?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allLocalReels, remoteReelDocs, user?.id, savedTick]
  )

  const handleUnsaveReel = (reel: CreatedReel) => {
    if (allLocalReels.some((r) => r.id === reel.id)) {
      setAllLocalReels(toggleReelBookmark(reel.id))
    }
    if (reel.isRemoteShared) {
      toggleRemoteSharedItemBookmark(reel.id)
    }
    setSavedTick((v) => v + 1)
    showToast('Removed from Saved')
  }

  const saveProfile = async (updates: Partial<UserProfileData>, opts?: { keepModalOpen?: boolean; toastMsg?: string }) => {
    if (!profile) return
    setSaving(true)
    try {
      const updated = await saveUserProfile(profile.id, updates)
      setProfile(updated)
      setEditForm((f) => ({
        ...f,
        avatar_url: updated.avatar_url,
        cover_url: updated.cover_url,
        full_name: updated.full_name,
        username: updated.username,
        bio: updated.bio,
        location: updated.location,
        interestsText: updated.interests.join(', '),
      }))
      if (!opts?.keepModalOpen) {
        setEditing(false)
      }
      showToast(opts?.toastMsg || 'Profile saved')
    } finally {
      setSaving(false)
    }
  }

  const handlePhotoFileChange = async (target: 'avatar' | 'cover', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const compressed =
        target === 'avatar'
          ? await compressImageToDataUri(file, 360, BLUEPRINT_LIMITS.avatarDataMax, 0.78)
          : await compressImageToDataUri(file, 960, BLUEPRINT_LIMITS.coverDataMax, 0.76)
      if (photoSaveMode === 'modal' || editing) {
        setEditForm((f) => ({
          ...f,
          [target === 'avatar' ? 'avatar_url' : 'cover_url']: compressed,
        }))
        setPhotoPickerTarget(null)
        showToast(target === 'avatar' ? 'Profile photo ready — tap Save Changes' : 'Back photo ready — tap Save Changes')
      } else {
        setPhotoPickerTarget(null)
        await saveProfile(
          target === 'avatar' ? { avatar_url: compressed } : { cover_url: compressed },
          {
            keepModalOpen: true,
            toastMsg: target === 'avatar' ? 'Profile picture updated' : 'Back picture updated',
          }
        )
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not load that image. Please choose another photo.')
    }
  }

  const toggleSavedTrip = (tripId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const storageKey = getSavedTripsKey(profile?.id || user?.id)
    setSavedIds((prev) => {
      const next = new Set(prev)
      if (next.has(tripId)) {
        next.delete(tripId)
        showToast('Removed from Saved')
      } else {
        next.add(tripId)
        showToast('Saved to bookmarks')
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(next)))
      } catch {}
      return next
    })
  }

  const handleShareProfile = () => {
    if (!profile || !stats) return
    const text = `${profile.full_name} (@${profile.username}) on TravelMate — ${stats.countries} Countries · ${stats.cities} Cities · ${formatDist(stats.totalKm)} travelled`
    if (navigator.share) {
      navigator.share({ title: `${profile.full_name} · TravelMate`, text, url: window.location.href }).catch(() => {})
    } else {
      navigator.clipboard?.writeText(`${text}\n${window.location.href}`).catch(() => {})
      showToast('Profile link copied')
    }
  }

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearHoldTimer()
  }, [])

  const getHoldHandlers = (trip: any) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      if ((e.target as HTMLElement)?.closest('button')) return
      holdTriggeredRef.current = false
      pressStartRef.current = { x: e.clientX, y: e.clientY }
      clearHoldTimer()
      holdTimerRef.current = window.setTimeout(() => {
        holdTriggeredRef.current = true
        try {
          navigator.vibrate?.(15)
        } catch {}
        setConfirmDeleteInSheet(false)
        setActionSheetTrip(trip)
      }, 450)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pressStartRef.current) return
      const dx = Math.abs(e.clientX - pressStartRef.current.x)
      const dy = Math.abs(e.clientY - pressStartRef.current.y)
      if (dx > 8 || dy > 8) {
        clearHoldTimer()
      }
    },
    onPointerUp: () => {
      clearHoldTimer()
    },
    onPointerLeave: () => {
      clearHoldTimer()
    },
    onPointerCancel: () => {
      clearHoldTimer()
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      clearHoldTimer()
      holdTriggeredRef.current = true
      setConfirmDeleteInSheet(false)
      setActionSheetTrip(trip)
    },
    onClick: () => {
      if (holdTriggeredRef.current) {
        holdTriggeredRef.current = false
        return
      }
      openTrip(trip)
    },
  })

  const confirmDeleteTrip = async () => {
    if (!profile || !actionSheetTrip || deletingTrip) return
    setDeletingTrip(true)
    try {
      await deleteUserTrip(profile.id, actionSheetTrip)
      setActionSheetTrip(null)
      setConfirmDeleteInSheet(false)
      await load()
      showToast('Trip deleted')
    } finally {
      setDeletingTrip(false)
    }
  }

  const openTrip = (t: any) => {
    const id = String(t?.id || t?.destination || t?.title || 'trip').trim()
    nav(`/trip/${encodeURIComponent(id)}`, {
      state: { trip: t, fromProfile: true },
    })
  }

  if (!profile || !stats) {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex items-center justify-center p-6 text-center font-sans text-slate-500 dark:text-slate-400 text-sm">
        Loading profile...
      </div>
    )
  }

  const resolvedCover = profile.cover_url || DEFAULT_COVER_PHOTO
  const resolvedAvatar = !avatarLoadError ? profile.avatar_url : ''
  const completedTrips = stats.trips.filter((t: any) => t.status === 'Completed')
  const grouped = groupTripsByYear(completedTrips)
  const earnedCodes = new Set(badges.map((b) => b.code))
  const badgeMap = new Map(badges.map((b) => [b.code, b]))

  const worldCountries = buildWorldTourCountries(stats.visitedCountries || [])
  const visitedCountriesList = worldCountries.filter((c) => c.visited)

  const milestonesPct = Math.round((badges.length / Math.max(1, SEED_BADGES.length)) * 100)
  const countriesPct = Math.round((visitedCountriesList.length / Math.max(1, worldCountries.length)) * 100)

  const getMilestoneTask = (b: BadgeRecord) => {
    if (b.threshold_type === 'trips_completed') {
      return b.threshold_value === 1 ? 'Complete 1 trip' : `Complete ${b.threshold_value} trips`
    }
    if (b.threshold_type === 'cities') return `Visit ${b.threshold_value} cities`
    if (b.threshold_type === 'mountain_trips') return `Complete ${b.threshold_value} mountain trips`
    if (b.threshold_type === 'total_km') return `Travel ${formatDist(b.threshold_value)}`
    if (b.threshold_type === 'countries') return `Visit ${b.threshold_value} countries`
    if (b.threshold_type === 'temple_trips') return `Visit ${b.threshold_value} temples`
    return b.description
  }

  const savedTripsList = completedTrips.filter((t: any) =>
    Boolean(t.is_saved || savedIds.has(String(t.id)))
  )

  const unreadNotifsCount = buildActivityNotifications({
    viewerUid: user?.uid || user?.id || profile.id,
    viewerHandle: profile.username,
    incomingInvites,
    sentAccepted: sentAcceptedInvites,
    readIds: notifReadIds,
    followers: followersList,
  }).filter((item) => !item.isRead).length

  return (
    <div className="min-h-screen bg-slate-50 sm:bg-[#F4F7FB] dark:bg-slate-950 pb-28 font-sans text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[1250] bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium px-4 py-2 rounded-full shadow-lg">
          {toast}
        </div>
      )}

      {/* Badge Unlock Celebration */}
      {newBadge && (
        <div
          className="fixed inset-0 z-[1200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setNewBadge(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl p-7 text-center max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-950/60 mx-auto flex items-center justify-center text-4xl">
              {newBadge.icon}
            </div>
            <p className="text-xs font-semibold text-[#0072FF] mt-3">Milestone Unlocked</p>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">{newBadge.title}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{newBadge.description}</p>
            <button
              type="button"
              onClick={() => setNewBadge(null)}
              className="mt-5 w-full min-h-[44px] bg-slate-900 dark:bg-[#0072FF] hover:bg-slate-800 text-white rounded-xl font-semibold text-sm cursor-pointer transition-colors"
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {/* Badge Detail Inspector Modal */}
      {selectedBadge && (
        <div
          className="fixed inset-0 z-[1150] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedBadge(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-6 space-y-4 shadow-2xl border-t sm:border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center text-3xl ${
                    earnedCodes.has(selectedBadge.code)
                      ? 'bg-sky-50 dark:bg-sky-950/60'
                      : 'bg-slate-100 dark:bg-slate-800 grayscale'
                  }`}
                >
                  {selectedBadge.icon}
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    {selectedBadge.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedBadge.description}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBadge(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close badge details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const current = getMetricForBadge(stats, selectedBadge)
              const target = Math.max(1, selectedBadge.threshold_value)
              const pct = Math.min(100, Math.round((current / target) * 100))
              const unlocked = earnedCodes.has(selectedBadge.code)
              const earnedObj = badgeMap.get(selectedBadge.code)
              const earnedDate = earnedObj?.earned_at
                ? new Date(earnedObj.earned_at).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : null
              return (
                <div className="space-y-2 pt-1">
                  <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                    <span>
                      {selectedBadge.threshold_type === 'total_km'
                        ? formatDist(Math.min(current, target))
                        : Math.min(current, target)}{' '}
                      / {selectedBadge.threshold_type === 'total_km' ? formatDist(target) : target}
                    </span>
                    <span className={unlocked ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-[#0072FF]'}>
                      {unlocked ? (earnedDate ? `Unlocked · ${earnedDate}` : 'Unlocked') : `${pct}%`}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${unlocked ? 'bg-emerald-500' : 'bg-[#0072FF]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* TOP BAR */}
      <header className="sticky top-0 z-30 h-[56px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800">
        <div className="max-w-4xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-[17px] tracking-tight text-slate-900 dark:text-white truncate">
              @{profile.username}
            </span>
            {user?.emailVerified && <BadgeCheck className="w-4 h-4 text-[#0072FF] shrink-0" />}
          </div>

          <div className="flex items-center gap-1 -mr-2">
            <button
              type="button"
              onClick={() => nav('/notifications', { state: { from: '/profile' } })}
              className="relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FF3040] text-white text-[10px] font-bold flex items-center justify-center leading-none border-2 border-white dark:border-slate-900 tabular-nums">
                  {unreadNotifsCount > 99 ? '99+' : unreadNotifsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => nav('/settings')}
              className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN PROFILE CARD */}
      <main className="max-w-4xl mx-auto sm:px-4 sm:pt-5 space-y-4">
        {!user && (
          <div className="mx-4 sm:mx-0 mt-3 sm:mt-0 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-2xs">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Sync your TravelMate account
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Sign in with Google to save your profile across sessions
              </div>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => {
                void signInWithGoogle()
              }}
              className="px-4 h-10 rounded-xl bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
            >
              {signingIn ? 'Signing in...' : 'Sign In'}
            </button>
          </div>
        )}
        <div className="bg-white dark:bg-slate-900 sm:rounded-3xl sm:border sm:border-slate-200/80 dark:border-slate-800 sm:shadow-sm overflow-hidden">
          {/* Atmospheric Scenic Cover Banner */}
          <div className="relative h-40 sm:h-52 w-full bg-gradient-to-br from-slate-800 via-sky-900 to-slate-900 overflow-hidden">
            <img
              src={resolvedCover}
              alt="Scenic travel cover"
              referrerPolicy="no-referrer"
              onError={(e) => {
                ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent pointer-events-none" />
            <button
              type="button"
              onClick={() => {
                setPhotoSaveMode('immediate')
                setPhotoPickerTarget('cover')
              }}
              className="absolute top-3 right-3 h-9 px-3 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              aria-label="Change back picture"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Change cover</span>
            </button>
          </div>

          {/* Hidden File Inputs for Profile & Back Picture Upload */}
          <input
            ref={avatarFileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => handlePhotoFileChange('avatar', e)}
            className="hidden"
          />
          <input
            ref={coverFileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => handlePhotoFileChange('cover', e)}
            className="hidden"
          />

          {/* Instagram-Style Header: Avatar + Inline Stats */}
          <div className="px-4 sm:px-6 pb-5">
            <div className="flex items-end sm:items-center justify-between gap-4 -mt-12 sm:-mt-14 relative z-10">
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoSaveMode('immediate')
                    setPhotoPickerTarget('avatar')
                  }}
                  className="block rounded-full p-[3px] bg-gradient-to-tr from-[#0072FF] via-[#00C6FF] to-sky-300 shadow-lg shadow-[#0072FF]/20 cursor-pointer focus:outline-none"
                  aria-label="Change profile picture"
                >
                  <div className="p-[2.5px] rounded-full bg-white dark:bg-slate-900">
                    <img
                      src={resolvedAvatar || DEFAULT_PROFILE_AVATAR}
                      alt={profile.full_name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (resolvedAvatar) setAvatarLoadError(true)
                        e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                      }}
                      className="w-[88px] h-[88px] sm:w-[104px] sm:h-[104px] rounded-full object-cover bg-slate-100 dark:bg-slate-800"
                    />
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoSaveMode('immediate')
                    setPhotoPickerTarget('avatar')
                  }}
                  className="absolute bottom-0.5 right-0.5 w-8 h-8 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  aria-label="Edit profile photo"
                  title="Change profile photo"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Instagram-Style Core Stats: Trips · Followers · Following */}
              <div className="flex-1 grid grid-cols-3 gap-2 sm:gap-4 pt-13 sm:pt-15 text-center">
                <div className="py-1">
                  <div className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
                    {stats.completed}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Trips
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => nav('/profile/connections/followers')}
                  className="py-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
                    {followersList.length}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Followers
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => nav('/profile/connections/following')}
                  className="py-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-tight">
                    {followingList.length}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Following
                  </div>
                </button>
              </div>
            </div>

            {/* Name, Location, Bio & Flag-Only Strip */}
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {profile.full_name}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                {profile.location && (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#0072FF]" />
                      <span>{profile.location}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="tabular-nums">{stats.totalDays} days on the road</span>
                {stats.upcoming > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-[#0072FF] font-medium">
                      {stats.upcoming} upcoming
                    </span>
                  </>
                )}
              </div>

              {profile.bio && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed pt-0.5">
                  {profile.bio}
                </p>
              )}

              {profile.interests.length > 0 && (
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {profile.interests.join(' · ')}
                </p>
              )}

              {visitedCountriesList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="Visited country flags">
                  {visitedCountriesList.map((c) => (
                    <span
                      key={c.code}
                      title={c.name}
                      aria-label={c.name}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/60 dark:border-slate-700/70 text-lg leading-none shadow-2xs"
                    >
                      {c.flag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Clean Travel Telemetry Row */}
            <div className="mt-4 py-2.5 border-y border-slate-100 dark:border-slate-800 grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800 text-center">
              <div>
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {stats.countries}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Countries
                </div>
              </div>
              <div>
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {stats.cities}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cities
                </div>
              </div>
              <div>
                <div className="text-sm sm:text-base font-bold text-[#0072FF] tabular-nums truncate px-1">
                  {(distanceUnit === 'mi'
                    ? Math.round(stats.totalKm * 0.621371)
                    : stats.totalKm
                  ).toLocaleString('en-IN')}{' '}
                  {distanceUnit}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Distance
                </div>
              </div>
            </div>

            {/* Streamlined Action Bar */}
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex-1 h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#0072FF] to-[#0099FF] hover:opacity-95 active:scale-[0.99] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm shadow-[#0072FF]/20 transition-all cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
              <button
                type="button"
                onClick={() => nav('/profile/connections/discover')}
                className="shrink-0 h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-[#0072FF]" />
                <span>Find People</span>
              </button>
              <button
                type="button"
                onClick={handleShareProfile}
                className="shrink-0 h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                aria-label="Share Profile"
                title="Share Profile"
              >
                <Share2 className="w-3.5 h-3.5 text-[#0072FF]" />
                <span>Share</span>
              </button>
            </div>

            {/* Collapsible Sections: Milestones & Countries (Hidden until clicked) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
              {/* SECTION 1: Milestones Toggle */}
              <div className={showMilestones ? 'sm:col-span-2' : ''}>
                <button
                  type="button"
                  onClick={() => setShowMilestones((v) => !v)}
                  className="w-full min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  aria-expanded={showMilestones}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-sky-100/80 dark:bg-sky-950/70 text-[#0072FF] flex items-center justify-center shrink-0">
                      <Award className="w-4 h-4" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        Milestones
                      </div>
                      <div className="w-24 h-1 rounded-full bg-slate-200 dark:bg-slate-700 mt-1 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0072FF]"
                          style={{ width: `${milestonesPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                    <span>
                      {badges.length}/{SEED_BADGES.length}
                    </span>
                    {showMilestones ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </span>
                </button>

                {showMilestones && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                    {SEED_BADGES.map((b) => {
                      const unlocked = earnedCodes.has(b.code)
                      const current = getMetricForBadge(stats, b)
                      const target = Math.max(1, b.threshold_value)
                      const pct = Math.min(100, Math.round((current / target) * 100))
                      const progressLabel =
                        b.threshold_type === 'total_km'
                          ? `${formatDist(Math.min(current, target))} / ${formatDist(target)}`
                          : `${Math.min(current, target)} / ${target}`

                      return (
                        <button
                          key={b.code}
                          type="button"
                          onClick={() => setSelectedBadge(b)}
                          className={`w-full p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                            unlocked
                              ? 'bg-sky-50/50 dark:bg-sky-950/20 border-sky-200/80 dark:border-sky-900/60 hover:border-sky-300 dark:hover:border-sky-800'
                              : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl shrink-0 ${
                              unlocked
                                ? 'bg-white dark:bg-slate-900 shadow-2xs border border-sky-100 dark:border-sky-900/50'
                                : 'bg-slate-100 dark:bg-slate-800 grayscale opacity-70'
                            }`}
                          >
                            {b.icon}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {b.title}
                              </span>
                              {unlocked ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              ) : (
                                <span className="text-[11px] font-semibold text-[#0072FF] tabular-nums shrink-0">
                                  {pct}%
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {getMilestoneTask(b)}
                            </div>

                            <div className="flex items-center gap-2 mt-1.5">
                              <div className="flex-1 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    unlocked ? 'bg-emerald-500' : 'bg-[#0072FF]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                {progressLabel}
                              </span>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* SECTION 2: Countries Toggle */}
              <div className={showCountries ? 'sm:col-span-2' : ''}>
                <button
                  type="button"
                  onClick={() => setShowCountries((v) => !v)}
                  className="w-full min-h-[52px] px-3.5 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  aria-expanded={showCountries}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Globe2 className="w-4 h-4" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        Countries
                      </div>
                      <div className="w-24 h-1 rounded-full bg-slate-200 dark:bg-slate-700 mt-1 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${countriesPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                    <span>
                      {visitedCountriesList.length}/{worldCountries.length}
                    </span>
                    {showCountries ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </span>
                </button>

                {showCountries && (
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 mt-3">
                    {worldCountries.map((country) => {
                      const matchedTrip = stats.trips.find(
                        (t: any) =>
                          t.status === 'Completed' &&
                          getCountryInfo(t.country).name.toLowerCase() === country.name.toLowerCase()
                      )
                      return (
                        <button
                          key={country.name}
                          type="button"
                          onClick={() => {
                            if (country.visited && matchedTrip) {
                              openTrip(matchedTrip)
                            }
                          }}
                          disabled={!country.visited}
                          className={`relative rounded-2xl p-2.5 border text-center transition-all flex flex-col items-center justify-center gap-1 min-h-[74px] ${
                            country.visited
                              ? 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-[#0072FF]/60 shadow-2xs cursor-pointer'
                              : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/60 dark:border-slate-800/80 opacity-55 cursor-default'
                          }`}
                        >
                          {!country.visited && (
                            <Lock className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500 absolute top-2 right-2" />
                          )}
                          <span
                            className={`text-2xl leading-none ${
                              country.visited ? '' : 'grayscale opacity-70'
                            }`}
                          >
                            {country.flag}
                          </span>
                          <span
                            className={`text-[11px] font-semibold leading-tight line-clamp-1 max-w-full ${
                              country.visited
                                ? 'text-slate-900 dark:text-white'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {country.name}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 5-Tab Switcher (Completed | Photos | Reels | Timeline | Saved) */}
          <div className="border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 bg-white dark:bg-slate-900">
            {[
              { id: 'Completed' as const, label: 'Completed', count: completedTrips.length, Icon: CheckCircle2 },
              { id: 'Photos' as const, label: 'Photos', count: userPosts.length, Icon: ImageIcon },
              { id: 'Reels' as const, label: 'Reels', count: userReels.length, Icon: Film },
              { id: 'Timeline' as const, label: 'Timeline', count: null, Icon: CalendarRange },
              { id: 'Saved' as const, label: 'Saved', count: savedTripsList.length + savedReelsList.length, Icon: Bookmark },
            ].map(({ id, label, count, Icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`min-h-[52px] px-1 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[11px] sm:text-xs font-semibold relative transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="inline-flex items-center gap-1">
                    <span>{label}</span>
                    {typeof count === 'number' && count > 0 && (
                      <span className={`text-[10px] font-bold tabular-nums ${active ? 'text-[#0072FF]' : 'opacity-70'}`}>
                        {count}
                      </span>
                    )}
                  </span>
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0072FF] dark:bg-[#00C6FF]" />
                  )}
                </button>
              )
            })}
          </div>

          {/* TAB 1: Trips Completed (Strictly completed trips only) */}
          {tab === 'Completed' && (
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Trips Completed ({completedTrips.length})
                </h3>
                <button
                  type="button"
                  onClick={() => nav('/trips')}
                  className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>

              {completedTrips.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/25">
                  <CheckCircle2 className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    No completed trips yet
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 max-w-xs mx-auto">
                    Finish a journey in the Trips section and it will appear here in Trips Completed.
                  </p>
                  <button
                    type="button"
                    onClick={() => nav('/trips')}
                    className="mt-1 px-4 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                  >
                    Explore Trips
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                  {completedTrips.slice(0, 18).map((t: any, idx: number) => {
                    const tripId = String(t.id || idx)
                    const isSaved = Boolean(t.is_saved || savedIds.has(tripId))
                    const coverSrc = resolveTripCoverImage(t)
                    const visitedPlace = formatVisitedPlace(t)
                    return (
                      <div
                        key={tripId}
                        {...getHoldHandlers(t)}
                        className="relative aspect-[4/4.4] sm:aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-slate-700 to-slate-900 cursor-pointer group shadow-xs select-none active:scale-[0.98] transition-transform duration-150"
                      >
                        <img
                          src={coverSrc}
                          alt={visitedPlace.label}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/15 pointer-events-none" />
                        <button
                          type="button"
                          onClick={(e) => toggleSavedTrip(tripId, e)}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/45 backdrop-blur-xs text-white flex items-center justify-center hover:bg-black/70 transition-colors cursor-pointer"
                          aria-label={isSaved ? 'Remove bookmark' : 'Save trip'}
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${isSaved ? 'fill-white text-white' : 'text-white'}`}
                          />
                        </button>
                        <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 pointer-events-none">
                          <div className="text-white text-sm sm:text-base font-bold leading-snug line-clamp-1">
                            {visitedPlace.flag} {visitedPlace.label}
                          </div>
                          <div className="text-[11px] text-white/80 tabular-nums truncate mt-0.5">
                            {visitedPlace.sublabel !== visitedPlace.flag ? `${visitedPlace.sublabel.replace(visitedPlace.flag, '').trim()} · ` : ''}
                            {formatDist(t.total_distance_km || 0)}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: User Posted Photos Section */}
          {tab === 'Photos' && (
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Posted Photos ({userPosts.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Your photo moments shared from Create or completed journeys
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => nav('/create/post')}
                  className="min-h-[36px] px-3 rounded-xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Post Photo</span>
                </button>
              </div>

              {userPosts.length === 0 ? (
                <div className="py-12 text-center space-y-2.5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/25">
                  <ImageIcon className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No photo posts yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                    Share a photo story in Create and it will appear right here in your Photos section.
                  </p>
                  <button
                    type="button"
                    onClick={() => nav('/create/post')}
                    className="mt-1 px-4 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create Photo Post
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                  {userPosts.map((post) => {
                    const cover = post.photos?.[0] || DESTINATION_COVERS.defaultMountain
                    return (
                      <div
                        key={post.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedPhotoSlide(0)
                          setSelectedPhotoPost(post)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelectedPhotoSlide(0)
                            setSelectedPhotoPost(post)
                          }
                        }}
                        className="relative aspect-[4/4.6] sm:aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group shadow-xs"
                      >
                        <img
                          src={cover}
                          alt={post.location || 'Posted photo'}
                          style={{ filter: FILTER_CSS[post.filter || 'original']?.css || 'none' }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent pointer-events-none" />

                        {post.photos && post.photos.length > 1 && (
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-bold inline-flex items-center gap-1">
                            <Layers className="w-3 h-3" />
                            <span>{post.photos.length}</span>
                          </span>
                        )}

                        {post.stickerOverlay && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-black/55 text-white text-[10px] font-semibold max-w-[70%] truncate">
                            {post.stickerOverlay}
                          </span>
                        )}

                        <div className="absolute inset-x-0 bottom-0 p-2.5 text-white pointer-events-none">
                          <div className="text-xs font-bold truncate flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#00C6FF] shrink-0" />
                            <span className="truncate">{post.location}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-white/80 mt-0.5 tabular-nums">
                            <span className="truncate">{formatRelativeTime(post.createdAt)}</span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <Heart className={`w-3 h-3 ${post.likedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
                              <span>{post.likesCount}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: User Posted Reels Section */}
          {tab === 'Reels' && (
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Posted Reels ({userReels.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Your video and photo reels shared to TravelMate Reels
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => nav('/create?tab=reel')}
                  className="min-h-[36px] px-3 rounded-xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Post Reel</span>
                </button>
              </div>

              {userReels.length === 0 ? (
                <div className="py-12 text-center space-y-2.5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/25">
                  <Film className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No reels posted yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                    Publish a travel reel from Create and it will show up in this dedicated Reels section.
                  </p>
                  <button
                    type="button"
                    onClick={() => nav('/create?tab=reel')}
                    className="mt-1 px-4 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create a Reel
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                  {userReels.map((reel) => {
                    const poster = reel.coverFrame || reel.frames?.[0] || DESTINATION_COVERS.defaultMountain
                    const reelLabel = reel.caption || reel.title || reel.location || `@${reel.authorHandle.replace(/^@+/, '')}`
                    return (
                      <div
                        key={reel.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => nav(`/reels/${encodeURIComponent(reel.id)}`)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            nav(`/reels/${encodeURIComponent(reel.id)}`)
                          }
                        }}
                        className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 cursor-pointer group shadow-xs"
                      >
                        <img
                          src={poster}
                          alt={reelLabel}
                          style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/25 pointer-events-none" />

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            deleteReel(reel.id)
                            syncUserMedia(profile, user?.id)
                            showToast('Reel deleted')
                          }}
                          aria-label="Delete reel"
                          className="absolute top-2 left-2 w-7 h-7 rounded-full bg-black/55 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                          <Play className="w-2.5 h-2.5 fill-white" />
                          <span>{reel.durationSec}s</span>
                        </span>

                        <div className="absolute inset-x-0 bottom-0 p-2.5 text-white pointer-events-none">
                          <div className="font-bold text-xs sm:text-sm leading-snug line-clamp-1">
                            {reelLabel}
                          </div>
                          {reel.location && (
                            <div className="text-[10px] text-white/80 truncate mt-0.5 flex items-center gap-1">
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{reel.location}</span>
                            </div>
                          )}
                          <div className="flex items-center justify-end text-[10px] text-white/75 mt-1 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Heart className={`w-3 h-3 ${reel.likedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
                              <span>{reel.likesCount}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Chronological Travel Timeline */}
          {tab === 'Timeline' && (
            <div className="p-4 sm:p-6 space-y-5 bg-white dark:bg-slate-900">
              {/* Year Filter Controls */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setTimelineYear(null)}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer shrink-0 transition-colors whitespace-nowrap ${
                    !timelineYear
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  All Years ({completedTrips.length})
                </button>
                {grouped.map(([year, list]) => (
                  <button
                    key={year}
                    type="button"
                    onClick={() => setTimelineYear(year)}
                    className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer shrink-0 transition-colors tabular-nums whitespace-nowrap ${
                      timelineYear === year
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {year} · {list.length}
                  </button>
                ))}
              </div>

              {/* Chronological Completed Journeys Only (Ongoing trips stay in Ongoing tab) */}
              {grouped.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Completed journeys will appear here chronologically.
                </div>
              ) : (
                <div className="space-y-7">
                  {grouped
                    .filter(([y]) => !timelineYear || y === timelineYear)
                    .map(([year, yearTrips]) => {
                      const yearKm = yearTrips.reduce((sum, item) => sum + (item.total_distance_km || 0), 0)
                      return (
                        <div key={year} className="space-y-3">
                          <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                            <span className="tabular-nums text-slate-900 dark:text-white font-extrabold text-lg tracking-tight">
                              {year}
                            </span>
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {yearTrips.length} {yearTrips.length === 1 ? 'journey' : 'journeys'} · {formatDist(yearKm)}
                            </span>
                          </div>

                          <div className="relative pl-5 sm:pl-6 space-y-3.5">
                            {/* Vertical timeline thread */}
                            <div
                              aria-hidden="true"
                              className="absolute left-[7px] sm:left-[9px] top-3 bottom-3 w-[2px] bg-gradient-to-b from-[#0072FF] via-sky-300/70 to-slate-200 dark:via-sky-800 dark:to-slate-800 rounded-full"
                            />

                            {yearTrips.map((t: any, idx: number) => {
                              const coverSrc = resolveTripCoverImage(t)
                              const visitedPlace = formatVisitedPlace(t)
                              const dateLabel = formatDateRange(t.start_date, t.end_date, year)
                              return (
                                <div key={t.id || `${year}-${idx}`} className="relative">
                                  {/* Timeline node */}
                                  <span
                                    aria-hidden="true"
                                    className={`absolute -left-5 sm:-left-6 top-6 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 shadow-xs ${
                                      idx === 0 && year === grouped[0]?.[0]
                                        ? 'bg-[#0072FF] ring-4 ring-sky-100 dark:ring-sky-950'
                                        : 'bg-sky-400 dark:bg-sky-500'
                                    }`}
                                  />

                                  <div
                                    {...getHoldHandlers(t)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault()
                                        openTrip(t)
                                      }
                                    }}
                                    className="w-full p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/35 hover:bg-white dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-xs flex items-center gap-3.5 text-left transition-all cursor-pointer group select-none active:scale-[0.99]"
                                  >
                                    <img
                                      src={coverSrc}
                                      alt={visitedPlace.label}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
                                      }}
                                      className="w-20 h-20 sm:w-24 sm:h-20 rounded-xl object-cover shrink-0 bg-slate-100 dark:bg-slate-800 group-hover:scale-[1.03] transition-transform duration-200 pointer-events-none"
                                    />

                                    <div className="flex-1 min-w-0 pointer-events-none">
                                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0072FF] tabular-nums">
                                        <span>{dateLabel}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{t.duration_days || 1} days</span>
                                      </div>

                                      <div className="font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate mt-0.5">
                                        {visitedPlace.flag} {visitedPlace.label}
                                      </div>

                                      <div className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate mt-1 tabular-nums">
                                        {visitedPlace.sublabel !== visitedPlace.flag ? `${visitedPlace.sublabel.replace(visitedPlace.flag, '').trim()} · ` : ''}
                                        {formatDist(t.total_distance_km || 0)}
                                      </div>
                                    </div>

                                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: Saved Reels & Trips Grid */}
          {tab === 'Saved' && (
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 space-y-4">
              <div className="flex items-center gap-2">
                {([
                  { id: 'all' as const, label: 'All', count: savedReelsList.length + savedTripsList.length },
                  { id: 'reels' as const, label: 'Reels', count: savedReelsList.length },
                  { id: 'trips' as const, label: 'Trips', count: savedTripsList.length },
                ]).map((f) => {
                  const isActive = savedFilter === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSavedFilter(f.id)}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span>{f.label}</span>
                      <span className="tabular-nums opacity-75">{f.count}</span>
                    </button>
                  )
                })}
              </div>

              {((savedFilter === 'all' && savedReelsList.length === 0 && savedTripsList.length === 0) ||
                (savedFilter === 'reels' && savedReelsList.length === 0) ||
                (savedFilter === 'trips' && savedTripsList.length === 0)) ? (
                <div className="py-14 text-center space-y-2.5">
                  <Bookmark className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    {savedFilter === 'reels'
                      ? 'No saved reels yet'
                      : savedFilter === 'trips'
                        ? 'No saved trips yet'
                        : 'Nothing saved yet'}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 max-w-xs mx-auto">
                    {savedFilter === 'trips'
                      ? 'Tap the bookmark icon on any trip in your Trips grid to save it here.'
                      : 'Tap Save on any reel or trip to keep it here in your Profile.'}
                  </p>
                  {savedFilter !== 'trips' && (
                    <button
                      type="button"
                      onClick={() => nav('/reels')}
                      className="mt-1 px-4 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                    >
                      Browse Reels
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  {(savedFilter === 'all' || savedFilter === 'reels') && savedReelsList.length > 0 && (
                    <div className="space-y-2">
                      {savedFilter === 'all' && savedTripsList.length > 0 && (
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Saved Reels ({savedReelsList.length})
                        </h4>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                        {savedReelsList.map((reel) => {
                          const thumb = reel.coverFrame || reel.frames?.[0] || DESTINATION_COVERS.defaultMountain
                          const isVideo = reel.mediaType === 'video' && /^https?:\/\//i.test(thumb)
                          const cardLabel =
                            reel.caption || reel.title || reel.location || `@${reel.authorHandle.replace(/^@+/, '')}`
                          return (
                            <div
                              key={reel.id}
                              className="group relative aspect-[9/14] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200/60 dark:border-slate-800 shadow-xs"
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
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                )}
                                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                                <div className="absolute top-2 left-2 w-7 h-7 rounded-full bg-black/45 backdrop-blur-xs text-white flex items-center justify-center">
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
                                aria-label="Remove saved reel"
                                title="Remove from Saved"
                                className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer z-10"
                              >
                                <Bookmark className="w-3.5 h-3.5 fill-white text-white" />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {(savedFilter === 'all' || savedFilter === 'trips') && savedTripsList.length > 0 && (
                    <div className="space-y-2">
                      {savedFilter === 'all' && savedReelsList.length > 0 && (
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Saved Trips ({savedTripsList.length})
                        </h4>
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                        {savedTripsList.map((t: any, idx: number) => {
                          const tripId = String(t.id || idx)
                          const coverSrc = resolveTripCoverImage(t)
                          const visitedPlace = formatVisitedPlace(t)
                          return (
                            <div
                              key={tripId}
                              {...getHoldHandlers(t)}
                              className="relative aspect-[4/4.4] sm:aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group shadow-xs select-none active:scale-[0.98] transition-transform duration-150"
                            >
                              <img
                                src={coverSrc}
                                alt={visitedPlace.label}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
                                }}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent pointer-events-none" />
                              {t.status !== 'Completed' && (
                                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#0072FF]/90 text-white text-[10px] font-bold pointer-events-none">
                                  {t.status || 'Ongoing'}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => toggleSavedTrip(tripId, e)}
                                className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                                aria-label="Remove saved trip"
                              >
                                <Bookmark className="w-3.5 h-3.5 fill-white text-white" />
                              </button>
                              <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 pointer-events-none">
                                <div className="text-white text-sm sm:text-base font-bold truncate">
                                  {visitedPlace.flag} {visitedPlace.label}
                                </div>
                                <div className="text-[11px] text-white/80 tabular-nums truncate mt-0.5">
                                  {visitedPlace.sublabel !== visitedPlace.flag ? `${visitedPlace.sublabel.replace(visitedPlace.flag, '').trim()} · ` : ''}
                                  {formatDist(t.total_distance_km || 0)}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* EDIT PROFILE MODAL */}
      {editing && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[1150] flex items-end md:items-center justify-center"
          onClick={() => setEditing(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-3.5 shadow-2xl max-h-[90vh] overflow-y-auto border-t md:border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto md:hidden" />
            <div className="flex justify-between items-center">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Edit Profile</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-w-[40px] min-h-[40px] rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Close edit profile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Profile Picture Uploader */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  Profile Picture
                </label>
                <div className="flex items-center gap-3">
                  {editForm.avatar_url ? (
                    <img
                      src={editForm.avatar_url}
                      alt="Profile preview"
                      referrerPolicy="no-referrer"
                      onError={() => setEditForm((f) => ({ ...f, avatar_url: '' }))}
                      className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#0072FF] to-[#00C6FF] text-white font-bold text-lg flex items-center justify-center shrink-0">
                      {getProfileInitials(editForm.full_name || profile.full_name)}
                    </div>
                  )}
                  <div className="flex-1 min-w-0 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        runWithMediaPermission(() => {
                          setPhotoSaveMode('modal')
                          avatarFileInputRef.current?.click()
                        }, 'Allow TravelMate to access your photos to update your profile picture.')
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </button>
                    {editForm.avatar_url && (
                      <button
                        type="button"
                        onClick={() => setEditForm((f) => ({ ...f, avatar_url: '' }))}
                        className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>
                {!editForm.avatar_url.startsWith('data:') && (
                  <input
                    value={editForm.avatar_url}
                    onChange={(e) => setEditForm((f) => ({ ...f, avatar_url: e.target.value }))}
                    placeholder="Or paste custom photo URL (optional)"
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs outline-none focus:border-[#0072FF]"
                  />
                )}
              </div>

              {/* Back Picture / Cover Banner Uploader & Presets */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Back Picture
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        runWithMediaPermission(() => {
                          setPhotoSaveMode('modal')
                          coverFileInputRef.current?.click()
                        }, 'Allow TravelMate to access your photos to update your profile cover.')
                      }
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#0072FF] hover:bg-[#0060D6] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload Back Photo</span>
                    </button>
                    {editForm.cover_url && (
                      <button
                        type="button"
                        onClick={() => setEditForm((f) => ({ ...f, cover_url: '' }))}
                        className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative h-20 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <img
                    src={editForm.cover_url || DEFAULT_COVER_PHOTO}
                    alt="Back picture preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      ;(e.currentTarget as HTMLImageElement).src = DEFAULT_COVER_PHOTO
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {PROFILE_BANNER_PRESETS.map((preset) => {
                    const selected = Boolean(editForm.cover_url) && editForm.cover_url === preset.url
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setEditForm((f) => ({ ...f, cover_url: preset.url }))}
                        className={`relative h-12 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                          selected
                            ? 'border-[#0072FF] ring-2 ring-[#0072FF]/25'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                        title={preset.label}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-black/55 text-[9px] text-white font-medium px-1 py-0.5 truncate">
                          {preset.label}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {!editForm.cover_url.startsWith('data:') && (
                  <input
                    value={editForm.cover_url}
                    onChange={(e) => setEditForm((f) => ({ ...f, cover_url: e.target.value }))}
                    placeholder="Or paste custom back picture URL (optional)"
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs outline-none focus:border-[#0072FF]"
                  />
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                  Full Name
                </label>
                <input
                  value={editForm.full_name}
                  onChange={(e) => setEditForm((f) => ({ ...f, full_name: e.target.value }))}
                  placeholder="Full Name"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm outline-none focus:border-[#0072FF]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                  Username
                </label>
                <input
                  value={editForm.username}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''),
                    }))
                  }
                  placeholder="username"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm outline-none focus:border-[#0072FF]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                  Bio
                </label>
                <textarea
                  rows={2}
                  value={editForm.bio}
                  onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
                  placeholder="Tell travelers about your style..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm outline-none focus:border-[#0072FF] resize-none"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                  Location
                </label>
                <input
                  value={editForm.location}
                  onChange={(e) => setEditForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="City, Country"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm outline-none focus:border-[#0072FF]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-1">
                  Interests (comma-separated)
                </label>
                <input
                  value={editForm.interestsText}
                  onChange={(e) => setEditForm((f) => ({ ...f, interestsText: e.target.value }))}
                  placeholder="Mountains, Temples, Food"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm outline-none focus:border-[#0072FF]"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveProfile({
                  full_name: editForm.full_name.trim() || profile.full_name,
                  username: editForm.username.trim() || profile.username,
                  bio: editForm.bio.trim(),
                  location: editForm.location.trim(),
                  avatar_url: editForm.avatar_url.trim(),
                  cover_url: editForm.cover_url.trim(),
                  interests: editForm.interestsText
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full min-h-[48px] bg-[#0072FF] hover:bg-[#0060D6] text-white rounded-xl font-semibold text-sm cursor-pointer disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      )}

      {/* QUICK PHOTO PICKER SHEET (Avatar / Back Picture) */}
      {photoPickerTarget && (
        <div
          className="fixed inset-0 z-[1200] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPhotoPickerTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-3 shadow-2xl border-t sm:border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {photoPickerTarget === 'avatar' ? 'Change Profile Picture' : 'Change Back Picture'}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoPickerTarget(null)}
                className="min-w-[36px] min-h-[36px] rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Close photo picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(() => {
                  setPhotoSaveMode('immediate')
                  if (photoPickerTarget === 'avatar') {
                    avatarFileInputRef.current?.click()
                  } else {
                    coverFileInputRef.current?.click()
                  }
                }, 'Allow TravelMate to access your photos to update your profile.')
              }
              className="w-full min-h-[48px] px-4 rounded-2xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Photo from Device</span>
            </button>

            {photoPickerTarget === 'cover' && (
              <div className="space-y-1.5 pt-1">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Or pick a cover theme
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {PROFILE_BANNER_PRESETS.map((preset) => {
                    const selected = Boolean(profile.cover_url) && profile.cover_url === preset.url
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={async () => {
                          setPhotoPickerTarget(null)
                          await saveProfile(
                            { cover_url: preset.url },
                            { keepModalOpen: true, toastMsg: 'Back picture updated' }
                          )
                        }}
                        className={`relative h-12 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                          selected
                            ? 'border-[#0072FF] ring-2 ring-[#0072FF]/25'
                            : 'border-transparent opacity-85 hover:opacity-100'
                        }`}
                      >
                        <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                        <span className="absolute inset-x-0 bottom-0 bg-black/55 text-[9px] text-white font-medium px-1 py-0.5 truncate">
                          {preset.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {(photoPickerTarget === 'avatar' ? Boolean(profile.avatar_url) : Boolean(profile.cover_url)) && (
              <button
                type="button"
                onClick={async () => {
                  const target = photoPickerTarget
                  setPhotoPickerTarget(null)
                  await saveProfile(
                    target === 'avatar' ? { avatar_url: '' } : { cover_url: '' },
                    {
                      keepModalOpen: true,
                      toastMsg: target === 'avatar' ? 'Profile picture reset' : 'Back picture reset',
                    }
                  )
                }}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Remove Custom Photo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPhotoPickerTarget(null)
                setEditing(true)
              }}
              className="w-full min-h-[44px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer transition-colors"
            >
              Open Full Edit Profile
            </button>
          </div>
        </div>
      )}

      {/* INSTAGRAM / FACEBOOK STYLE HOLD ACTION SHEET */}
      {actionSheetTrip && (
        <div
          className="fixed inset-0 z-[1200] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!deletingTrip) {
              setActionSheetTrip(null)
              setConfirmDeleteInSheet(false)
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-3 shadow-2xl border-t sm:border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            {(() => {
              const visitedPlace = formatVisitedPlace(actionSheetTrip)
              const sheetTripId = String(actionSheetTrip.id || '')
              const isSaved = Boolean(actionSheetTrip.is_saved || savedIds.has(sheetTripId))
              return (
                <>
                  {/* Preview Header */}
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <img
                      src={resolveTripCoverImage(actionSheetTrip)}
                      alt={visitedPlace.label}
                      className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100 dark:bg-slate-800"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {visitedPlace.flag} {visitedPlace.label}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        {actionSheetTrip.duration_days || 1} days · {formatDist(actionSheetTrip.total_distance_km || 0)}
                      </div>
                    </div>
                  </div>

                  {!confirmDeleteInSheet ? (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const t = actionSheetTrip
                          setActionSheetTrip(null)
                          openTrip(t)
                        }}
                        className="w-full min-h-[48px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-left text-sm font-semibold text-slate-900 dark:text-white transition-colors cursor-pointer"
                      >
                        <Compass className="w-4 h-4 text-[#0072FF] shrink-0" />
                        <span>View Trip Overview</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          toggleSavedTrip(sheetTripId, e)
                          setActionSheetTrip(null)
                        }}
                        className="w-full min-h-[48px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-left text-sm font-semibold text-slate-900 dark:text-white transition-colors cursor-pointer"
                      >
                        <Bookmark className={`w-4 h-4 shrink-0 ${isSaved ? 'fill-[#0072FF] text-[#0072FF]' : 'text-slate-600 dark:text-slate-300'}`} />
                        <span>{isSaved ? 'Remove from Saved' : 'Save Trip'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteInSheet(true)}
                        className="w-full min-h-[48px] px-3.5 rounded-2xl hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-3 text-left text-sm font-semibold text-red-600 dark:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Delete Trip</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActionSheetTrip(null)}
                        className="w-full min-h-[46px] mt-1 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Remove <span className="font-semibold text-slate-900 dark:text-white">{visitedPlace.label}</span> from your profile, timeline, and stats?
                      </p>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={deletingTrip}
                          onClick={() => setConfirmDeleteInSheet(false)}
                          className="flex-1 min-h-[46px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={deletingTrip}
                          onClick={confirmDeleteTrip}
                          className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {deletingTrip ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )
            })()}
          </div>
        </div>
      )}
      {/* PHOTO POST VIEWER MODAL */}
      {selectedPhotoPost && (
        <div
          className="fixed inset-0 z-[1200] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            musicPlayer.stop()
            setSelectedPhotoPost(null)
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl overflow-hidden flex flex-col border border-slate-100 dark:border-slate-800 shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {selectedPhotoPost.location}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatRelativeTime(selectedPhotoPost.createdAt)} · {selectedPhotoPost.audience}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  musicPlayer.stop()
                  setSelectedPhotoPost(null)
                }}
                aria-label="Close photo post"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto">
              {(() => {
                const slides =
                  selectedPhotoPost.photos && selectedPhotoPost.photos.length > 0
                    ? selectedPhotoPost.photos
                    : [DESTINATION_COVERS.defaultMountain]
                const activeSlide = slides[selectedPhotoSlide % slides.length]
                return (
                  <div className="relative aspect-[4/4.2] bg-slate-900 overflow-hidden">
                    <img
                      src={activeSlide}
                      alt={selectedPhotoPost.location}
                      style={{ filter: FILTER_CSS[selectedPhotoPost.filter || 'original']?.css || 'none' }}
                      className="w-full h-full object-cover"
                    />
                    {selectedPhotoPost.stickerOverlay && (
                      <div className="absolute top-3 left-3 bg-black/65 text-white text-xs font-semibold px-3 py-1 rounded-lg">
                        {selectedPhotoPost.stickerOverlay}
                      </div>
                    )}
                    {selectedPhotoPost.textOverlay?.text && (
                      <div className="absolute inset-x-4 bottom-3 text-center px-3 py-1.5 rounded-lg bg-black/45 text-white text-sm font-bold">
                        {selectedPhotoPost.textOverlay.text}
                      </div>
                    )}
                    {slides.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPhotoSlide((s) => (s - 1 + slides.length) % slides.length)
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                          aria-label="Previous photo"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPhotoSlide((s) => (s + 1) % slides.length)
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                          aria-label="Next photo"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                        <div className="absolute bottom-2.5 right-3 bg-black/60 text-white text-[11px] font-semibold px-2.5 py-0.5 rounded-md">
                          {(selectedPhotoSlide % slides.length) + 1}/{slides.length}
                        </div>
                      </>
                    )}
                  </div>
                )
              })()}

              <div className="p-4 space-y-3">
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {selectedPhotoPost.caption}
                </p>

                {selectedPhotoPost.music && (() => {
                  const isCurrent = playback.trackId === selectedPhotoPost.music.id
                  const isPlaying = isCurrent && playback.status === 'playing'
                  return (
                    <button
                      type="button"
                      onClick={() => void musicPlayer.toggle(selectedPhotoPost.music!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-3.5 h-3.5 text-[#0072FF]" />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-[#0072FF] fill-[#0072FF]" />
                      )}
                      <Music className="w-3.5 h-3.5 text-[#0072FF]" />
                      <span>
                        {selectedPhotoPost.music.title}
                        {formatMusicClipLabel(selectedPhotoPost.music)
                          ? ` (${formatMusicClipLabel(selectedPhotoPost.music)})`
                          : ''}
                      </span>
                    </button>
                  )
                })()}

                {selectedPhotoPost.hashtags?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-xs text-[#0072FF] font-medium">
                    {selectedPhotoPost.hashtags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-4 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        togglePostLike(selectedPhotoPost.id)
                        syncUserMedia(profile, user?.id)
                      }}
                      className={`inline-flex items-center gap-1.5 cursor-pointer ${
                        selectedPhotoPost.likedByMe ? 'text-rose-600' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${selectedPhotoPost.likedByMe ? 'fill-rose-600' : ''}`} />
                      <span>{selectedPhotoPost.likesCount}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileCommentsExpanded((curr) => !curr)}
                      aria-label="Toggle comments"
                      className={`inline-flex items-center gap-1.5 cursor-pointer ${
                        profileCommentsExpanded
                          ? 'text-[#0072FF]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0072FF]'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{selectedPhotoPost.comments?.length || 0}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextAllow = selectedPhotoPost.allowComments === false
                        togglePostAllowComments(selectedPhotoPost.id)
                        syncUserMedia(profile, user?.id)
                        showToast(nextAllow ? 'Commenting turned on' : 'Commenting turned off')
                      }}
                      aria-label={
                        selectedPhotoPost.allowComments !== false
                          ? 'Turn off commenting'
                          : 'Turn on commenting'
                      }
                      className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-[#0072FF] cursor-pointer"
                    >
                      {selectedPhotoPost.allowComments !== false ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-[#0072FF]" />
                      )}
                      <span>
                        {selectedPhotoPost.allowComments !== false ? 'Comments on' : 'Comments off'}
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        musicPlayer.stop()
                        const idToDel = selectedPhotoPost.id
                        setSelectedPhotoPost(null)
                        deleteFeedPost(idToDel)
                        syncUserMedia(profile, user?.id)
                        showToast('Photo post deleted')
                      }}
                      className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/35 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        musicPlayer.stop()
                        setSelectedPhotoPost(null)
                        nav('/home')
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                    >
                      View in Feed
                    </button>
                  </div>
                </div>
              </div>

              {profileCommentsExpanded && (
                <div className="border-t border-slate-100 dark:border-slate-800">
                  <CommentCardsPanel
                    compact
                    postAuthorHandle={selectedPhotoPost.authorHandle}
                    postAuthorUid={selectedPhotoPost.authorId}
                    comments={selectedPhotoPost.comments || []}
                    allowComments={selectedPhotoPost.allowComments !== false}
                    isPostOwner
                    viewerUid={user?.uid || user?.id}
                    viewerName={profile?.full_name || 'Traveler'}
                    viewerHandle={
                      profile?.username
                        ? `@${profile.username.replace(/^@/, '')}`
                        : selectedPhotoPost.authorHandle
                    }
                    viewerAvatar={profile?.avatar_url}
                    onAddComment={(text, replyToHandle) => {
                      addPostComment(
                        selectedPhotoPost.id,
                        profile?.full_name || 'Traveler',
                        profile?.username
                          ? `@${profile.username.replace(/^@/, '')}`
                          : selectedPhotoPost.authorHandle,
                        text,
                        {
                          authorUid: user?.uid || user?.id,
                          authorAvatar: profile?.avatar_url,
                          replyToHandle,
                        }
                      )
                      syncUserMedia(profile, user?.id)
                    }}
                    onLikeComment={(commentId) => {
                      togglePostCommentLike(selectedPhotoPost.id, commentId)
                      syncUserMedia(profile, user?.id)
                    }}
                    onDeleteComment={(commentId) => {
                      deletePostComment(selectedPhotoPost.id, commentId)
                      syncUserMedia(profile, user?.id)
                      showToast('Comment deleted')
                    }}
                    onToggleAllowComments={() => {
                      const nextAllow = selectedPhotoPost.allowComments === false
                      togglePostAllowComments(selectedPhotoPost.id)
                      syncUserMedia(profile, user?.id)
                      showToast(nextAllow ? 'Commenting turned on' : 'Commenting turned off')
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
