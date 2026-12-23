import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Heart,
  Link2,
  Loader2,
  MapPin,
  MoreHorizontal,
  Music,
  Plus,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { OFFICIAL_MARK_URL } from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import {
  FILTER_CSS,
  STORY_CANVAS_GRADIENTS,
  addStoryReply,
  deleteUserStory,
  fetchSharedStoriesFromFirestore,
  fetchStoryVisitors,
  formatInstagramShortTime,
  getStorySlideDurationMs,
  loadStoryGroups,
  loadVideoObjectUrlFromIdb,
  markStorySlidesSeen,
  recordStoryVisit,
  toggleStorySlideLike,
  voteOnStoryPoll,
  type StoryVisitorEntry,
  type TravelStoryGroup,
} from '../lib/createStore'
import { getTextStickerClasses } from './CreateStoryPage'
import { musicPlayer } from '../lib/musicPlayer'
import { loadUserProfile } from '../lib/profile'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import {
  fetchFollowLists,
  isAuthorFollowedOrFriend,
  loadLocalFollowState,
  type FollowUserEntry,
} from '../lib/followList'
import {
  fetchFriendsList,
  loadLocalFriendsList,
  type TravelMateFriend,
} from '../lib/sharedFeed'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'

const QUICK_REACTIONS = ['😂', '😮', '😍', '😢', '👏', '🔥', '🎉', '❤️']

