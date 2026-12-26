import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  EyeOff,
  Film,
  Flag,
  Heart,
  Info,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  MoreVertical,
  Music,
  Pause,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { CommentCardsPanel, PostCommentsSheet } from '../components/PostCommentsSheet'
import { ReportModal, type ReportTargetDescriptor } from '../components/ReportModal'
import { ShareReelModal } from '../components/ShareReelModal'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import {
  fetchFollowLists,
  followUser,
  isFollowingEntry,
  loadLocalFollowState,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import { musicPlayer, type PlaybackState } from '../lib/musicPlayer'
import { loadUserProfile } from '../lib/profile'
import {
  FILTER_CSS,
  addReelComment,
  deleteReel,
  deleteReelComment,
  formatInstagramShortTime,
  formatMusicClipLabel,
  formatSecToMMSS,
  loadReels,
  loadVideoObjectUrlFromIdb,
  toggleReelAllowComments,
  toggleReelBookmark,
  toggleReelCommentLike,
  toggleReelFollow,
  toggleReelLike,
  type CreatedReel,
  type ReelCategory,
} from '../lib/createStore'
import {
  copyTextWithFallback,
  isReelOwnedByViewer,
  loadRemoteReelsForViewer,
  mergeLocalAndRemoteReels,
} from '../lib/reelsSync'
import {
  addRemoteSharedItemComment,
  deleteRemoteSharedComment,
  deleteSharedFeedItem,
  fetchSharedFeedComments,
  toggleRemoteSharedAllowComments,
  toggleRemoteSharedCommentLike,
  toggleRemoteSharedItemBookmark,
  toggleRemoteSharedItemLike,
  type FirestoreSharedFeedDoc,
} from '../lib/sharedFeed'
import {
  getBehaviorInsights,
  markReelInterested,
  markReelNotInterested,
  rankReelsForUser,
  recordCategoryFilterTap,
  recordReelEngagement,
  recordReelImpression,
  recordReelWatchSession,
  resetReelsBehaviorProfile,
  type RankedReelItem,
  type ReelsFeedTab,
} from '../lib/reelsAlgorithm'

const CATEGORIES: Array<'All' | ReelCategory> = [
  'All',
  'Mountains',
  'Beaches',
  'Temples',
  'City Life',
  'Food',
  'Wildlife',
  'Adventure',
]

const FEED_TABS: ReelsFeedTab[] = ['For You', 'Following', 'Trending', 'Saved', 'My Reels']

type DesktopPanelTab = 'comments' | 'upnext'

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return String(n)
}

