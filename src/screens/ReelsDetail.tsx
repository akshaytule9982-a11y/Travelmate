import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Compass,
  EyeOff,
  Flag,
  Heart,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { PostCommentsSheet } from '../components/PostCommentsSheet'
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
  markReelNotInterested,
  recordReelEngagement,
  recordReelImpression,
  recordReelWatchSession,
} from '../lib/reelsAlgorithm'

export default function ReelsDetail() {
  const nav = useNavigate()
  const { id } = useParams()
  const { user } = useAuth()

  const [localReels, setLocalReels] = useState<CreatedReel[]>(() => loadReels())
  const [remoteReelDocs, setRemoteReelDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const [loadingRemote, setLoadingRemote] = useState(Boolean(user?.id))
  const [feedInteractionTick, setFeedInteractionTick] = useState(0)
  const reels = useMemo(
    () => mergeLocalAndRemoteReels(localReels, remoteReelDocs, user?.id),
    [localReels, remoteReelDocs, user?.id]
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.id).following
  )
  const [videoSrc, setVideoSrc] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(true)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [showComments, setShowComments] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [playIndicator, setPlayIndicator] = useState<'play' | 'pause' | null>(null)
  const [heartBurstId, setHeartBurstId] = useState<number | null>(null)
  const [reportTarget, setReportTarget] = useState<ReportTargetDescriptor | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [viewerProfile, setViewerProfile] = useState({
    fullName: 'Traveler',
    username: 'traveler',
    avatarUrl: '',
    location: '',
  })
  const [playback, setPlayback] = useState<PlaybackState>(() => musicPlayer.getState())

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const tapTimerRef = useRef<number | null>(null)
  const lastTapAtRef = useRef(0)
  const touchStartYRef = useRef<number | null>(null)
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

  const activeIdx = useMemo(() => {
    const idx = reels.findIndex((r) => r.id === id)
    return idx >= 0 ? idx : id ? -1 : 0
  }, [reels, id])

  const reel = activeIdx >= 0 ? reels[activeIdx] || null : null

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr))
    }, 2000)
  }, [])

  useEffect(() => {
    const sync = () => setLocalReels(loadReels())
    const syncFeed = () => setFeedInteractionTick((v) => v + 1)
    const syncFollow = () => setFollowingList(loadLocalFollowState(user?.id).following)
    window.addEventListener('travelmate_reels_updated', sync)
    window.addEventListener('travelmate_feed_updated', syncFeed)
    window.addEventListener('travelmate_follow_updated', syncFollow)
    const unsubAudio = musicPlayer.subscribe(setPlayback)
    return () => {
      window.removeEventListener('travelmate_reels_updated', sync)
      window.removeEventListener('travelmate_feed_updated', syncFeed)
      window.removeEventListener('travelmate_follow_updated', syncFollow)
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
      setLoadingRemote(true)
      loadRemoteReelsForViewer(user.id)
        .then((docs) => {
          if (active) setRemoteReelDocs(docs)
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingRemote(false)
        })
    } else {
      setRemoteReelDocs([])
      setLoadingRemote(false)
    }
    return () => {
      active = false
    }
  }, [user])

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

    if (!reel) return
    if (reel.isRemoteShared) {
      void fetchSharedFeedComments(reel.id).catch(() => {})
    }
    recordReelImpression(user?.id, reel)
    watchSessionRef.current = {
      reel,
      startedAt: Date.now(),
      accumulatedMs: 0,
      recordedCompletion: false,
    }

    if (!isMuted && reel.music) {
      void musicPlayer.play(reel.music)
    } else {
      musicPlayer.stop()
    }

    return () => {
      flushWatchSession()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel?.id])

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

  useEffect(() => {
    let revokedUrl: string | null = null
    setVideoSrc(null)
    if (reel?.mediaType === 'video') {
      if (reel.videoIdbKey) {
        loadVideoObjectUrlFromIdb(reel.videoIdbKey).then((url) => {
          if (url) {
            revokedUrl = url
            setVideoSrc(url)
          }
        })
      } else if (reel.frames?.[0] && /^https?:\/\//i.test(reel.frames[0])) {
        setVideoSrc(reel.frames[0])
      }
    }
    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl)
    }
  }, [reel?.id, reel?.mediaType, reel?.videoIdbKey, reel?.frames])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = isMuted
    if (isPlaying) {
      void v.play().catch(() => {})
    } else {
      v.pause()
    }
  }, [isPlaying, isMuted, videoSrc])

  useEffect(() => {
    if (!reel || !isPlaying) return
    if (reel.mediaType === 'video' && videoSrc) return

    const duration = Math.max(8, reel.durationSec || 20)
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 0.25
        const sess = watchSessionRef.current
        if (next >= duration * 0.75 && sess.reel?.id === reel.id && !sess.recordedCompletion) {
          sess.recordedCompletion = true
          recordReelWatchSession(user?.id, reel, duration * 750, duration, { completed: true })
        }
        if (next >= duration) {
          if (sess.reel?.id === reel.id) {
            recordReelWatchSession(user?.id, reel, duration * 1000, duration, { replayed: true })
          }
          return 0
        }
        return next
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [reel, isPlaying, videoSrc, user?.id])

  const goRelative = useCallback(
    (delta: number) => {
      const target = reels[activeIdx + delta]
      if (target) nav(`/reels/${encodeURIComponent(target.id)}`, { replace: true })
    },
    [reels, activeIdx, nav]
  )

  useEffect(() => {
    if (showComments || shareOpen || moreMenuOpen) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        goRelative(1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        goRelative(-1)
      } else if (e.key === ' ') {
        e.preventDefault()
        setIsPlaying((p) => !p)
      } else if (e.key === 'Escape') {
        nav('/reels')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showComments, shareOpen, moreMenuOpen, goRelative, nav])

  if (!reel) {
    if (loadingRemote) {
      return (
        <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-6 gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#00C6FF]" />
        </div>
      )
    }
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-6 gap-4">
        <p className="text-sm">Reel not found.</p>
        <button
          type="button"
          onClick={() => nav('/reels')}
          className="min-h-[42px] px-5 rounded-xl bg-[#0072FF] text-xs font-bold cursor-pointer"
        >
          Back to Reels
        </button>
      </div>
    )
  }

  const duration = Math.max(8, reel.durationSec || 20)
  const frames = reel.frames?.length ? reel.frames : [DESTINATION_COVERS.defaultMountain]
  const frameIdx =
    frames.length > 1
      ? Math.min(frames.length - 1, Math.floor((elapsedSec / duration) * frames.length))
      : 0
  const activeFrame = frames[frameIdx] || frames[0]
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / duration) * 100))

  const isFollowed = isFollowingEntry(followingList, {
    uid: reel.authorId,
    username: reel.authorHandle,
  })

  const isOwner = isReelOwnedByViewer(reel, user?.id)

  const handleLike = (forceLikeOnly = false) => {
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
  }

  const handleSave = () => {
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
  }

  const handleFollow = async () => {
    if (isOwner) return
    const nextFollowed = !isFollowed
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
  }

  const handleCopyLink = async () => {
    const shareUrl = `${window.location.origin}/reels/${encodeURIComponent(reel.id)}`
    const ok = await copyTextWithFallback(shareUrl)
    if (ok) {
      recordReelEngagement(user?.id, reel, 'share')
      showToast('Link copied')
    } else {
      showToast('Could not copy link')
    }
  }

  const handleDeleteCurrentReel = () => {
    setMoreMenuOpen(false)
    if (localReels.some((r) => r.id === reel.id)) {
      setLocalReels(deleteReel(reel.id))
    }
    if (reel.isRemoteShared) {
      void deleteSharedFeedItem(reel.id)
      setRemoteReelDocs((prev) => prev.filter((d) => d.id !== reel.id))
    }
    showToast('Reel deleted')
    nav('/reels')
  }

  void feedInteractionTick

  const handleStageTap = () => {
    const now = Date.now()
    if (now - lastTapAtRef.current < 280) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current)
        tapTimerRef.current = null
      }
      lastTapAtRef.current = 0
      handleLike(true)
      setHeartBurstId(now)
      window.setTimeout(() => setHeartBurstId(null), 700)
      return
    }
    lastTapAtRef.current = now
    tapTimerRef.current = window.setTimeout(() => {
      setIsPlaying((prev) => {
        const next = !prev
        setPlayIndicator(next ? 'play' : 'pause')
        window.setTimeout(() => setPlayIndicator(null), 550)
        return next
      })
      tapTimerRef.current = null
    }, 240)
  }

  return (
    <div
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? null
      }}
      onTouchEnd={(e) => {
        if (touchStartYRef.current === null) return
        const delta = touchStartYRef.current - (e.changedTouches[0]?.clientY ?? 0)
        touchStartYRef.current = null
        if (delta > 50) goRelative(1)
        else if (delta < -50) goRelative(-1)
      }}
      className="h-[calc(100dvh-80px)] w-full bg-black dark:bg-black flex items-center justify-center relative overflow-hidden select-none"
    >
      {/* Centered 9:16 Stage on Desktop, Full Viewport on Mobile */}
      <div className="relative w-full max-w-[460px] h-full bg-black dark:bg-black overflow-hidden sm:rounded-3xl sm:my-3 sm:h-[calc(100%-24px)]">
        <div onClick={handleStageTap} className="absolute inset-0 cursor-pointer">
          {reel.mediaType === 'video' && videoSrc ? (
            <video
              ref={videoRef}
              src={videoSrc}
              poster={reel.coverFrame || reel.frames?.[0]}
              playsInline
              loop
              muted={isMuted}
              onTimeUpdate={(e) => setElapsedSec(e.currentTarget.currentTime)}
              style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
              className="h-full w-full object-cover"
            />
          ) : (
            <img
              key={`${reel.id}-${frameIdx}`}
              src={activeFrame}
              alt={reel.caption || reel.title || 'Reel'}
              style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
              className={`h-full w-full object-cover transition-transform duration-[4000ms] ease-out ${
                isPlaying ? 'scale-105' : 'scale-100'
              }`}
            />
          )}
        </div>

        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/45 pointer-events-none" />

        {toastMsg && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-semibold shadow-lg pointer-events-none">
            {toastMsg}
          </div>
        )}

        {playIndicator && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
            <div className="w-16 h-16 rounded-full bg-black/55 text-white flex items-center justify-center">
              {playIndicator === 'pause' ? (
                <Pause className="w-7 h-7" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-0.5" />
              )}
            </div>
          </div>
        )}

        {heartBurstId && (
          <div
            key={heartBurstId}
            className="absolute left-1/2 top-1/2 pointer-events-none z-20 ig-heart-burst"
          >
            <Heart className="w-24 h-24 fill-[#FF3040] text-[#FF3040] drop-shadow-2xl" />
          </div>
        )}

        {/* Top Bar */}
        <div className="absolute top-3.5 left-3.5 right-3.5 flex justify-between items-center z-10 gap-2">
          <button
            type="button"
            onClick={() => nav('/reels')}
            aria-label="Back to Reels"
            className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-xs text-white flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const nextMuted = !isMuted
                setIsMuted(nextMuted)
                if (!nextMuted && reel.music) {
                  void musicPlayer.play(reel.music)
                  recordReelEngagement(user?.id, reel, 'audio_listen')
                } else {
                  musicPlayer.stop()
                }
              }}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-xs text-white flex items-center justify-center cursor-pointer"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#00C6FF]" />}
            </button>
            <button
              type="button"
              onClick={() => nav('/create?tab=reel')}
              className="min-h-[40px] px-3.5 rounded-full bg-black/50 backdrop-blur-xs text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New</span>
            </button>
          </div>
        </div>

        {/* Bottom Left Metadata & Scrubber */}
        <div className="absolute bottom-0 left-0 right-16 p-4 z-10 text-white space-y-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                recordReelEngagement(user?.id, reel, 'profile_visit')
                nav(`/user/${encodeURIComponent(reel.authorId || reel.authorHandle.replace(/^@/, ''))}`)
              }}
              className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden">
                {reel.authorAvatar ? (
                  <img src={reel.authorAvatar} alt={reel.authorName} className="w-full h-full object-cover" />
                ) : (
                  reel.authorName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate hover:underline">
                  {reel.authorHandle} · {formatInstagramShortTime(reel.createdAt)}
                </div>
                {reel.location && (
                  <div className="text-[11px] text-white/75 truncate flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#00C6FF] shrink-0" />
                    <span>{reel.location}</span>
                  </div>
                )}
              </div>
            </button>
            {!isOwner && (
              <button
                type="button"
                onClick={() => void handleFollow()}
                className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  isFollowed ? 'bg-white/20 text-white' : 'bg-white text-slate-900'
                }`}
              >
                {isFollowed ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          {reel.caption && (
            <p className="text-white/95 text-[13px] leading-snug line-clamp-3">{reel.caption}</p>
          )}
          {reel.hashtags && reel.hashtags.length > 0 && (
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
                    onClick={() => nav(`/user/${encodeURIComponent(clean)}`)}
                    className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    @{clean}
                  </button>
                )
              })}
            </div>
          )}

          {reel.music && (() => {
            const isCurrent = playback.trackId === reel.music.id
            const isTrackPlaying = isCurrent && playback.status === 'playing'
            const isTrackLoading = isCurrent && playback.status === 'loading'
            return (
              <button
                type="button"
                onClick={() => {
                  if (isTrackPlaying) {
                    setIsMuted(true)
                    musicPlayer.stop()
                  } else {
                    setIsMuted(false)
                    void musicPlayer.play(reel.music!)
                    recordReelEngagement(user?.id, reel, 'audio_listen')
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                  isTrackPlaying ? 'bg-[#0072FF] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {isTrackLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : isTrackPlaying ? (
                  <Pause className="w-3 h-3 shrink-0" />
                ) : (
                  <Play className="w-3 h-3 shrink-0 fill-current" />
                )}
                <Music className="w-3 h-3 shrink-0" />
                <span className="truncate max-w-[165px]">
                  {reel.music.title}
                  {formatMusicClipLabel(reel.music) ? ` · ${formatMusicClipLabel(reel.music)}` : ''}
                </span>
              </button>
            )
          })()}

          <div>
            <div
              role="slider"
              aria-label="Reel timeline"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={Math.round(elapsedSec)}
              tabIndex={0}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                if (rect.width > 0) {
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                  setElapsedSec(ratio * duration)
                  if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                    videoRef.current.currentTime = ratio * videoRef.current.duration
                  }
                }
              }}
              className="h-2.5 flex items-center cursor-pointer"
            >
              <div className="w-full h-1 bg-white/30 rounded-full overflow-hidden">
                <div className="h-full bg-white rounded-full" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
            <div className="flex justify-between text-[10px] text-white/75 tabular-nums">
              <span>{formatSecToMMSS(elapsedSec)}</span>
              <span>{formatSecToMMSS(duration)}</span>
            </div>
          </div>
        </div>

        {/* Right Action Rail */}
        <div className="absolute bottom-16 right-2.5 flex flex-col gap-3 z-10 items-center text-white">
          <button
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => goRelative(-1)}
            aria-label="Previous reel"
            className="w-10 h-10 rounded-full bg-black/40 flex items-center justify-center disabled:opacity-30 cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={activeIdx >= reels.length - 1}
            onClick={() => goRelative(1)}
            aria-label="Next reel"
            className="w-10 h-10 rounded-full bg-black/40 flex items-center justify-center disabled:opacity-30 cursor-pointer mb-1"
          >
            <ChevronDown className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => handleLike(false)}
            aria-label="Like reel"
            className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer"
          >
            <Heart
              className={`w-6 h-6 ${reel.likedByMe ? 'fill-rose-500 text-rose-500' : 'text-white'}`}
            />
            <span className="text-[11px] mt-0.5 tabular-nums">{reel.likesCount.toLocaleString()}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowComments(true)}
            aria-label="Comments"
            className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer"
          >
            <MessageCircle className="w-6 h-6" />
            <span className="text-[11px] mt-0.5 tabular-nums">{reel.comments?.length || 0}</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            aria-label="Save reel"
            className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer"
          >
            <Bookmark
              className={`w-6 h-6 ${reel.bookmarked ? 'fill-[#00C6FF] text-[#00C6FF]' : 'text-white'}`}
            />
            <span className="text-[11px] mt-0.5">{reel.bookmarked ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            aria-label="Share reel"
            className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center cursor-pointer"
          >
            <Send className="w-6 h-6" />
          </button>

          <button
            type="button"
            onClick={() => setMoreMenuOpen(true)}
            aria-label="More options"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
          >
            <MoreHorizontal className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Full Comments Sheet */}
      <PostCommentsSheet
        open={showComments}
        onClose={() => setShowComments(false)}
        postLocation={reel.location || ''}
        postAuthorHandle={reel.authorHandle}
        postAuthorUid={reel.authorId}
        postAuthorAvatar={reel.authorAvatar}
        postCaption={reel.caption}
        postCreatedAt={reel.createdAt}
        comments={reel.comments || []}
        allowComments={reel.allowComments}
        isPostOwner={isOwner}
        viewerUid={user?.id}
        viewerName={viewerProfile.fullName}
        viewerHandle={`@${viewerProfile.username}`}
        viewerAvatar={viewerProfile.avatarUrl}
        onAddComment={(text, replyToHandle) => {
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
        }}
        onLikeComment={(commentId) => {
          if (reel.isRemoteShared) {
            const target = (reel.comments || []).find((c) => c.id === commentId)
            toggleRemoteSharedCommentLike(reel.id, commentId, target?.likesCount || 0)
          } else {
            setLocalReels(toggleReelCommentLike(reel.id, commentId))
          }
          setFeedInteractionTick((v) => v + 1)
        }}
        onDeleteComment={(commentId) => {
          if (reel.isRemoteShared) {
            deleteRemoteSharedComment(reel.id, commentId)
          } else {
            setLocalReels(deleteReelComment(reel.id, commentId))
          }
          setFeedInteractionTick((v) => v + 1)
        }}
        onReportComment={(comment) => {
          if (!comment.authorUid) return
          setReportTarget({
            targetType: 'comment',
            targetId: comment.id,
            targetUid: comment.authorUid,
            parentContextId: reel.id,
            displayLabel: `Comment by ${comment.authorHandle || comment.authorName}`,
          })
        }}
        onToggleAllowComments={() => {
          if (reel.isRemoteShared) {
            toggleRemoteSharedAllowComments(reel.id, !reel.allowComments)
          } else {
            setLocalReels(toggleReelAllowComments(reel.id))
          }
          setFeedInteractionTick((v) => v + 1)
        }}
      />

      {/* Real TravelMate Send Reel Sheet */}
      <ShareReelModal
        open={shareOpen}
        reel={reel}
        viewer={{
          uid: user?.id || 'guest',
          fullName: viewerProfile.fullName,
          username: viewerProfile.username,
          avatarUrl: viewerProfile.avatarUrl,
        }}
        onClose={() => setShareOpen(false)}
        onShared={() => recordReelEngagement(user?.id, reel, 'share')}
        onNotify={showToast}
        onPlanTrip={(location) => nav('/planner', { state: { destination: location } })}
      />

      {/* More Sheet */}
      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-4 space-y-2"
          >
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false)
                void handleCopyLink()
              }}
              className="w-full min-h-[46px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white cursor-pointer text-left"
            >
              <Link2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Copy link</span>
            </button>

            <button
              type="button"
              onClick={() => {
                markReelNotInterested(user?.id, reel)
                setMoreMenuOpen(false)
                showToast("We'll show fewer reels like this")
                if (activeIdx < reels.length - 1) goRelative(1)
                else nav('/reels')
              }}
              className="w-full min-h-[46px] px-3.5 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 text-sm font-semibold text-rose-600 cursor-pointer text-left"
            >
              <EyeOff className="w-4 h-4 shrink-0" />
              <span>Not interested</span>
            </button>

            {reel.location && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  nav('/planner', { state: { destination: reel.location } })
                }}
                className="w-full min-h-[46px] px-3.5 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 text-sm font-semibold text-slate-900 dark:text-white cursor-pointer text-left"
              >
                <Compass className="w-4 h-4 text-[#0072FF] shrink-0" />
                <span>Plan trip to {reel.location}</span>
              </button>
            )}

            {!isOwner && reel.authorId && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setReportTarget({
                    targetType: 'reel',
                    targetId: reel.id,
                    targetUid: reel.authorId!,
                    displayLabel: reel.title || `${reel.authorHandle}'s reel`,
                  })
                }}
                className="w-full min-h-[46px] px-3.5 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 text-sm font-semibold text-rose-600 cursor-pointer text-left"
              >
                <Flag className="w-4 h-4 shrink-0" />
                <span>Report reel</span>
              </button>
            )}

            {isOwner && (
              <button
                type="button"
                onClick={handleDeleteCurrentReel}
                className="w-full min-h-[46px] px-3.5 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-3 text-sm font-semibold text-rose-600 cursor-pointer text-left"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete reel</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMoreMenuOpen(false)}
              className="w-full min-h-[44px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              Close
            </button>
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