export default function StoryPage() {
  const nav = useNavigate()
  const location = useLocation()
  const { groupId } = useParams<{ groupId?: string }>()
  const { user, firebaseUser } = useAuth()

  const returnPath =
    (location.state as { from?: string } | null)?.from || '/home'

  const [viewerName, setViewerName] = useState('Traveler')
  const [viewerHandle, setViewerHandle] = useState('@travelmate')
  const [viewerAvatar, setViewerAvatar] = useState<string | undefined>(undefined)

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerName(profile.full_name || 'Traveler')
      setViewerHandle(
        profile.username ? `@${profile.username.replace(/^@/, '')}` : '@traveler'
      )
      setViewerAvatar(profile.avatar_url || undefined)
    })
    return () => {
      active = false
    }
  }, [user])

  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>(() =>
    loadLocalFriendsList()
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(user?.uid || user?.id).following
  )

  useEffect(() => {
    let active = true
    const viewerId = user?.uid || user?.id
    const firestoreUid = isFirebaseAccountEligibleForFirestore(firebaseUser)
      ? user?.uid
      : undefined
    Promise.all([fetchFriendsList(firestoreUid), fetchFollowLists(viewerId)]).then(
      ([friends, followGraph]) => {
        if (!active) return
        setFriendsList(friends)
        setFollowingList(followGraph.following)
      }
    )
    if (firestoreUid) {
      void fetchSharedStoriesFromFirestore(firestoreUid).then((remote) => {
        if (!active) return
        setAllStoryGroups(
          loadStoryGroups(
            {
              uid: user?.uid || user?.id,
              name: viewerName,
              handle: viewerHandle,
              avatar: viewerAvatar,
            },
            remote
          )
        )
      })
    }
    const syncCircle = () => {
      setFriendsList(loadLocalFriendsList(user?.uid || user?.id))
      setFollowingList(loadLocalFollowState(user?.uid || user?.id).following)
    }
    window.addEventListener('travelmate_friends_updated', syncCircle)
    window.addEventListener('travelmate_follow_updated', syncCircle)
    return () => {
      active = false
      window.removeEventListener('travelmate_friends_updated', syncCircle)
      window.removeEventListener('travelmate_follow_updated', syncCircle)
    }
  }, [firebaseUser, user?.uid, user?.id, viewerName, viewerHandle, viewerAvatar])

  const [allStoryGroups, setAllStoryGroups] = useState<TravelStoryGroup[]>(() =>
    loadStoryGroups({
      uid: user?.uid || user?.id,
      name: viewerName,
      handle: viewerHandle,
      avatar: viewerAvatar,
    })
  )

  useEffect(() => {
    const sync = () => {
      setAllStoryGroups(
        loadStoryGroups({
          uid: user?.uid || user?.id,
          name: viewerName,
          handle: viewerHandle,
          avatar: viewerAvatar,
        })
      )
    }
    sync()
    window.addEventListener('travelmate_stories_updated', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('travelmate_stories_updated', sync)
      window.removeEventListener('storage', sync)
    }
  }, [user?.uid, user?.id, viewerName, viewerHandle, viewerAvatar])

  const viewerUidForStories = user?.uid || user?.id
  const storyGroups = useMemo(
    () =>
      allStoryGroups.filter((g) => {
        if (g.isUserGroup) return true
        const firstSlide = g.slides[0]
        if (!firstSlide || firstSlide.audience === 'Private') return false
        const inAllowed = Boolean(
          viewerUidForStories &&
            firstSlide.allowedFriendUids &&
            firstSlide.allowedFriendUids.includes(viewerUidForStories)
        )
        const isExplicitPublicTarget =
          Boolean(groupId) &&
          g.groupId === decodeURIComponent(groupId || '') &&
          firstSlide.audience === 'Public'
        return (
          inAllowed ||
          isExplicitPublicTarget ||
          isAuthorFollowedOrFriend(
            {
              uid: firstSlide.authorId,
              username: g.authorHandle || firstSlide.authorHandle,
              groupId: g.groupId,
            },
            friendsList,
            followingList
          )
        )
      }),
    [allStoryGroups, friendsList, followingList, viewerUidForStories, groupId]
  )

  const safeGroupIdx = useMemo(() => {
    if (storyGroups.length === 0) return 0
    if (!groupId) return 0
    const decoded = decodeURIComponent(groupId)
    const idx = storyGroups.findIndex((g) => g.groupId === decoded)
    return idx >= 0 ? idx : 0
  }, [storyGroups, groupId])

  const currentGroup = storyGroups[safeGroupIdx]

  const [slideIdx, setSlideIdx] = useState(0)
  const [progress, setProgress] = useState(0)
  const [holding, setHolding] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [inputFocused, setInputFocused] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [visitorsOpen, setVisitorsOpen] = useState(false)
  const [visitors, setVisitors] = useState<StoryVisitorEntry[]>([])
  const [loadingVisitors, setLoadingVisitors] = useState(false)
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null)
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null)
  const [centerHeartBurst, setCenterHeartBurst] = useState(0)
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: number; emoji: string; leftPct: number; delayMs: number }>
  >([])
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  })

  const progressRef = useRef(0)
  const lastFrameRef = useRef<number | null>(null)
  const holdTimerRef = useRef<number | null>(null)
  const tapTimerRef = useRef<number | null>(null)
  const lastTapAtRef = useRef<number>(0)
  const gestureRef = useRef<{
    active: boolean
    startX: number
    startY: number
    isLongPress: boolean
    axis: 'none' | 'x' | 'y'
  }>({
    active: false,
    startX: 0,
    startY: 0,
    isLongPress: false,
    axis: 'none',
  })

  const safeSlideIdx = currentGroup
    ? Math.min(slideIdx, Math.max(0, currentGroup.slides.length - 1))
    : 0
  const currentSlide = currentGroup?.slides[safeSlideIdx]

  const prevGroup = safeGroupIdx > 0 ? storyGroups[safeGroupIdx - 1] : null
  const prev2Group = safeGroupIdx > 1 ? storyGroups[safeGroupIdx - 2] : null
  const nextGroup =
    safeGroupIdx < storyGroups.length - 1 ? storyGroups[safeGroupIdx + 1] : null
  const next2Group =
    safeGroupIdx < storyGroups.length - 2 ? storyGroups[safeGroupIdx + 2] : null

  const exitStories = useCallback(() => {
    musicPlayer.stop()
    nav(returnPath, { replace: true })
  }, [nav, returnPath])

  const resetProgress = useCallback(() => {
    progressRef.current = 0
    setProgress(0)
    lastFrameRef.current = null
  }, [])

  // Reset slide & progress whenever the active route group changes
  useEffect(() => {
    setSlideIdx(0)
    resetProgress()
    setHolding(false)
    setMenuOpen(false)
    setVisitorsOpen(false)
    setDragOffset({ x: 0, y: 0 })
  }, [currentGroup?.groupId, resetProgress])

  // Load video blob URL when current slide is a video story
  useEffect(() => {
    let revokedUrl: string | null = null
    let active = true
    if (!currentSlide || currentSlide.mediaType !== 'video') {
      setActiveVideoUrl(null)
      return
    }
    if (currentSlide.videoUrl) {
      setActiveVideoUrl(currentSlide.videoUrl)
      return
    }
    if (currentSlide.videoIdbKey) {
      void loadVideoObjectUrlFromIdb(currentSlide.videoIdbKey).then((url) => {
        if (!active) {
          if (url) URL.revokeObjectURL(url)
          return
        }
        revokedUrl = url
        setActiveVideoUrl(url)
      })
    } else {
      setActiveVideoUrl(null)
    }
    return () => {
      active = false
      if (revokedUrl) URL.revokeObjectURL(revokedUrl)
    }
  }, [currentSlide?.id, currentSlide?.mediaType, currentSlide?.videoUrl, currentSlide?.videoIdbKey])

  // Mark seen & record visit (for non-owner) or fetch visitors (for owner)
  useEffect(() => {
    if (!currentSlide || !currentGroup) return
    markStorySlidesSeen([currentSlide.id])
    const currentUid = user?.uid || user?.id
    if (currentGroup.isUserGroup) {
      let active = true
      setLoadingVisitors(true)
      void fetchStoryVisitors(currentSlide, currentUid)
        .then((list) => {
          if (active) setVisitors(list)
        })
        .finally(() => {
          if (active) setLoadingVisitors(false)
        })
      return () => {
        active = false
      }
    }
    setVisitors([])
    if (currentUid && currentUid !== currentSlide.authorId) {
      void recordStoryVisit(currentSlide, {
        uid: currentUid,
        name: viewerName,
        handle: viewerHandle,
        avatarUrl: viewerAvatar,
      })
    }
  }, [
    currentSlide?.id,
    currentGroup?.isUserGroup,
    visitorsOpen,
    user?.uid,
    user?.id,
    viewerName,
    viewerHandle,
    viewerAvatar,
  ])

  // Sync story music
  useEffect(() => {
    if (
      !currentSlide?.music ||
      holding ||
      inputFocused ||
      menuOpen ||
      visitorsOpen
    ) {
      musicPlayer.stop()
      return
    }
    void musicPlayer.play(currentSlide.music, 0.7)
    return () => {
      musicPlayer.stop()
    }
  }, [
    currentSlide?.id,
    holding,
    inputFocused,
    menuOpen,
    visitorsOpen,
  ])

  const jumpToGroup = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= storyGroups.length) {
        exitStories()
        return
      }
      const target = storyGroups[idx]
      setSlideIdx(0)
      resetProgress()
      nav(`/stories/${encodeURIComponent(target.groupId)}`, {
        replace: true,
        state: { from: returnPath },
      })
    },
    [storyGroups, exitStories, resetProgress, nav, returnPath]
  )

  const goNextSlide = useCallback(() => {
    if (!currentGroup) return
    if (safeSlideIdx < currentGroup.slides.length - 1) {
      setSlideIdx(safeSlideIdx + 1)
      resetProgress()
      return
    }
    if (safeGroupIdx < storyGroups.length - 1) {
      jumpToGroup(safeGroupIdx + 1)
      return
    }
    exitStories()
  }, [
    currentGroup,
    safeSlideIdx,
    safeGroupIdx,
    storyGroups.length,
    resetProgress,
    jumpToGroup,
    exitStories,
  ])

  const goPrevSlide = useCallback(() => {
    if (!currentGroup) return
    if (safeSlideIdx > 0) {
      setSlideIdx(safeSlideIdx - 1)
      resetProgress()
      return
    }
    if (safeGroupIdx > 0) {
      const target = storyGroups[safeGroupIdx - 1]
      const targetSlideIdx = Math.max(0, target.slides.length - 1)
      resetProgress()
      nav(`/stories/${encodeURIComponent(target.groupId)}`, {
        replace: true,
        state: { from: returnPath },
      })
      window.setTimeout(() => setSlideIdx(targetSlideIdx), 0)
      return
    }
    resetProgress()
  }, [
    currentGroup,
    safeSlideIdx,
    safeGroupIdx,
    storyGroups,
    resetProgress,
    nav,
    returnPath,
  ])

  // 60fps top segmented bar timer (minimum 20s photo / 30s video)
  const slideDurationMs = getStorySlideDurationMs(currentSlide)

  useEffect(() => {
    const isStopped =
      !currentSlide || holding || inputFocused || menuOpen || visitorsOpen
    if (isStopped) {
      lastFrameRef.current = null
      return
    }

    let rafId = 0
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now
      }
      const delta = now - lastFrameRef.current
      lastFrameRef.current = now

      if (!document.hidden) {
        const nextVal = progressRef.current + (delta / slideDurationMs) * 100
        if (nextVal >= 100) {
          progressRef.current = 100
          setProgress(100)
          goNextSlide()
          return
        }
        progressRef.current = nextVal
        setProgress(nextVal)
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
      lastFrameRef.current = null
    }
  }, [
    currentSlide?.id,
    slideDurationMs,
    safeGroupIdx,
    safeSlideIdx,
    holding,
    inputFocused,
    menuOpen,
    visitorsOpen,
    goNextSlide,
  ])

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (visitorsOpen) {
          setVisitorsOpen(false)
        } else if (menuOpen) {
          setMenuOpen(false)
        } else {
          exitStories()
        }
      } else if (e.key === 'ArrowRight' && !inputFocused && !visitorsOpen) {
        goNextSlide()
      } else if (e.key === 'ArrowLeft' && !inputFocused && !visitorsOpen) {
        goPrevSlide()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exitStories, goNextSlide, goPrevSlide, inputFocused, menuOpen, visitorsOpen])

  useEffect(() => {
    return () => {
      musicPlayer.stop()
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current)
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current)
    }
  }, [])

  if (!currentGroup || !currentSlide) {
    return (
      <div className="fixed inset-0 bg-[#1A1A1A] text-white flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-sm text-white/75">No active stories available right now.</p>
        <button
          type="button"
          onClick={exitStories}
          className="px-5 py-2.5 rounded-xl bg-[#0095F6] text-white text-sm font-semibold cursor-pointer"
        >
          Back to Home
        </button>
      </div>
    )
  }

  const showToast = (msg: string) => {
    setFeedbackToast(msg)
    window.setTimeout(() => {
      setFeedbackToast((curr) => (curr === msg ? null : curr))
    }, 1800)
  }

  const spawnFloatingReaction = (emoji: string) => {
    const baseId = Date.now() + Math.floor(Math.random() * 1000)
    const burst = Array.from({ length: 4 }).map((_, i) => ({
      id: baseId + i,
      emoji,
      leftPct: 24 + i * 16 + Math.round(Math.random() * 8),
      delayMs: i * 65,
    }))
    setFloatingReactions((prev) => [...prev.slice(-12), ...burst])
    window.setTimeout(() => {
      const ids = new Set(burst.map((b) => b.id))
      setFloatingReactions((prev) => prev.filter((item) => !ids.has(item.id)))
    }, 1500)
  }

  const handleSendReply = (textToSend?: string) => {
    const val = (textToSend ?? replyText).trim()
    if (!val) return
    addStoryReply(currentSlide.id, viewerName, viewerHandle, val)
    if (textToSend && QUICK_REACTIONS.includes(textToSend)) {
      spawnFloatingReaction(textToSend)
    }
    if (!textToSend) setReplyText('')
    showToast('Sent')
  }

  const handleShareStory = async () => {
    const text = `${currentGroup.label} · ${
      currentSlide.location || 'TravelMate Story'
    }: ${currentSlide.caption || ''}`.trim()
    try {
      if (navigator.share) {
        await navigator.share({ title: `${currentGroup.label} Story`, text })
        return
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href)
        showToast('Link copied')
      }
    } catch {}
  }

  const handleDeleteCurrent = () => {
    setMenuOpen(false)
    const remainingInGroup = currentGroup.slides.length - 1
    deleteUserStory(currentSlide.id)
    if (remainingInGroup <= 0) {
      exitStories()
    } else {
      setSlideIdx((prev) => Math.max(0, Math.min(prev, remainingInGroup - 1)))
      resetProgress()
    }
  }

  const handleOpenLinkedTrip = () => {
    if (!currentSlide.tripId) return
    setMenuOpen(false)
    musicPlayer.stop()
    nav(`/trip/${encodeURIComponent(currentSlide.tripId)}`, {
      state: currentGroup.isUserGroup
        ? { fromHome: true, fromStory: currentGroup.groupId }
        : {
            fromHome: true,
            fromStory: currentGroup.groupId,
            isVisitorView: true,
            visitorAuthor: {
              uid: currentSlide.authorId,
              name: currentSlide.authorName,
              handle: currentSlide.authorHandle,
              avatar: currentSlide.authorAvatar || currentGroup.avatar,
              sharedAt: currentSlide.createdAt,
            },
            visitedTrip: {
              id: currentSlide.tripId,
              destination: currentSlide.location || currentGroup.label,
              coverImage: currentSlide.image,
              photos: currentGroup.slides.map((s) => s.image),
              description: currentSlide.caption,
            },
          },
    })
  }

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (menuOpen) {
      setMenuOpen(false)
      return
    }
    gestureRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      isLongPress: false,
      axis: 'none',
    }
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = window.setTimeout(() => {
      if (gestureRef.current.active && gestureRef.current.axis === 'none') {
        gestureRef.current.isLongPress = true
        setHolding(true)
      }
    }, 160)
  }

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (!g.active) return
    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY

    if (g.axis === 'none' && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      g.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null
      }
      setHolding(true)
    }

    if (g.axis === 'x') {
      setDragOffset({ x: Math.max(-160, Math.min(160, dx * 0.55)), y: 0 })
    } else if (g.axis === 'y' && dy > 0) {
      setDragOffset({ x: 0, y: Math.min(180, dy * 0.7) })
    }
  }

  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    const g = gestureRef.current
    if (!g.active) return
    g.active = false

    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    const wasLongPress = g.isLongPress
    const axis = g.axis
    setHolding(false)
    setDragOffset({ x: 0, y: 0 })

    // Vertical swipe down -> return to home feed
    if (axis === 'y' && dy > 75) {
      exitStories()
      return
    }

    // Horizontal swipe -> switch cleanly between travelers
    if (axis === 'x' && Math.abs(dx) > 48) {
      if (dx < 0) {
        jumpToGroup(safeGroupIdx + 1)
      } else {
        jumpToGroup(safeGroupIdx > 0 ? safeGroupIdx - 1 : 0)
      }
      return
    }

    // Single tap / double tap
    if (!wasLongPress && axis === 'none') {
      const now = Date.now()
      const rect = e.currentTarget.getBoundingClientRect()
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width)

      if (now - lastTapAtRef.current < 240) {
        if (tapTimerRef.current) {
          window.clearTimeout(tapTimerRef.current)
          tapTimerRef.current = null
        }
        lastTapAtRef.current = 0
        if (!currentSlide.likedByMe) {
          toggleStorySlideLike(currentSlide.id)
        }
        setCenterHeartBurst(Date.now())
        window.setTimeout(() => setCenterHeartBurst(0), 750)
        return
      }

      lastTapAtRef.current = now
      tapTimerRef.current = window.setTimeout(() => {
        tapTimerRef.current = null
        if (relX < 0.3) {
          goPrevSlide()
        } else {
          goNextSlide()
        }
      }, 210)
    }
  }

  const dragScale =
    dragOffset.y > 0 ? Math.max(0.88, 1 - dragOffset.y / 650) : 1
  const isCleanHold = holding && dragOffset.x === 0 && dragOffset.y === 0
  const hasPrevSlideOrGroup = safeSlideIdx > 0 || safeGroupIdx > 0

  const renderFlankingCard = (
    targetGroup: TravelStoryGroup,
    targetIndex: number,
    sizeClass: string,
    avatarSizeClass: string
  ) => {
    const firstSlide = targetGroup.slides[0]
    const bgGradient =
      firstSlide?.canvasBg && firstSlide.canvasBg !== 'photo'
        ? STORY_CANVAS_GRADIENTS[firstSlide.canvasBg]?.css
        : undefined
    return (
      <button
        key={targetGroup.groupId}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          jumpToGroup(targetIndex)
        }}
        aria-label={`View ${targetGroup.label} story`}
        className={`${sizeClass} relative rounded-[10px] overflow-hidden bg-black opacity-45 hover:opacity-75 hover:scale-[1.03] transition-all duration-200 cursor-pointer shrink-0 flex flex-col items-center justify-center shadow-2xl`}
      >
        {bgGradient ? (
          <div className="absolute inset-0" style={{ background: bgGradient }} />
        ) : (
          <img
            src={firstSlide?.image || targetGroup.avatar}
            alt={targetGroup.label}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-black/55" />
      <div className="relative z-10 flex flex-col items-center text-white px-3 text-center">
        <div
          className={`${avatarSizeClass} rounded-full mb-2.5 ${
            targetGroup.hasUnseen
              ? 'p-[2.5px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
              : 'p-[1.5px] bg-[#737373]'
          }`}
        >
          <img
            src={targetGroup.avatar}
            alt={targetGroup.label}
            referrerPolicy="no-referrer"
            className="w-full h-full rounded-full object-cover border-2 border-black"
          />
        </div>
        <span className="text-[13px] font-semibold tracking-tight truncate max-w-full">
          {targetGroup.isUserGroup ? 'Your story' : targetGroup.label}
        </span>
        <span className="text-[11px] text-white/75 tabular-nums mt-0.5">
          {targetGroup.slides[0]
            ? formatInstagramShortTime(targetGroup.slides[0].createdAt)
            : ''}
        </span>
      </div>
    </button>
    )
  }

  return (
    <div
      className="fixed inset-0 z-[1050] bg-[#1A1A1A] flex flex-col select-none overflow-hidden"
      onClick={exitStories}
    >
      {/* Instagram Web Top Bar: Brand top-left + Close X top-right */}
      <header className="hidden sm:flex items-center justify-between px-6 pt-4 pb-2 shrink-0 z-30">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            exitStories()
          }}
          className="flex items-center gap-2 text-white hover:opacity-85 cursor-pointer"
        >
          <img
            src={OFFICIAL_MARK_URL}
            alt="TravelMate"
            className="w-7 h-7 object-contain"
          />
          <span className="text-[20px] font-bold tracking-tight">TravelMate</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            exitStories()
          }}
          aria-label="Close stories"
          className="w-11 h-11 rounded-full text-white/90 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>
      </header>

      {/* Main Horizontal Instagram Web Story Stage */}
      <main className="flex-1 flex items-center justify-center px-0 sm:px-4 pb-0 sm:pb-4 overflow-hidden">
        <div className="flex items-center justify-center gap-4 lg:gap-7 w-full h-full max-w-[1440px]">
          {/* Far Left Preview Card */}
          {prev2Group &&
            renderFlankingCard(
              prev2Group,
              safeGroupIdx - 2,
              'hidden xl:flex w-[142px] aspect-[9/16]',
              'w-12 h-12'
            )}

          {/* Immediate Left Preview Card */}
          {prevGroup &&
            renderFlankingCard(
              prevGroup,
              safeGroupIdx - 1,
              'hidden lg:flex w-[184px] aspect-[9/16]',
              'w-14 h-14'
            )}

          {/* Left Chevron right next to the active Story Card (Instagram Web exact placement) */}
          <div className="hidden sm:flex w-8 shrink-0 items-center justify-center">
            {hasPrevSlideOrGroup && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  goPrevSlide()
                }}
                aria-label="Previous story"
                className="w-8 h-8 rounded-full bg-white/85 hover:bg-white text-slate-900 flex items-center justify-center shadow-lg cursor-pointer transition-transform hover:scale-105"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Center Active 9:16 Instagram Story Card */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(${dragScale})`,
              transition:
                dragOffset.x === 0 && dragOffset.y === 0
                  ? 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)'
                  : 'none',
            }}
            className="relative w-full h-full sm:h-[min(86vh,820px)] sm:w-auto sm:aspect-[9/16] sm:rounded-[10px] overflow-hidden bg-[#121212] flex flex-col justify-between shadow-[0_16px_56px_rgba(0,0,0,0.65)] shrink-0"
          >
            {/* Full-Bleed Story Media or Create-Mode Gradient */}
            {currentSlide.canvasBg && currentSlide.canvasBg !== 'photo' ? (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    STORY_CANVAS_GRADIENTS[currentSlide.canvasBg]?.css || '#121212',
                }}
              />
            ) : currentSlide.mediaType === 'video' && activeVideoUrl ? (
              <video
                src={activeVideoUrl}
                poster={currentSlide.image}
                autoPlay
                playsInline
                loop
                onTimeUpdate={(e) => {
                  if (e.currentTarget.currentTime >= slideDurationMs / 1000) {
                    e.currentTarget.currentTime = 0
                  }
                }}
                style={{
                  filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none',
                }}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />
            ) : (
              <img
                src={currentSlide.image}
                alt={currentSlide.caption || currentGroup.label}
                referrerPolicy="no-referrer"
                style={{
                  filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none',
                }}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />
            )}

            {/* Freehand Doodle Layer (stays visible on hold just like Instagram) */}
            {currentSlide.doodleDataUrl && (
              <img
                src={currentSlide.doodleDataUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none z-[6]"
              />
            )}

            {/* Top & Bottom Edge Scrims (fade out during hold) */}
            <div
              className={`absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/65 via-black/25 to-transparent pointer-events-none transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0' : 'opacity-100'
              }`}
            />
            <div
              className={`absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0' : 'opacity-100'
              }`}
            />

            {/* Input Focused Dim Scrim */}
            {inputFocused && (
              <div className="absolute inset-0 bg-black/45 z-10 pointer-events-none transition-opacity duration-150" />
            )}

            {/* Touch / Click / Double-Tap / Hold Interactive Canvas */}
            <div
              onPointerDown={handleSurfacePointerDown}
              onPointerMove={handleSurfacePointerMove}
              onPointerUp={handleSurfacePointerUp}
              onPointerCancel={() => {
                if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current)
                gestureRef.current.active = false
                setHolding(false)
                setDragOffset({ x: 0, y: 0 })
              }}
              className="absolute inset-x-0 top-20 bottom-20 z-10 cursor-pointer touch-none"
              aria-label="Tap left for previous, tap right for next, hold to pause, double-tap to like"
            />

            {/* Centered Double-Tap Heart Pop */}
            {centerHeartBurst > 0 && (
              <div
                key={centerHeartBurst}
                className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
              >
                <Heart className="w-24 h-24 fill-white text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)] animate-ping" />
              </div>
            )}

            {/* Floating Emoji Reactions */}
            <div className="pointer-events-none absolute inset-x-0 bottom-24 h-48 z-30 overflow-hidden">
              {floatingReactions.map((r) => (
                <span
                  key={r.id}
                  className="absolute bottom-0 text-3xl ig-float-reaction"
                  style={{ left: `${r.leftPct}%`, animationDelay: `${r.delayMs}ms` }}
                >
                  {r.emoji}
                </span>
              ))}
            </div>

            {/* TOP OVERLAY: Segmented Progress Bars & Instagram Header */}
            <div
              className={`relative z-20 px-3 pt-3 pb-2 space-y-2.5 transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <div className="flex gap-[3px]">
                {currentGroup.slides.map((s, idx) => {
                  const fillPct =
                    idx < safeSlideIdx
                      ? 100
                      : idx === safeSlideIdx
                        ? Math.min(100, progress)
                        : 0
                  return (
                    <div
                      key={s.id}
                      className="flex-1 h-[2px] rounded-full bg-white/35 overflow-hidden"
                    >
                      <div
                        className="h-full bg-white"
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                  )
                })}
              </div>

              <div className="flex items-center justify-between gap-2 text-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={currentSlide.authorAvatar || currentGroup.avatar}
                    alt={currentGroup.label}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-white/20 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-semibold tracking-[-0.01em] truncate drop-shadow-xs">
                        {currentGroup.isUserGroup ? 'Your story' : currentGroup.label}
                      </span>
                      <span className="text-[12.5px] text-white/65 shrink-0 tabular-nums">
                        {formatInstagramShortTime(currentSlide.createdAt)}
                      </span>
                      {currentSlide.audience === 'Friends' && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#22C55E] text-white text-[10px] font-bold leading-none shrink-0 shadow-xs">
                          <Star className="w-2.5 h-2.5 fill-white" />
                          <span>Close Friends</span>
                        </span>
                      )}
                    </div>
                    {currentSlide.music && (
                      <div className="text-[11px] text-white/90 flex items-center gap-1 truncate leading-tight">
                        <Music className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">
                          {currentSlide.music.title}
                          {currentSlide.music.artist
                            ? ` · ${currentSlide.music.artist}`
                            : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Story Top-Right Controls: Menu (...), Mobile Close (X) */}
                <div className="relative flex items-center gap-0.5 shrink-0">

                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-label="Story options"
                    className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <MoreHorizontal className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={exitStories}
                    aria-label="Close story viewer"
                    className="sm:hidden w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  {menuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-10 w-52 rounded-xl bg-[#262626] border border-white/10 shadow-2xl py-1.5 z-40 text-xs text-white"
                    >
                      {currentSlide.tripId && (
                        <button
                          type="button"
                          onClick={handleOpenLinkedTrip}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 cursor-pointer font-medium"
                        >
                          <Compass className="w-4 h-4 text-[#0095F6]" />
                          <span>
                            {currentGroup.isUserGroup
                              ? 'Open Trip'
                              : `Visit ${currentSlide.authorName.split(' ')[0]}'s Trip`}
                          </span>
                        </button>
                      )}
                      {currentGroup.isUserGroup && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false)
                            musicPlayer.stop()
                            nav('/stories/create', { state: { from: returnPath } })
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 cursor-pointer font-medium"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add another story</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false)
                          void handleShareStory()
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 flex items-center gap-2.5 cursor-pointer font-medium"
                      >
                        <Link2 className="w-4 h-4" />
                        <span>Copy story link</span>
                      </button>
                      {currentSlide.isUserCreated && (
                        <button
                          type="button"
                          onClick={handleDeleteCurrent}
                          className="w-full px-3.5 py-2.5 text-left text-rose-400 hover:bg-white/10 flex items-center gap-2.5 cursor-pointer font-medium"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Delete story</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* POSITIONED INSTAGRAM CANVAS STICKERS & OVERLAYS */}
            <div
              className={`absolute inset-0 z-20 pointer-events-none transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0' : 'opacity-100'
              }`}
            >
              {/* Music Card / Pill / Minimal Sticker */}
              {currentSlide.music && currentSlide.musicPos && (
                <div
                  style={{
                    left: `${currentSlide.musicPos.xPct}%`,
                    top: `${currentSlide.musicPos.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                >
                  {(currentSlide.musicStyle || 'card') === 'card' ? (
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/95 text-[#262626] shadow-xl max-w-[235px]">
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#833AB4] via-[#E1306C] to-[#FCAF45] text-white flex items-center justify-center shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 pr-1">
                        <div className="text-xs font-bold truncate">
                          {currentSlide.music.title}
                        </div>
                        <div className="text-[10.5px] text-slate-500 truncate">
                          {currentSlide.music.artist}
                        </div>
                      </div>
                    </div>
                  ) : currentSlide.musicStyle === 'pill' ? (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md text-white text-xs font-semibold shadow-lg border border-white/15">
                      <Music className="w-3.5 h-3.5 text-[#E1306C]" />
                      <span className="truncate max-w-[190px]">{currentSlide.music.title}</span>
                    </div>
                  ) : (
                    <div className="px-2.5 py-1 rounded-md bg-white/20 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1.5">
                      <Music className="w-3 h-3" />
                      <span>{currentSlide.music.title}</span>
                    </div>
                  )}
                </div>
              )}

              {/* @Mention Friend Tag Pills */}
              {(currentSlide.taggedFriends || []).map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    const target = tag.uid || tag.handle.replace(/^@+/, '').trim()
                    if (!target) {
                      showToast(`Tagged ${tag.name || tag.handle}`)
                      return
                    }
                    nav(`/user/${encodeURIComponent(target)}`, {
                      state: {
                        author: {
                          uid: tag.uid,
                          fullName: tag.name,
                          username: tag.handle.replace(/^@+/, ''),
                          avatarUrl: tag.avatarUrl,
                        },
                      },
                    })
                  }}
                  style={{ left: `${tag.xPct}%`, top: `${tag.yPct}%` }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg bg-white shadow-xl cursor-pointer hover:scale-105 transition-transform"
                >
                  <span className="text-[13px] font-extrabold tracking-tight bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] bg-clip-text text-transparent">
                    {tag.handle}
                  </span>
                </button>
              ))}

              {/* Positioned Location Sticker */}
              {currentSlide.location && currentSlide.locationPos && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (currentSlide.tripId) {
                      handleOpenLinkedTrip()
                    } else {
                      showToast(currentSlide.location!)
                    }
                  }}
                  style={{
                    left: `${currentSlide.locationPos.xPct}%`,
                    top: `${currentSlide.locationPos.yPct}%`,
                  }}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-[#262626] text-xs font-bold shadow-xl hover:scale-[1.03] transition-transform cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#E1306C] shrink-0" />
                  <span className="uppercase tracking-[0.02em] whitespace-nowrap max-w-[230px] truncate">
                    {currentSlide.location}
                  </span>
                </button>
              )}

              {/* Interactive Poll Sticker */}
              {currentSlide.poll && (() => {
                const poll = currentSlide.poll
                const total = Math.max(1, poll.votesA + poll.votesB)
                const pctA = Math.round((poll.votesA / total) * 100)
                const pctB = 100 - pctA
                const hasVoted = Boolean(poll.myVote)
                return (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{ left: `${poll.xPct}%`, top: `${poll.yPct}%` }}
                    className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-[224px] rounded-2xl overflow-hidden bg-white text-[#262626] shadow-2xl"
                  >
                    <div className="bg-[#1E1E1E] text-white px-3 py-2 text-xs font-bold text-center">
                      {poll.question}
                    </div>
                    <div className="p-2 space-y-1.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          voteOnStoryPoll(currentSlide.id, 'A')
                        }}
                        className={`relative w-full px-3 py-2 rounded-lg overflow-hidden text-left cursor-pointer border transition-colors ${
                          poll.myVote === 'A'
                            ? 'border-[#0095F6] bg-sky-50'
                            : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70'
                        }`}
                      >
                        {hasVoted && (
                          <div
                            className="absolute inset-y-0 left-0 bg-[#0095F6]/20 transition-all duration-300"
                            style={{ width: `${pctA}%` }}
                          />
                        )}
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="truncate">{poll.optionA}</span>
                          {hasVoted && (
                            <span className="font-extrabold tabular-nums text-[11px] shrink-0">
                              {pctA}%
                            </span>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          voteOnStoryPoll(currentSlide.id, 'B')
                        }}
                        className={`relative w-full px-3 py-2 rounded-lg overflow-hidden text-left cursor-pointer border transition-colors ${
                          poll.myVote === 'B'
                            ? 'border-[#0095F6] bg-sky-50'
                            : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70'
                        }`}
                      >
                        {hasVoted && (
                          <div
                            className="absolute inset-y-0 left-0 bg-[#E1306C]/20 transition-all duration-300"
                            style={{ width: `${pctB}%` }}
                          />
                        )}
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="truncate">{poll.optionB}</span>
                          {hasVoted && (
                            <span className="font-extrabold tabular-nums text-[11px] shrink-0">
                              {pctB}%
                            </span>
                          )}
                        </div>
                      </button>
                    </div>
                  </div>
                )
              })()}

              {/* Time Badge */}
              {currentSlide.timeWeatherBadge && (
                <div
                  style={{
                    left: `${currentSlide.timeWeatherBadge.xPct}%`,
                    top: `${currentSlide.timeWeatherBadge.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1 rounded-lg bg-black/55 backdrop-blur-md text-white text-xs font-bold shadow-lg"
                >
                  {currentSlide.timeWeatherBadge.text}
                </div>
              )}

              {/* Positioned Mood / Emoji Sticker */}
              {currentSlide.stickerOverlay && currentSlide.stickerPos && (
                <div
                  style={{
                    left: `${currentSlide.stickerPos.xPct}%`,
                    top: `${currentSlide.stickerPos.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl bg-black/55 backdrop-blur-xs text-white text-sm font-bold shadow-lg whitespace-nowrap"
                >
                  {currentSlide.stickerOverlay}
                </div>
              )}

              {/* Stylized Text Stickers */}
              {(currentSlide.textStickers || []).map((t) => {
                const bgClass =
                  t.bgMode === 'solid'
                    ? t.color === '#FFFFFF'
                      ? 'bg-white text-black'
                      : 'bg-black/85'
                    : t.bgMode === 'translucent'
                      ? 'bg-black/45 backdrop-blur-xs'
                      : ''
                return (
                  <div
                    key={t.id}
                    style={{
                      left: `${t.xPct}%`,
                      top: `${t.yPct}%`,
                      color:
                        t.bgMode === 'solid' && t.color === '#FFFFFF'
                          ? '#111111'
                          : t.color,
                      textShadow:
                        t.fontStyle === 'neon'
                          ? `0 0 12px ${t.color}, 0 0 24px ${t.color}`
                          : t.bgMode === 'none'
                            ? '0 2px 10px rgba(0,0,0,0.85)'
                            : 'none',
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 max-w-[82%] px-3 py-1.5 rounded-xl text-[20px] leading-snug whitespace-pre-wrap break-words ${getTextStickerClasses(
                      t.fontStyle
                    )} ${bgClass} ${
                      t.align === 'left'
                        ? 'text-left'
                        : t.align === 'right'
                          ? 'text-right'
                          : 'text-center'
                    }`}
                  >
                    {t.text}
                  </div>
                )
              })}
            </div>

            {/* FALLBACK BOTTOM STACK FOR UNPOSITIONED LEGACY STICKERS & CAPTION */}
            <div
              className={`relative z-20 px-4 mt-auto mb-3 flex flex-col items-center gap-2.5 pointer-events-none transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0' : 'opacity-100'
              }`}
            >
              {currentSlide.stickerOverlay && !currentSlide.stickerPos && (
                <div className="bg-black/45 backdrop-blur-xs text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-sm">
                  {currentSlide.stickerOverlay}
                </div>
              )}

              {currentSlide.location && !currentSlide.locationPos && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleOpenLinkedTrip()
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-[#262626] text-xs font-bold shadow-lg hover:scale-[1.03] transition-transform cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#E1306C] shrink-0" />
                  <span className="uppercase tracking-[0.02em] truncate max-w-[230px]">
                    {currentSlide.location}
                  </span>
                </button>
              )}

              {currentSlide.caption && (
                <p className="text-[13.5px] leading-snug text-white font-medium text-center max-w-[92%] drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] line-clamp-2">
                  {currentSlide.caption}
                </p>
              )}
            </div>

            {/* Transient Sent / Copied Toast */}
            {feedbackToast && (
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-40 px-4 py-1.5 rounded-full bg-white text-slate-900 text-xs font-bold shadow-xl pointer-events-none">
                {feedbackToast}
              </div>
            )}

            {/* INSTAGRAM BOTTOM ACTION BAR */}
            <div
              className={`relative z-20 px-3.5 pb-4 pt-1 space-y-2.5 text-white transition-opacity duration-150 ${
                isCleanHold ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              {/* Quick Reactions row ONLY appears when reply input is focused */}
              {inputFocused && (
                <div className="space-y-1.5 pb-1">
                  <div className="text-[11px] font-medium text-white/80 text-center">
                    Quick Reactions
                  </div>
                  <div className="flex items-center justify-around gap-1">
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          handleSendReply(emoji)
                        }}
                        className="w-9 h-9 rounded-full hover:bg-white/15 hover:scale-125 transition-transform text-xl flex items-center justify-center cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {currentGroup.isUserGroup ? (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setVisitorsOpen(true)
                    }}
                    aria-label="Story visitors"
                    className="h-10 px-3.5 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs border border-white/25 flex items-center gap-2 text-white text-xs font-semibold cursor-pointer"
                  >
                    {visitors.length > 0 && (
                      <div className="flex -space-x-2">
                        {visitors.slice(0, 3).map((v) => (
                          <img
                            key={v.visitorUid}
                            src={v.visitorAvatarUrl || DEFAULT_PROFILE_AVATAR}
                            alt={v.visitorName}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                            }}
                            className="w-5 h-5 rounded-full object-cover border border-black"
                          />
                        ))}
                      </div>
                    )}
                    <Eye className="w-4 h-4 shrink-0" />
                    <span className="tabular-nums">{visitors.length}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleShareStory()}
                      aria-label="Share story"
                      className="w-10 h-10 flex items-center justify-center text-white cursor-pointer shrink-0 hover:opacity-80"
                    >
                      <Send className="w-[22px] h-[22px]" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-[44px] flex items-center border border-white/55 rounded-full px-4">
                    <input
                      value={replyText}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleSendReply()
                        }
                      }}
                      placeholder={`Reply to ${currentGroup.label}...`}
                      className="flex-1 bg-transparent text-[13.5px] text-white placeholder:text-white/80 outline-none"
                    />
                    {replyText.trim() && (
                      <button
                        type="button"
                        onClick={() => handleSendReply()}
                        aria-label="Send reply"
                        className="ml-2 text-xs font-semibold text-[#0095F6] hover:text-sky-300 cursor-pointer shrink-0"
                      >
                        Send
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!currentSlide.likedByMe) spawnFloatingReaction('❤️')
                      toggleStorySlideLike(currentSlide.id)
                    }}
                    aria-label={currentSlide.likedByMe ? 'Unlike story' : 'Like story'}
                    className="w-10 h-10 flex items-center justify-center cursor-pointer transition-transform active:scale-125 shrink-0"
                  >
                    <Heart
                      className={`w-6 h-6 ${
                        currentSlide.likedByMe ? 'fill-rose-500 text-rose-500' : 'text-white'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShareStory()}
                    aria-label="Share story"
                    className="w-10 h-10 flex items-center justify-center text-white cursor-pointer shrink-0 hover:opacity-80"
                  >
                    <Send className="w-[22px] h-[22px]" />
                  </button>
                </div>
              )}
            </div>

            {visitorsOpen && currentGroup.isUserGroup && (
              <div
                onClick={(e) => {
                  e.stopPropagation()
                  setVisitorsOpen(false)
                }}
                className="absolute inset-0 z-50 bg-black/55 backdrop-blur-xs flex flex-col justify-end"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-[#1C1C1E] border-t border-white/15 rounded-t-3xl max-h-[62%] flex flex-col overflow-hidden text-white"
                >
                  <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Eye className="w-4 h-4" />
                      <span className="tabular-nums">{visitors.length}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVisitorsOpen(false)}
                      aria-label="Close visitors"
                      className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-3 overflow-y-auto space-y-1.5">
                    {loadingVisitors && visitors.length === 0 ? (
                      <div className="py-8 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 animate-spin text-white/70" />
                      </div>
                    ) : visitors.length === 0 ? (
                      <div className="py-8 text-center text-xs text-white/60">
                        No visitors
                      </div>
                    ) : (
                      visitors.map((v) => (
                        <button
                          key={v.visitorUid}
                          type="button"
                          onClick={() => {
                            setVisitorsOpen(false)
                            musicPlayer.stop()
                            nav(`/user/${encodeURIComponent(v.visitorUid)}`, {
                              state: {
                                author: {
                                  uid: v.visitorUid,
                                  fullName: v.visitorName,
                                  username: v.visitorUsername,
                                  avatarUrl: v.visitorAvatarUrl,
                                },
                              },
                            })
                          }}
                          className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left cursor-pointer"
                        >
                          <img
                            src={v.visitorAvatarUrl || DEFAULT_PROFILE_AVATAR}
                            alt={v.visitorName}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                            }}
                            className="w-9 h-9 rounded-full object-cover bg-white/10 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {v.visitorName}
                            </div>
                            <div className="text-[11px] text-white/60 truncate">
                              @{v.visitorUsername.replace(/^@+/, '')}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Chevron right next to the active Story Card (Instagram Web exact placement) */}
          <div className="hidden sm:flex w-8 shrink-0 items-center justify-center">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                goNextSlide()
              }}
              aria-label="Next story"
              className="w-8 h-8 rounded-full bg-white/85 hover:bg-white text-slate-900 flex items-center justify-center shadow-lg cursor-pointer transition-transform hover:scale-105"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Immediate Right Preview Card */}
          {nextGroup &&
            renderFlankingCard(
              nextGroup,
              safeGroupIdx + 1,
              'hidden lg:flex w-[184px] aspect-[9/16]',
              'w-14 h-14'
            )}

          {/* Far Right Preview Card */}
          {next2Group &&
            renderFlankingCard(
              next2Group,
              safeGroupIdx + 2,
              'hidden xl:flex w-[142px] aspect-[9/16]',
              'w-12 h-12'
            )}
        </div>
      </main>
    </div>
  )
}