export default function ReelsFeed() {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()

  const initialCat = searchParams.get('category') || 'All'
  const initialTab = (searchParams.get('tab') as ReelsFeedTab) || 'For You'

  const [tab, setTab] = useState<ReelsFeedTab>(
    FEED_TABS.includes(initialTab) ? initialTab : 'For You'
  )
  const [category, setCategory] = useState<'All' | ReelCategory>(
    CATEGORIES.includes(initialCat as 'All' | ReelCategory)
      ? (initialCat as 'All' | ReelCategory)
      : 'All'
  )
  const [desktopTab, setDesktopTab] = useState<DesktopPanelTab>('comments')

  const [localReels, setLocalReels] = useState<CreatedReel[]>(() => loadReels())
  const [remoteReelDocs, setRemoteReelDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const reels = useMemo(
    () => mergeLocalAndRemoteReels(localReels, remoteReelDocs, user?.id),
    [localReels, remoteReelDocs, user?.id]
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.id).following
  )
  const [viewerProfile, setViewerProfile] = useState({
    fullName: 'Traveler',
    username: 'traveler',
    avatarUrl: '',
    location: '',
  })

  const [behaviorVersion, setBehaviorVersion] = useState(0)
  const [activeReelId, setActiveReelId] = useState<string | null>(null)
  const [anchoredOrderIds, setAnchoredOrderIds] = useState<string[]>([])

  // Playback state
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(true)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [videoSrcMap, setVideoSrcMap] = useState<Record<string, string>>({})
  const [playback, setPlayback] = useState<PlaybackState>(() => musicPlayer.getState())
  const [heartBurst, setHeartBurst] = useState<{ id: number; x: number; y: number } | null>(null)
  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | 'muted' | 'unmuted' | null>(null)
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({})

  // Sheets / Modals
  const [feedMenuOpen, setFeedMenuOpen] = useState(false)
  const [mobileCommentsOpen, setMobileCommentsOpen] = useState(false)
  const [sendSheetOpen, setSendSheetOpen] = useState(false)
  const [audioSheetOpen, setAudioSheetOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [tasteModalOpen, setTasteModalOpen] = useState(false)
  const [reportTarget, setReportTarget] = useState<ReportTargetDescriptor | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [feedInteractionTick, setFeedInteractionTick] = useState(0)

  const snapContainerRef = useRef<HTMLDivElement | null>(null)
  const slideRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map())
  const tapTimerRef = useRef<number | null>(null)
  const lastTapAtRef = useRef(0)
  const feedbackTimerRef = useRef<number | null>(null)
  const watchSessionRef = useRef<{
    reel: CreatedReel | null
    startedAt: number
    accumulatedMs: number
    recordedCompletion: boolean
  }>({
    reel: null,
    startedAt: Date.now(),
    accumulatedMs: 0,
    recordedCompletion: false,
  })

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr))
    }, 2200)
  }, [])

  const flashTapFeedback = useCallback(
    (kind: 'play' | 'pause' | 'muted' | 'unmuted') => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current)
      setTapFeedback(kind)
      feedbackTimerRef.current = window.setTimeout(() => {
        setTapFeedback(null)
      }, 600)
    },
    []
  )

  useEffect(() => {
    const syncReels = () => setLocalReels(loadReels())
    const syncFeed = () => setFeedInteractionTick((v) => v + 1)
    const syncBehavior = () => setBehaviorVersion((v) => v + 1)
    const syncFollow = () => setFollowingList(loadLocalFollowState(user?.id).following)

    window.addEventListener('travelmate_reels_updated', syncReels)
    window.addEventListener('travelmate_feed_updated', syncFeed)
    window.addEventListener('travelmate_reels_behavior_updated', syncBehavior)
    window.addEventListener('travelmate_follow_updated', syncFollow)
    window.addEventListener('storage', syncReels)

    const unsubAudio = musicPlayer.subscribe(setPlayback)
    return () => {
      window.removeEventListener('travelmate_reels_updated', syncReels)
      window.removeEventListener('travelmate_feed_updated', syncFeed)
      window.removeEventListener('travelmate_reels_behavior_updated', syncBehavior)
      window.removeEventListener('travelmate_follow_updated', syncFollow)
      window.removeEventListener('storage', syncReels)
      unsubAudio()
      musicPlayer.stop()
    }
  }, [user?.id])

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerProfile({
        fullName: profile.full_name || 'Traveler',
        username: (profile.username || 'traveler').replace(/^@/, ''),
        avatarUrl: profile.avatar_url || '',
        location: profile.location || '',
      })
    })
    fetchFollowLists(user?.id).then(({ following }) => {
      if (active) setFollowingList(following)
    })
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
    }
  }, [user])

  const followingHandles = useMemo(() => {
    const set = new Set<string>()
    for (const f of followingList) {
      if (f.uid) set.add(f.uid.toLowerCase())
      if (f.username) set.add(f.username.replace(/^@/, '').toLowerCase())
    }
    return set
  }, [followingList])

  const freshRanked = useMemo(() => {
    return rankReelsForUser(reels, {
      userId: user?.id,
      tab,
      category,
      followingHandles,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reels, tab, category, followingHandles, user?.id, behaviorVersion, feedInteractionTick])

  // Preserve current and already-scrolled reels in place while upcoming reels adapt live
  const orderedRanked: RankedReelItem[] = useMemo(() => {
    if (anchoredOrderIds.length === 0 || !activeReelId) {
      return freshRanked
    }
    const freshMap = new Map(freshRanked.map((item) => [item.reel.id, item]))
    const currentIdx = anchoredOrderIds.indexOf(activeReelId)
    if (currentIdx === -1) return freshRanked

    const lockedPrefix: RankedReelItem[] = []
    const usedIds = new Set<string>()
    for (const id of anchoredOrderIds.slice(0, currentIdx + 1)) {
      const found = freshMap.get(id)
      if (found) {
        lockedPrefix.push(found)
        usedIds.add(id)
      }
    }
    const dynamicTail = freshRanked.filter((item) => !usedIds.has(item.reel.id))
    return [...lockedPrefix, ...dynamicTail]
  }, [freshRanked, anchoredOrderIds, activeReelId])

  useEffect(() => {
    setAnchoredOrderIds(orderedRanked.map((item) => item.reel.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, category])

  const activeIndex = useMemo(() => {
    if (orderedRanked.length === 0) return -1
    if (!activeReelId) return 0
    const idx = orderedRanked.findIndex((item) => item.reel.id === activeReelId)
    return idx >= 0 ? idx : 0
  }, [orderedRanked, activeReelId])

  const activeRanked = activeIndex >= 0 ? orderedRanked[activeIndex] : null
  const activeReel = activeRanked?.reel || null

  useEffect(() => {
    if (orderedRanked.length === 0) {
      setActiveReelId(null)
      return
    }
    if (!activeReelId || !orderedRanked.some((item) => item.reel.id === activeReelId)) {
      setActiveReelId(orderedRanked[0].reel.id)
    }
  }, [orderedRanked, activeReelId])

  // IntersectionObserver to detect active reel during native vertical snap scrolling
  useEffect(() => {
    const root = snapContainerRef.current
    if (!root || orderedRanked.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        let bestId: string | null = null
        let bestRatio = 0
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55 && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio
            bestId = (entry.target as HTMLElement).dataset.reelId || null
          }
        }
        if (bestId) {
          setActiveReelId((prev) => (prev === bestId ? prev : bestId))
        }
      },
      { root, threshold: [0.55, 0.75, 0.9] }
    )

    for (const item of orderedRanked) {
      const node = slideRefs.current.get(item.reel.id)
      if (node) observer.observe(node)
    }

    return () => observer.disconnect()
  }, [orderedRanked])

  const scrollToReelId = useCallback((reelId: string) => {
    const node = slideRefs.current.get(reelId)
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    setActiveReelId(reelId)
  }, [])

  const handleNextReel = useCallback(() => {
    if (activeIndex < orderedRanked.length - 1) {
      scrollToReelId(orderedRanked[activeIndex + 1].reel.id)
    }
  }, [activeIndex, orderedRanked, scrollToReelId])

  const handlePrevReel = useCallback(() => {
    if (activeIndex > 0) {
      scrollToReelId(orderedRanked[activeIndex - 1].reel.id)
    }
  }, [activeIndex, orderedRanked, scrollToReelId])

  // Flush watch telemetry on reel switch
  const flushWatchSession = useCallback(() => {
    const sess = watchSessionRef.current
    if (!sess.reel) return
    const totalMs =
      sess.accumulatedMs + (isPlaying ? Math.max(0, Date.now() - sess.startedAt) : 0)
    if (totalMs >= 250) {
      recordReelWatchSession(user?.id, sess.reel, totalMs, sess.reel.durationSec || 20, {
        completed: sess.recordedCompletion,
      })
    }
    watchSessionRef.current = {
      reel: null,
      startedAt: Date.now(),
      accumulatedMs: 0,
      recordedCompletion: false,
    }
  }, [isPlaying, user?.id])

  useEffect(() => {
    flushWatchSession()
    setElapsedSec(0)
    setIsPlaying(true)
    setMoreMenuOpen(false)

    if (!activeReel) return

    if (activeReel.isRemoteShared) {
      void fetchSharedFeedComments(activeReel.id).catch(() => {})
    }

    recordReelImpression(user?.id, activeReel)
    watchSessionRef.current = {
      reel: activeReel,
      startedAt: Date.now(),
      accumulatedMs: 0,
      recordedCompletion: false,
    }

    if (!isMuted && activeReel.music) {
      void musicPlayer.play(activeReel.music)
    } else {
      musicPlayer.stop()
    }

    return () => {
      flushWatchSession()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReel?.id])

  useEffect(() => {
    const sess = watchSessionRef.current
    if (!sess.reel) return
    if (isPlaying) {
      sess.startedAt = Date.now()
    } else {
      sess.accumulatedMs += Math.max(0, Date.now() - sess.startedAt)
      sess.startedAt = Date.now()
    }
  }, [isPlaying])

  // Preload video blob or remote URL for active video reel
  useEffect(() => {
    if (!activeReel || activeReel.mediaType !== 'video') return
    if (videoSrcMap[activeReel.id]) return
    if (activeReel.videoIdbKey) {
      let active = true
      loadVideoObjectUrlFromIdb(activeReel.videoIdbKey).then((url) => {
        if (active && url) {
          setVideoSrcMap((prev) => ({ ...prev, [activeReel.id]: url }))
        }
      })
      return () => {
        active = false
      }
    }
    const remoteUrl = activeReel.frames?.[0]
    if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
      setVideoSrcMap((prev) => ({ ...prev, [activeReel.id]: remoteUrl }))
    }
  }, [activeReel, videoSrcMap])

  // Sync HTML5 video play/pause/mute for active video
  useEffect(() => {
    for (const [rid, v] of videoRefs.current.entries()) {
      if (rid === activeReel?.id) {
        v.muted = isMuted
        if (isPlaying) {
          void v.play().catch(() => {})
        } else {
          v.pause()
        }
      } else {
        v.pause()
      }
    }
  }, [activeReel?.id, isPlaying, isMuted, videoSrcMap])

  // Photo-reel progression timer
  useEffect(() => {
    if (!activeReel || !isPlaying) return
    if (activeReel.mediaType === 'video' && videoSrcMap[activeReel.id]) return

    const duration = Math.max(8, activeReel.durationSec || 20)
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 0.25
        const sess = watchSessionRef.current
        if (next >= duration * 0.75 && sess.reel?.id === activeReel.id && !sess.recordedCompletion) {
          sess.recordedCompletion = true
          recordReelWatchSession(user?.id, activeReel, duration * 750, duration, { completed: true })
        }
        if (next >= duration) {
          if (sess.reel?.id === activeReel.id) {
            recordReelWatchSession(user?.id, activeReel, duration * 1000, duration, { replayed: true })
          }
          return 0
        }
        return next
      })
    }, 250)
    return () => window.clearInterval(id)
  }, [activeReel, isPlaying, videoSrcMap, user?.id])

  // Keyboard shortcuts
  useEffect(() => {
    if (
      mobileCommentsOpen ||
      sendSheetOpen ||
      audioSheetOpen ||
      moreMenuOpen ||
      feedMenuOpen ||
      tasteModalOpen
    ) {
      return
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        handleNextReel()
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        handlePrevReel()
      } else if (e.key === ' ') {
        e.preventDefault()
        setIsPlaying((p) => {
          const next = !p
          flashTapFeedback(next ? 'play' : 'pause')
          return next
        })
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        if (activeReel) {
          const nextMuted = !isMuted
          setIsMuted(nextMuted)
          flashTapFeedback(nextMuted ? 'muted' : 'unmuted')
          if (!nextMuted && activeReel.music) {
            void musicPlayer.play(activeReel.music)
            recordReelEngagement(user?.id, activeReel, 'audio_listen')
          } else {
            musicPlayer.stop()
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    mobileCommentsOpen,
    sendSheetOpen,
    audioSheetOpen,
    moreMenuOpen,
    feedMenuOpen,
    tasteModalOpen,
    handleNextReel,
    handlePrevReel,
    activeReel,
    isMuted,
    user?.id,
    flashTapFeedback,
  ])

  const handleToggleSound = useCallback(
    (reel: CreatedReel) => {
      const nextMuted = !isMuted
      setIsMuted(nextMuted)
      flashTapFeedback(nextMuted ? 'muted' : 'unmuted')
      if (!nextMuted) {
        if (reel.music) void musicPlayer.play(reel.music)
        recordReelEngagement(user?.id, reel, 'audio_listen')
      } else {
        musicPlayer.stop()
      }
    },
    [isMuted, user?.id, flashTapFeedback]
  )

  const handleLike = useCallback(
    (reel: CreatedReel, forceLikeOnly = false) => {
      if (forceLikeOnly && reel.likedByMe) return
      const nextLiked = !reel.likedByMe
      if (localReels.some((r) => r.id === reel.id)) {
        setLocalReels(toggleReelLike(reel.id))
      }
      if (reel.isRemoteShared) {
        void toggleRemoteSharedItemLike(reel.id, reel.likesCount)
        setRemoteReelDocs((prev) =>
          prev.map((d) =>
            d.id === reel.id
              ? { ...d, likesCount: Math.max(0, d.likesCount + (nextLiked ? 1 : -1)) }
              : d
          )
        )
      }
      recordReelEngagement(user?.id, reel, nextLiked ? 'like' : 'unlike')
    },
    [user?.id, localReels]
  )

  const handleSave = useCallback(
    (reel: CreatedReel) => {
      const nextSaved = !reel.bookmarked
      if (localReels.some((r) => r.id === reel.id)) {
        setLocalReels(toggleReelBookmark(reel.id))
      }
      if (reel.isRemoteShared) {
        toggleRemoteSharedItemBookmark(reel.id)
      }
      setFeedInteractionTick((v) => v + 1)
      recordReelEngagement(user?.id, reel, nextSaved ? 'save' : 'unsave')
      showToast(nextSaved ? 'Saved to Settings → Saved' : 'Removed from Saved')
    },
    [user?.id, localReels, showToast]
  )

  const handleFollow = useCallback(
    async (reel: CreatedReel) => {
      if (isReelOwnedByViewer(reel, user?.id)) return
      const currentlyFollowed = isFollowingEntry(followingList, {
        uid: reel.authorId,
        username: reel.authorHandle,
      })
      const nextFollowed = !currentlyFollowed

      if (localReels.some((r) => r.id === reel.id)) {
        setLocalReels(toggleReelFollow(reel.id, nextFollowed))
      }
      recordReelEngagement(user?.id, reel, nextFollowed ? 'follow' : 'unfollow')

      const cleanHandle = reel.authorHandle.replace(/^@/, '')
      if (nextFollowed) {
        const updated = await followUser(
          {
            uid: reel.authorId,
            fullName: reel.authorName,
            username: cleanHandle,
            avatarUrl: reel.authorAvatar,
            location: reel.location,
          },
          {
            uid: user?.id,
            fullName: viewerProfile.fullName,
            username: viewerProfile.username,
            avatarUrl: viewerProfile.avatarUrl,
            location: viewerProfile.location,
          }
        )
        setFollowingList(updated)
        showToast(`Following @${cleanHandle}`)
      } else {
        const updated = await unfollowUser(reel.authorId, user?.id)
        setFollowingList(updated)
        showToast(`Unfollowed @${cleanHandle}`)
      }
    },
    [followingList, localReels, user?.id, viewerProfile, showToast]
  )

  const handleCopyOrShare = useCallback(
    async (reel: CreatedReel, preferNative = false) => {
      const shareUrl = `${window.location.origin}/reels/${encodeURIComponent(reel.id)}`
      const shareLabel = reel.caption || reel.title || reel.location || 'Reel'
      const shareText = reel.location && reel.location !== shareLabel
        ? `${shareLabel} — ${reel.location}`
        : shareLabel
      try {
        if (preferNative && navigator.share) {
          await navigator.share({ title: shareLabel.slice(0, 80), text: shareText, url: shareUrl })
          recordReelEngagement(user?.id, reel, 'share')
          showToast('Reel shared')
        } else {
          const ok = await copyTextWithFallback(shareUrl)
          if (ok) {
            recordReelEngagement(user?.id, reel, 'share')
            showToast('Link copied')
          } else {
            showToast('Could not copy link')
          }
        }
      } catch {
        // User dismissed share sheet cleanly
      }
    },
    [user?.id, showToast]
  )

  const handleAddReelComment = useCallback(
    (reel: CreatedReel, text: string, replyToHandle?: string) => {
      if (reel.isRemoteShared) {
        addRemoteSharedItemComment(
          reel.id,
          viewerProfile.fullName,
          `@${viewerProfile.username}`,
          text,
          {
            authorUid: user?.id,
            authorAvatar: viewerProfile.avatarUrl,
            replyToHandle,
          }
        )
      } else {
        setLocalReels(
          addReelComment(reel.id, viewerProfile.fullName, `@${viewerProfile.username}`, text, {
            authorUid: user?.id,
            authorAvatar: viewerProfile.avatarUrl,
            replyToHandle,
          })
        )
      }
      setFeedInteractionTick((v) => v + 1)
      recordReelEngagement(user?.id, reel, 'comment')
    },
    [user?.id, viewerProfile]
  )

  const handleLikeReelComment = useCallback(
    (reel: CreatedReel, commentId: string) => {
      if (reel.isRemoteShared) {
        const target = (reel.comments || []).find((c) => c.id === commentId)
        toggleRemoteSharedCommentLike(reel.id, commentId, target?.likesCount || 0)
      } else {
        setLocalReels(toggleReelCommentLike(reel.id, commentId))
      }
      setFeedInteractionTick((v) => v + 1)
    },
    []
  )

  const handleDeleteReelComment = useCallback((reel: CreatedReel, commentId: string) => {
    if (reel.isRemoteShared) {
      deleteRemoteSharedComment(reel.id, commentId)
    } else {
      setLocalReels(deleteReelComment(reel.id, commentId))
    }
    setFeedInteractionTick((v) => v + 1)
  }, [])

  const handleToggleAllowReelComments = useCallback((reel: CreatedReel) => {
    if (reel.isRemoteShared) {
      toggleRemoteSharedAllowComments(reel.id, !reel.allowComments)
    } else {
      setLocalReels(toggleReelAllowComments(reel.id))
    }
    setFeedInteractionTick((v) => v + 1)
  }, [])

  const handleDeleteReel = useCallback(
    (reel: CreatedReel) => {
      setMoreMenuOpen(false)
      if (localReels.some((r) => r.id === reel.id)) {
        setLocalReels(deleteReel(reel.id))
      }
      if (reel.isRemoteShared) {
        void deleteSharedFeedItem(reel.id)
        setRemoteReelDocs((prev) => prev.filter((d) => d.id !== reel.id))
      }
      showToast('Reel deleted')
    },
    [localReels, showToast]
  )

  const handleNotInterested = useCallback(
    (reel: CreatedReel) => {
      markReelNotInterested(user?.id, reel)
      setMoreMenuOpen(false)
      showToast('Fewer reels like this will appear')
      const remaining = orderedRanked.filter((item) => item.reel.id !== reel.id)
      setAnchoredOrderIds(remaining.map((item) => item.reel.id))
      if (remaining.length > 0) {
        const nextItem = remaining[Math.min(activeIndex, remaining.length - 1)]
        scrollToReelId(nextItem.reel.id)
      } else {
        setActiveReelId(null)
      }
    },
    [user?.id, orderedRanked, activeIndex, scrollToReelId, showToast]
  )

  const handleOpenCreatorProfile = useCallback(
    (reel: CreatedReel) => {
      recordReelEngagement(user?.id, reel, 'profile_visit')
      nav(`/user/${encodeURIComponent(reel.authorId || reel.authorHandle.replace(/^@/, ''))}`, {
        state: {
          user: {
            uid: reel.authorId,
            fullName: reel.authorName,
            username: reel.authorHandle.replace(/^@/, ''),
            avatarUrl: reel.authorAvatar,
            location: reel.location,
          },
        },
      })
    },
    [nav, user?.id]
  )

  const handleTabChange = (nextTab: ReelsFeedTab) => {
    setTab(nextTab)
    setFeedMenuOpen(false)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', nextTab)
    setSearchParams(nextParams, { replace: true })
  }

  const handleCategoryChange = (nextCat: 'All' | ReelCategory) => {
    setCategory(nextCat)
    recordCategoryFilterTap(user?.id, nextCat)
    setFeedMenuOpen(false)
    const nextParams = new URLSearchParams(searchParams)
    if (nextCat === 'All') nextParams.delete('category')
    else nextParams.set('category', nextCat)
    setSearchParams(nextParams, { replace: true })
  }

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>, reel: CreatedReel) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = Math.max(40, Math.min(rect.width - 40, e.clientX - rect.left))
    const relY = Math.max(60, Math.min(rect.height - 60, e.clientY - rect.top))
    const now = Date.now()

    if (now - lastTapAtRef.current < 270) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current)
        tapTimerRef.current = null
      }
      lastTapAtRef.current = 0
      handleLike(reel, true)
      setHeartBurst({ id: now, x: relX, y: relY })
      window.setTimeout(() => setHeartBurst((curr) => (curr?.id === now ? null : curr)), 850)
      return
    }

    lastTapAtRef.current = now
    tapTimerRef.current = window.setTimeout(() => {
      setIsPlaying((prev) => {
        const next = !prev
        flashTapFeedback(next ? 'play' : 'pause')
        return next
      })
      tapTimerRef.current = null
    }, 220)
  }

  const handleScrub = (reel: CreatedReel, ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio))
    const dur = Math.max(8, reel.durationSec || 20)
    setElapsedSec(clamped * dur)
    const v = videoRefs.current.get(reel.id)
    if (v && Number.isFinite(v.duration) && v.duration > 0) {
      v.currentTime = clamped * v.duration
    }
  }

  const isCreatorFollowed = (reel: CreatedReel) =>
    isFollowingEntry(followingList, { uid: reel.authorId, username: reel.authorHandle })

  const tasteSummary = useMemo(
    () => getBehaviorInsights(user?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id, behaviorVersion]
  )

  return (
    <div className="h-[calc(100dvh-80px)] w-full bg-black dark:bg-black text-white flex overflow-hidden relative select-none">
      {/* Desktop Left Navigation Rail (Instagram Web style) */}
      <aside className="hidden xl:flex flex-col w-56 shrink-0 border-r border-white/10 bg-[#08090C] px-3 py-5 justify-between">
        <div className="space-y-6">
          <div className="px-2 flex items-center justify-between">
            <span className="text-lg font-bold tracking-tight text-white">Reels</span>
            <button
              type="button"
              onClick={() => nav('/create?tab=reel')}
              aria-label="Create new reel"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer transition-colors"
            >
              <Camera className="w-4 h-4" />
            </button>
          </div>

          <nav aria-label="Reels streams" className="space-y-1">
            {FEED_TABS.map((t) => {
              const active = tab === t
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTabChange(t)}
                  className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-black dark:text-black'
                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span>{t}</span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-[#0072FF]" />}
                </button>
              )
            })}
          </nav>

          <div className="space-y-1.5">
            <div className="px-3 text-[11px] font-semibold text-white/45">Topics</div>
            <div className="flex flex-wrap gap-1.5 px-1">
              {CATEGORIES.map((c) => {
                const selected = category === c
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleCategoryChange(c)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white/8 text-white/70 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {c}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTasteModalOpen(true)}
          className="w-full min-h-[42px] px-3 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#00C6FF]" />
            <span>Feed Preferences</span>
          </span>
          {tasteSummary.totalSignals > 0 && (
            <span className="text-[11px] text-white/60 tabular-nums">
              {tasteSummary.totalSignals}
            </span>
          )}
        </button>
      </aside>

      {/* Main Reels Theater & Snap Stream */}
      <div className="flex-1 flex items-center justify-center relative min-w-0 h-full lg:gap-5 lg:px-6">
        {/* Subtle Floating Toast */}
        {toastMsg && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white text-black dark:bg-slate-800 dark:text-white text-xs font-semibold shadow-xl pointer-events-none">
            {toastMsg}
          </div>
        )}

        {orderedRanked.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center relative px-6">
            <div className="xl:hidden absolute top-3 left-3.5 right-3.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setFeedMenuOpen(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-white cursor-pointer"
              >
                <span className="text-xl font-bold tracking-tight">
                  {tab === 'For You' ? 'Reels' : tab}
                </span>
                {category !== 'All' && (
                  <span className="text-xs font-semibold text-white/80">· {category}</span>
                )}
                <ChevronDown className="w-4 h-4 text-white/90" />
              </button>
              <button
                type="button"
                onClick={() => nav('/create?tab=reel')}
                aria-label="Create reel"
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                <Camera className="w-5 h-5" />
              </button>
            </div>

            <div className="max-w-sm mx-auto p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mx-auto text-white">
                <Film className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-white">
                  {tab === 'Following'
                    ? 'No reels from people you follow'
                    : tab === 'Saved'
                      ? 'No saved reels yet'
                      : tab === 'My Reels'
                        ? 'No reels posted yet'
                        : 'No reels yet'}
                </h2>
                <p className="text-xs text-white/65">
                  {tab === 'Following'
                    ? 'Follow TravelMate users to see their reels here.'
                    : tab === 'Saved'
                      ? 'Saved reels appear here and in Settings → Saved.'
                      : 'Create a reel to share with TravelMate users.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                {tab === 'Saved' && (
                  <button
                    type="button"
                    onClick={() => nav('/settings?tab=saved')}
                    className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
                  >
                    Open Settings Saved
                  </button>
                )}
                {(tab !== 'For You' || category !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('For You')
                      setCategory('All')
                      setSearchParams({}, { replace: true })
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
                  >
                    Back to For You
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => nav('/create?tab=reel')}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
                >
                  Create Reel
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Center Vertical Scroll-Snap Stream + External Desktop Action Rail */}
            <div className="relative h-full w-full lg:w-auto flex items-center justify-center lg:gap-4">
              {/* Vertical Scroll-Snap Viewport */}
              <div
                ref={snapContainerRef}
                className="h-full w-full lg:w-[395px] xl:w-[415px] lg:h-[calc(100dvh-112px)] lg:max-h-[780px] lg:rounded-2xl overflow-y-scroll snap-y snap-mandatory no-scrollbar bg-black dark:bg-black relative lg:shadow-2xl lg:border lg:border-white/10"
              >
                {orderedRanked.map(({ reel }) => {
                  const isCurrent = activeReel?.id === reel.id
                  const frames =
                    reel.frames && reel.frames.length > 0
                      ? reel.frames
                      : [DESTINATION_COVERS.defaultMountain]
                  const duration = Math.max(8, reel.durationSec || 20)
                  const currentElapsed = isCurrent ? elapsedSec : 0
                  const frameIdx =
                    frames.length > 1
                      ? Math.min(
                          frames.length - 1,
                          Math.floor((currentElapsed / duration) * frames.length)
                        )
                      : 0
                  const activeFrameUrl = frames[frameIdx] || frames[0]
                  const pct = isCurrent ? Math.min(100, Math.max(0, (currentElapsed / duration) * 100)) : 0
                  const videoUrl = videoSrcMap[reel.id]
                  const followed = isCreatorFollowed(reel)
                  const expanded = Boolean(expandedCaptions[reel.id])
                  const isTrackPlaying =
                    isCurrent &&
                    Boolean(reel.music) &&
                    playback.trackId === reel.music?.id &&
                    playback.status === 'playing'

                  return (
                    <div
                      key={reel.id}
                      data-reel-id={reel.id}
                      ref={(el) => {
                        if (el) slideRefs.current.set(reel.id, el)
                        else slideRefs.current.delete(reel.id)
                      }}
                      className="relative w-full h-full snap-start snap-always shrink-0 overflow-hidden bg-black dark:bg-black"
                    >
                      {/* Media Layer (Tap = Pause/Play, Double-Tap = Instagram Heart Burst) */}
                      <div
                        onClick={(e) => handleStageTap(e, reel)}
                        className="absolute inset-0 cursor-pointer"
                      >
                        {reel.mediaType === 'video' && videoUrl ? (
                          <video
                            ref={(el) => {
                              if (el) videoRefs.current.set(reel.id, el)
                              else videoRefs.current.delete(reel.id)
                            }}
                            src={videoUrl}
                            poster={reel.coverFrame || reel.frames?.[0]}
                            playsInline
                            loop
                            muted={isMuted || !isCurrent}
                            onTimeUpdate={(e) => {
                              if (!isCurrent) return
                              const v = e.currentTarget
                              setElapsedSec(v.currentTime)
                              if (v.duration > 0 && v.currentTime / v.duration >= 0.75) {
                                const sess = watchSessionRef.current
                                if (sess.reel?.id === reel.id && !sess.recordedCompletion) {
                                  sess.recordedCompletion = true
                                  recordReelWatchSession(
                                    user?.id,
                                    reel,
                                    v.duration * 750,
                                    v.duration,
                                    { completed: true }
                                  )
                                }
                              }
                            }}
                            style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img
                            key={`${reel.id}-${frameIdx}`}
                            src={activeFrameUrl}
                            alt={reel.caption || reel.title || 'Reel'}
                            referrerPolicy="no-referrer"
                            style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
                            className={`w-full h-full object-cover transition-transform duration-[4500ms] ease-out ${
                              isCurrent && isPlaying ? 'scale-[1.06]' : 'scale-100'
                            }`}
                          />
                        )}
                      </div>

                      {/* Measured Instagram Scrims */}
                      <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
                      <div
                        className={`absolute inset-x-0 bottom-0 transition-all duration-200 pointer-events-none ${
                          expanded
                            ? 'h-[60%] bg-gradient-to-t from-black/95 via-black/75 to-transparent'
                            : 'h-72 bg-gradient-to-t from-black/85 via-black/35 to-transparent'
                        }`}
                      />

                      {/* Instagram Floating Top Overlay */}
                      <div className="absolute top-3 left-3.5 right-3.5 flex items-center justify-between z-10 pointer-events-none">
                        {/* Top-Left Reels ▾ Dropdown (Mobile/Tablet) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setFeedMenuOpen(true)
                          }}
                          className="xl:hidden pointer-events-auto min-h-[44px] inline-flex items-center gap-1.5 text-white drop-shadow cursor-pointer"
                        >
                          <span className="text-xl font-bold tracking-tight">
                            {tab === 'For You' ? 'Reels' : tab}
                          </span>
                          {category !== 'All' && (
                            <span className="text-xs font-semibold text-white/80">
                              · {category}
                            </span>
                          )}
                          <ChevronDown className="w-4 h-4 text-white/90" />
                        </button>

                        {/* Desktop subtle category indicator inside frame */}
                        <div className="hidden xl:flex items-center gap-1.5 text-xs font-semibold text-white/85 drop-shadow">
                          <span>{tab}</span>
                          {category !== 'All' && <span>· {category}</span>}
                        </div>

                        {/* Top-Right Mute + Camera */}
                        <div className="flex items-center gap-1 pointer-events-auto">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleToggleSound(reel)
                            }}
                            aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
                            className="w-11 h-11 rounded-full bg-black/30 backdrop-blur-xs text-white flex items-center justify-center cursor-pointer hover:bg-black/50"
                          >
                            {isMuted ? (
                              <VolumeX className="w-5 h-5" />
                            ) : (
                              <Volume2 className="w-5 h-5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              nav('/create?tab=reel')
                            }}
                            aria-label="Create reel"
                            className="xl:hidden w-11 h-11 rounded-full text-white flex items-center justify-center cursor-pointer hover:bg-black/35"
                          >
                            <Camera className="w-6 h-6 drop-shadow" />
                          </button>
                        </div>
                      </div>

                      {/* Center Play/Pause or Sound Tap Indicator */}
                      {isCurrent && tapFeedback && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                          <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-xs text-white flex items-center justify-center">
                            {tapFeedback === 'pause' ? (
                              <Pause className="w-7 h-7" />
                            ) : tapFeedback === 'play' ? (
                              <Play className="w-7 h-7 fill-current ml-0.5" />
                            ) : tapFeedback === 'muted' ? (
                              <VolumeX className="w-7 h-7" />
                            ) : (
                              <Volume2 className="w-7 h-7" />
                            )}
                          </div>
                        </div>
                      )}

                      {/* Authentic Instagram Double-Tap Heart Burst at Tap Point */}
                      {isCurrent && heartBurst && (
                        <div
                          key={heartBurst.id}
                          style={{ left: heartBurst.x, top: heartBurst.y }}
                          className="absolute pointer-events-none z-20 ig-heart-burst"
                        >
                          <Heart className="w-24 h-24 fill-[#FF3040] text-[#FF3040] drop-shadow-2xl" />
                        </div>
                      )}

                      {/* Bottom-Right Vertical Action Rail (Mobile & Tablet < lg — Instagram Layout) */}
                      <div className="lg:hidden absolute bottom-4 right-2 flex flex-col items-center gap-3 z-10 text-white">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleLike(reel)
                          }}
                          aria-label={reel.likedByMe ? 'Unlike' : 'Like'}
                          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer active:scale-125 transition-transform"
                        >
                          <Heart
                            className={`w-7 h-7 drop-shadow ${
                              reel.likedByMe ? 'fill-[#FF3040] text-[#FF3040]' : 'text-white'
                            }`}
                          />
                          <span className="text-[12px] font-semibold mt-0.5 tabular-nums drop-shadow">
                            {formatCount(reel.likesCount)}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setMobileCommentsOpen(true)
                          }}
                          aria-label="Comments"
                          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer active:scale-110 transition-transform"
                        >
                          <MessageCircle className="w-7 h-7 drop-shadow" />
                          <span className="text-[12px] font-semibold mt-0.5 tabular-nums drop-shadow">
                            {reel.comments?.length || 0}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSendSheetOpen(true)
                          }}
                          aria-label="Send or share reel"
                          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer active:scale-110 transition-transform"
                        >
                          <Send className="w-6 h-6 drop-shadow" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleSave(reel)
                          }}
                          aria-label={reel.bookmarked ? 'Remove saved reel' : 'Save reel'}
                          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer active:scale-110 transition-transform"
                        >
                          <Bookmark
                            className={`w-6 h-6 drop-shadow ${
                              reel.bookmarked ? 'fill-white text-white' : 'text-white'
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setMoreMenuOpen(true)
                          }}
                          aria-label="More options"
                          className="min-w-[44px] min-h-[40px] flex items-center justify-center cursor-pointer"
                        >
                          <MoreVertical className="w-5 h-5 drop-shadow" />
                        </button>

                        {/* Spinning Album Art Square (Bottom-Right Corner) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setAudioSheetOpen(true)
                          }}
                          aria-label="Audio details"
                          className="w-8 h-8 rounded-lg border-2 border-white overflow-hidden bg-slate-900 shadow-md cursor-pointer mt-0.5"
                        >
                          <img
                            src={reel.authorAvatar || activeFrameUrl}
                            alt={reel.music?.title || 'Original audio'}
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover ${
                              isTrackPlaying ? 'animate-pulse' : ''
                            }`}
                          />
                        </button>
                      </div>

                      {/* Bottom-Left Instagram Metadata Stack */}
                      <div className="absolute bottom-3.5 left-3.5 right-16 lg:right-4 z-10 text-white space-y-2">
                        {/* Creator Avatar + Username + Outlined Follow Button */}
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleOpenCreatorProfile(reel)
                            }}
                            className="flex items-center gap-2 min-w-0 text-left cursor-pointer group/user"
                          >
                            <div
                              className={`p-[1.5px] rounded-full shrink-0 ${
                                followed
                                  ? 'bg-white/40'
                                  : 'bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF]'
                              }`}
                            >
                              {reel.authorAvatar ? (
                                <img
                                  src={reel.authorAvatar}
                                  alt={reel.authorName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border border-black"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] border border-black flex items-center justify-center text-[10px] font-bold">
                                  {reel.authorName.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                            </div>
                            <span className="text-[13px] font-semibold truncate group-hover/user:underline">
                              {reel.authorHandle.replace(/^@/, '')}
                            </span>
                          </button>

                          {!isReelOwnedByViewer(reel, user?.id) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                void handleFollow(reel)
                              }}
                              className={`min-h-[30px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                                followed
                                  ? 'border-white/35 bg-white/15 text-white hover:bg-white/25'
                                  : 'border-white/75 bg-transparent text-white hover:bg-white/15'
                              }`}
                            >
                              {followed ? 'Following' : 'Follow'}
                            </button>
                          )}
                        </div>

                        {/* Expandable Caption, Hashtags & Tagged TravelMate Accounts */}
                        {(reel.caption || (reel.hashtags?.length ?? 0) > 0 || (reel.taggedPeople?.length ?? 0) > 0) && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation()
                              setExpandedCaptions((prev) => ({
                                ...prev,
                                [reel.id]: !prev[reel.id],
                              }))
                            }}
                            className="cursor-pointer space-y-1"
                          >
                            {reel.caption && (
                              <p
                                className={`text-[13px] leading-snug text-white/95 ${
                                  expanded ? '' : 'line-clamp-2'
                                }`}
                              >
                                {reel.caption}
                              </p>
                            )}
                            {expanded && (
                              <div className="space-y-1.5 pt-0.5">
                                {reel.hashtags?.length > 0 && (
                                  <div className="flex flex-wrap gap-x-2 text-xs text-sky-300 font-medium">
                                    {reel.hashtags.map((tag) => (
                                      <span key={tag}>{tag}</span>
                                    ))}
                                  </div>
                                )}
                                {reel.taggedPeople && reel.taggedPeople.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {reel.taggedPeople.map((handle) => {
                                      const clean = handle.replace(/^@+/, '')
                                      return (
                                        <button
                                          key={handle}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            nav(`/user/${encodeURIComponent(clean)}`)
                                          }}
                                          className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white cursor-pointer"
                                        >
                                          @{clean}
                                        </button>
                                      )
                                    })}
                                  </div>
                                )}
                                <div className="text-[11px] text-white/70">
                                  {formatInstagramShortTime(reel.createdAt)}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Single-Line Instagram Audio Capsule + Location */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setAudioSheetOpen(true)
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white max-w-[215px] cursor-pointer hover:bg-black/65"
                          >
                            {isTrackPlaying ? (
                              <span className="flex items-end gap-[2px] h-3 shrink-0">
                                <span className="w-[2px] h-2 bg-white animate-pulse" />
                                <span className="w-[2px] h-3 bg-white animate-pulse" />
                                <span className="w-[2px] h-1.5 bg-white animate-pulse" />
                              </span>
                            ) : (
                              <Music className="w-3 h-3 shrink-0" />
                            )}
                            <span className="truncate">
                              {reel.music
                                ? `${reel.music.title} · ${reel.music.artist}`
                                : `${reel.authorHandle.replace(/^@/, '')} · Original audio`}
                            </span>
                          </button>

                          {reel.location && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                nav('/planner', { state: { destination: reel.location } })
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white/95 max-w-[165px] cursor-pointer hover:bg-black/65"
                            >
                              <MapPin className="w-3 h-3 text-[#00C6FF] shrink-0" />
                              <span className="truncate">{reel.location}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 2.5px Bottom Edge-to-Edge Interactive Scrubber */}
                      <div
                        role="slider"
                        aria-label="Reel progress"
                        aria-valuemin={0}
                        aria-valuemax={duration}
                        aria-valuenow={Math.round(currentElapsed)}
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          if (rect.width > 0) {
                            handleScrub(reel, (e.clientX - rect.left) / rect.width)
                          }
                        }}
                        className="absolute bottom-0 inset-x-0 h-3 flex items-end z-20 cursor-pointer group/scrub"
                      >
                        <div className="w-full h-[2.5px] group-hover/scrub:h-1.5 bg-white/25 transition-all">
                          <div
                            className="h-full bg-white transition-[width] duration-200"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Instagram Web External Right Action Column (Desktop lg+) */}
              {activeReel && (
                <div className="hidden lg:flex flex-col items-center justify-between h-[calc(100dvh-112px)] max-h-[780px] py-2">
                  {/* Top Up / Down Navigation */}
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={activeIndex <= 0}
                      onClick={handlePrevReel}
                      aria-label="Previous reel"
                      title="Previous reel"
                      className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      disabled={activeIndex >= orderedRanked.length - 1}
                      onClick={handleNextReel}
                      aria-label="Next reel"
                      title="Next reel"
                      className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Bottom Action Rail (Heart, Comment, Send, Bookmark, More, Audio Disc) */}
                  <div className="flex flex-col items-center gap-3.5 text-white">
                    <button
                      type="button"
                      onClick={() => handleLike(activeReel)}
                      aria-label={activeReel.likedByMe ? 'Unlike' : 'Like'}
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer active:scale-125 transition-transform"
                    >
                      <Heart
                        className={`w-7 h-7 ${
                          activeReel.likedByMe ? 'fill-[#FF3040] text-[#FF3040]' : 'text-white'
                        }`}
                      />
                      <span className="text-xs font-semibold mt-0.5 tabular-nums">
                        {formatCount(activeReel.likesCount)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDesktopTab('comments')}
                      aria-label="Focus comments"
                      className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer"
                    >
                      <MessageCircle
                        className={`w-7 h-7 ${
                          desktopTab === 'comments' ? 'text-[#00C6FF]' : 'text-white'
                        }`}
                      />
                      <span className="text-xs font-semibold mt-0.5 tabular-nums">
                        {activeReel.comments?.length || 0}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSendSheetOpen(true)}
                      aria-label="Send or share"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
                    >
                      <Send className="w-6 h-6" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSave(activeReel)}
                      aria-label={activeReel.bookmarked ? 'Unsave' : 'Save'}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
                    >
                      <Bookmark
                        className={`w-6 h-6 ${
                          activeReel.bookmarked ? 'fill-white text-white' : 'text-white'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setMoreMenuOpen(true)}
                      aria-label="More options"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
                    >
                      <MoreHorizontal className="w-6 h-6" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setAudioSheetOpen(true)}
                      aria-label="Audio details"
                      className="w-9 h-9 rounded-lg border-2 border-white/80 overflow-hidden bg-slate-900 cursor-pointer"
                    >
                      <img
                        src={
                          activeReel.authorAvatar ||
                          activeReel.frames?.[0] ||
                          DESTINATION_COVERS.defaultMountain
                        }
                        alt={activeReel.music?.title || 'Audio'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Right Companion Drawer (Comments & Up Next Queue) */}
            {activeReel && (
              <aside className="hidden lg:flex flex-col w-[360px] xl:w-[390px] h-[calc(100dvh-112px)] max-h-[780px] rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-white/15 overflow-hidden shadow-2xl shrink-0">
                <div className="px-4 py-3 border-b border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDesktopTab('comments')}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        desktopTab === 'comments'
                          ? 'bg-[#1A1D29] dark:bg-[#0072FF] text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      Comments ({activeReel.comments?.length || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDesktopTab('upnext')}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        desktopTab === 'upnext'
                          ? 'bg-[#1A1D29] dark:bg-[#0072FF] text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      Up Next ({orderedRanked.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleNotInterested(activeReel)}
                    title="Not interested"
                    aria-label="Not interested"
                    className="w-9 h-9 rounded-xl border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4" />
                  </button>
                </div>

                {/* Behavioral Algorithm Insight Strip */}
                <div className="px-4 py-2 bg-[#F8FAFF] dark:bg-slate-800/60 border-b border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 truncate">
                    <Sparkles className="w-3.5 h-3.5 text-[#0072FF] shrink-0" />
                    <span className="truncate">{activeRanked?.reason}</span>
                  </span>
                  <span className="text-slate-400 tabular-nums shrink-0">
                    {formatSecToMMSS(elapsedSec)} / {formatSecToMMSS(activeReel.durationSec || 20)}
                  </span>
                </div>

                {desktopTab === 'comments' ? (
                  <CommentCardsPanel
                    postAuthorHandle={activeReel.authorHandle}
                    postAuthorUid={activeReel.authorId}
                    postAuthorAvatar={activeReel.authorAvatar}
                    postCaption={activeReel.caption}
                    postCreatedAt={activeReel.createdAt}
                    comments={activeReel.comments || []}
                    allowComments={activeReel.allowComments}
                    isPostOwner={isReelOwnedByViewer(activeReel, user?.id)}
                    viewerUid={user?.id}
                    viewerName={viewerProfile.fullName}
                    viewerHandle={`@${viewerProfile.username}`}
                    viewerAvatar={viewerProfile.avatarUrl}
                    onAddComment={(text, replyToHandle) =>
                      handleAddReelComment(activeReel, text, replyToHandle)
                    }
                    onLikeComment={(commentId) =>
                      handleLikeReelComment(activeReel, commentId)
                    }
                    onDeleteComment={(commentId) =>
                      handleDeleteReelComment(activeReel, commentId)
                    }
                    onReportComment={(comment) => {
                      if (!comment.authorUid) return
                      setReportTarget({
                        targetType: 'comment',
                        targetId: comment.id,
                        targetUid: comment.authorUid,
                        parentContextId: activeReel.id,
                        displayLabel: `Comment by ${comment.authorHandle || comment.authorName}`,
                      })
                    }}
                    onToggleAllowComments={() =>
                      handleToggleAllowReelComments(activeReel)
                    }
                  />
                ) : (
                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {orderedRanked.map((item, idx) => {
                      const isCurrent = item.reel.id === activeReel.id
                      const thumb = item.reel.coverFrame || item.reel.frames?.[0] || DESTINATION_COVERS.defaultMountain
                      const queueLabel = item.reel.caption || item.reel.title || item.reel.location || item.reel.authorHandle
                      return (
                        <button
                          key={item.reel.id}
                          type="button"
                          onClick={() => scrollToReelId(item.reel.id)}
                          className={`w-full p-2.5 rounded-2xl border flex items-center gap-3 text-left cursor-pointer transition-colors ${
                            isCurrent
                              ? 'bg-blue-50/70 dark:bg-blue-950/30 border-[#0072FF]'
                              : 'bg-[#F8FAFF] dark:bg-slate-800/50 border-[#E6EAF2] dark:border-slate-800 hover:border-[#0072FF]/50'
                          }`}
                        >
                          <div className="w-11 h-16 rounded-xl overflow-hidden bg-slate-900 shrink-0 relative">
                            <img
                              src={thumb}
                              alt={queueLabel}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            {isCurrent && (
                              <div className="absolute inset-0 bg-black/45 flex items-center justify-center text-white">
                                <Play className="w-4 h-4 fill-current" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold truncate">{queueLabel}</span>
                              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                #{idx + 1}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              @{item.reel.authorHandle.replace(/^@/, '')}
                              {item.reel.location ? ` · ${item.reel.location}` : ''}
                            </div>
                            <div className="text-[11px] text-[#0072FF] dark:text-sky-400 font-medium truncate mt-0.5">
                              {item.reason}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </aside>
            )}
          </>
        )}
      </div>

      {/* Mobile Feed & Topic Switcher Sheet (Opened by tapping "Reels ▾") */}
      {feedMenuOpen && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setFeedMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-slate-900 text-white rounded-t-3xl sm:rounded-3xl border border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Reels Feed</h2>
              <button
                type="button"
                onClick={() => setFeedMenuOpen(false)}
                aria-label="Close feed menu"
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              {FEED_TABS.map((t) => {
                const active = tab === t
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleTabChange(t)}
                    className={`w-full min-h-[44px] px-3.5 rounded-2xl text-sm font-semibold flex items-center justify-between cursor-pointer ${
                      active ? 'bg-white text-black dark:text-black' : 'hover:bg-white/10 text-white'
                    }`}
                  >
                    <span>{t}</span>
                    {active && <Check className="w-4 h-4 text-[#0072FF]" />}
                  </button>
                )
              })}
            </div>

            <div className="space-y-2 pt-1 border-t border-white/10">
              <div className="text-xs font-semibold text-white/60">Explore by Category</div>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleCategoryChange(c)}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                      category === c
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white/10 text-white/80 hover:bg-white/15'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setFeedMenuOpen(false)
                setTasteModalOpen(true)
              }}
              className="w-full min-h-[44px] px-3.5 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#00C6FF]" />
                <span>Manage Your For You Taste</span>
              </span>
              <span className="text-white/60 tabular-nums">{tasteSummary.totalSignals} signals</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Comments Bottom Sheet */}
      {activeReel && (
        <PostCommentsSheet
          open={mobileCommentsOpen}
          onClose={() => setMobileCommentsOpen(false)}
          postLocation={[activeReel.location].filter(Boolean).join(' · ')}
          postAuthorHandle={activeReel.authorHandle}
          postAuthorUid={activeReel.authorId}
          postAuthorAvatar={activeReel.authorAvatar}
          postCaption={activeReel.caption}
          postCreatedAt={activeReel.createdAt}
          comments={activeReel.comments || []}
          allowComments={activeReel.allowComments}
          isPostOwner={isReelOwnedByViewer(activeReel, user?.id)}
          viewerUid={user?.id}
          viewerName={viewerProfile.fullName}
          viewerHandle={`@${viewerProfile.username}`}
          viewerAvatar={viewerProfile.avatarUrl}
          onAddComment={(text, replyToHandle) =>
            handleAddReelComment(activeReel, text, replyToHandle)
          }
          onLikeComment={(commentId) =>
            handleLikeReelComment(activeReel, commentId)
          }
          onDeleteComment={(commentId) =>
            handleDeleteReelComment(activeReel, commentId)
          }
          onReportComment={(comment) => {
            if (!comment.authorUid) return
            setReportTarget({
              targetType: 'comment',
              targetId: comment.id,
              targetUid: comment.authorUid,
              parentContextId: activeReel.id,
              displayLabel: `Comment by ${comment.authorHandle || comment.authorName}`,
            })
          }}
          onToggleAllowComments={() =>
            handleToggleAllowReelComments(activeReel)
          }
        />
      )}

      {/* Real TravelMate Send / Share Bottom Sheet */}
      <ShareReelModal
        open={sendSheetOpen}
        reel={activeReel}
        viewer={{
          uid: user?.id || 'guest',
          fullName: viewerProfile.fullName,
          username: viewerProfile.username,
          avatarUrl: viewerProfile.avatarUrl,
        }}
        onClose={() => setSendSheetOpen(false)}
        onShared={() => {
          if (activeReel) recordReelEngagement(user?.id, activeReel, 'share')
        }}
        onNotify={showToast}
        onPlanTrip={(location) => nav('/planner', { state: { destination: location } })}
      />

      {/* Instagram Audio Track Sheet */}
      {audioSheetOpen && activeReel && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setAudioSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            <div className="flex items-center gap-3.5">
              <img
                src={
                  activeReel.authorAvatar ||
                  activeReel.coverFrame ||
                  activeReel.frames?.[0] ||
                  DESTINATION_COVERS.defaultMountain
                }
                alt={activeReel.music?.title || 'Audio cover'}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-black/10 dark:border-white/10"
              />
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold truncate">
                  {activeReel.music?.title || 'Original Audio'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {activeReel.music
                    ? `${activeReel.music.artist} · ${activeReel.music.genre || 'Travel Score'}`
                    : `${activeReel.authorName} · ${activeReel.authorHandle}`}
                </p>
                {activeReel.music && formatMusicClipLabel(activeReel.music) && (
                  <p className="text-[11px] text-[#0072FF] font-medium mt-0.5 tabular-nums">
                    Clip {formatMusicClipLabel(activeReel.music)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAudioSheetOpen(false)}
                aria-label="Close audio sheet"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              {activeReel.music && (() => {
                const isTrackPlaying =
                  playback.trackId === activeReel.music.id && playback.status === 'playing'
                const isTrackLoading =
                  playback.trackId === activeReel.music.id && playback.status === 'loading'
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (isTrackPlaying) {
                        setIsMuted(true)
                        musicPlayer.stop()
                      } else {
                        setIsMuted(false)
                        void musicPlayer.play(activeReel.music!)
                        recordReelEngagement(user?.id, activeReel, 'audio_listen')
                      }
                    }}
                    className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isTrackLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isTrackPlaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    <span>{isTrackPlaying ? 'Pause Audio' : 'Play Audio'}</span>
                  </button>
                )
              })()}

              <button
                type="button"
                onClick={() => {
                  setAudioSheetOpen(false)
                  nav('/create?tab=reel', {
                    state: {
                      openModal: 'reel',
                      prefillMusic: activeReel.music,
                    },
                  })
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Music className="w-4 h-4" />
                <span>Use audio</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Instagram More Options Sheet */}
      {moreMenuOpen && activeReel && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 p-4 space-y-2.5 shadow-2xl"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            {/* Top Quick Action Tiles (Save / Interested / Not Interested) */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  handleSave(activeReel)
                  setMoreMenuOpen(false)
                }}
                className="min-h-[68px] rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 flex flex-col items-center justify-center gap-1 text-xs font-semibold cursor-pointer"
              >
                <Bookmark
                  className={`w-5 h-5 ${
                    activeReel.bookmarked ? 'fill-[#0072FF] text-[#0072FF]' : ''
                  }`}
                />
                <span>{activeReel.bookmarked ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  markReelInterested(user?.id, activeReel)
                  setMoreMenuOpen(false)
                  showToast('We will show more reels like this')
                }}
                className="min-h-[68px] rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 flex flex-col items-center justify-center gap-1 text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-5 h-5 text-[#0072FF]" />
                <span>Interested</span>
              </button>

              <button
                type="button"
                onClick={() => handleNotInterested(activeReel)}
                className="min-h-[68px] rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-rose-600 cursor-pointer"
              >
                <EyeOff className="w-5 h-5" />
                <span>Not interested</span>
              </button>
            </div>

            <div className="px-3.5 py-2.5 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Info className="w-4 h-4 text-[#0072FF] shrink-0" />
                <span>Why you are seeing this reel</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {activeRanked?.reason} · #{activeIndex + 1} in {tab}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false)
                handleOpenCreatorProfile(activeReel)
              }}
              className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold cursor-pointer text-left"
            >
              <User className="w-4 h-4 text-slate-500 shrink-0" />
              <span>About this account ({activeReel.authorHandle})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false)
                void handleCopyOrShare(activeReel, false)
              }}
              className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold cursor-pointer text-left"
            >
              <Link2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Copy link</span>
            </button>

            {activeReel.location && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  nav('/planner', { state: { destination: activeReel.location } })
                }}
                className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold cursor-pointer text-left"
              >
                <Compass className="w-4 h-4 text-[#0072FF] shrink-0" />
                <span>Plan trip to {activeReel.location}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false)
                setTasteModalOpen(true)
              }}
              className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold cursor-pointer text-left"
            >
              <SlidersHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Manage Suggested Content</span>
            </button>

            {!isReelOwnedByViewer(activeReel, user?.id) && activeReel.authorId && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setReportTarget({
                    targetType: 'reel',
                    targetId: activeReel.id,
                    targetUid: activeReel.authorId!,
                    displayLabel: activeReel.title || `${activeReel.authorHandle}'s reel`,
                  })
                }}
                className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 text-sm font-semibold text-rose-600 cursor-pointer text-left"
              >
                <Flag className="w-4 h-4 shrink-0" />
                <span>Report reel</span>
              </button>
            )}

            {isReelOwnedByViewer(activeReel, user?.id) && (
              <button
                type="button"
                onClick={() => handleDeleteReel(activeReel)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 text-sm font-semibold text-rose-600 cursor-pointer text-left"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete reel</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMoreMenuOpen(false)}
              className="w-full min-h-[44px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Algorithm Taste & Preferences Modal */}
      {tasteModalOpen && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setTasteModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#0072FF]" />
                <h2 className="text-base font-bold">Suggested Content Controls</h2>
              </div>
              <button
                type="button"
                onClick={() => setTasteModalOpen(false)}
                aria-label="Close suggested content controls"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Your For You feed adapts from watch duration, replays, likes, saves, shares, comments,
              and skips. Tap any topic to filter or reset your algorithm signals anytime.
            </p>

            <div className="rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/60 border border-[#E6EAF2] dark:border-slate-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Top Learned Interests</span>
                <span className="text-slate-400 tabular-nums">
                  {tasteSummary.totalSignals} signals
                </span>
              </div>

              {tasteSummary.categories.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Watch, like, or save reels and your personalized preferences will appear here.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {tasteSummary.categories.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        const matched = CATEGORIES.find(
                          (cat) => cat.toLowerCase() === c.name.toLowerCase()
                        )
                        if (matched) handleCategoryChange(matched)
                        setTasteModalOpen(false)
                      }}
                      className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#0072FF]"
                    >
                      <Check className="w-3.5 h-3.5 text-[#0072FF]" />
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {tasteSummary.tags.length > 0 && (
                <div className="pt-1.5 border-t border-[#E6EAF2] dark:border-slate-700/70 flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#0072FF] dark:text-sky-400 font-medium">
                  {tasteSummary.tags.map((t) => (
                    <span key={t.name}>{t.name}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  resetReelsBehaviorProfile(user?.id)
                  setAnchoredOrderIds([])
                  showToast('Suggested content reset')
                  setTasteModalOpen(false)
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-rose-400 hover:text-rose-600"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Suggested Feed</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnchoredOrderIds([])
                  setTasteModalOpen(false)
                  showToast('For You feed refreshed')
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Apply & Refresh
              </button>
            </div>
          </div>
        </div>
      )}

      <ReportModal
        open={Boolean(reportTarget)}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(res) => {
          showToast(res.duplicate ? 'Report already submitted' : 'Report submitted confidentially')
        }}
      />
    </div>
  )
}
