import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Loader2,
  MapPin,
  Music,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import {
  FILTER_CSS,
  addStoryReply,
  deleteUserStory,
  fetchStoryVisitors,
  formatInstagramShortTime,
  getStorySlideDurationMs,
  loadVideoObjectUrlFromIdb,
  markStorySlidesSeen,
  toggleStorySlideLike,
  type StoryVisitorEntry,
  type TravelStoryGroup,
} from '../lib/createStore'
import { musicPlayer } from '../lib/musicPlayer'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import { OFFICIAL_MARK_URL } from './TravelMateLogo'

const QUICK_REACTIONS = ['😂', '😮', '😍', '😢', '👏', '🔥', '🎉', '❤️']

export default function StoryViewerModal({
  groups,
  initialGroupId,
  viewerName,
  viewerHandle,
  onClose,
  onAddAnotherStory,
}: {
  groups: TravelStoryGroup[]
  initialGroupId: string | null
  viewerName: string
  viewerHandle: string
  onClose: () => void
  onAddAnotherStory: () => void
}) {
  const nav = useNavigate()
  const [groupIdx, setGroupIdx] = useState(0)
  const [slideIdx, setSlideIdx] = useState(0)
  const [progress, setProgress] = useState(0)
  const [holding, setHolding] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [inputFocused, setInputFocused] = useState(false)
  const [visitorsOpen, setVisitorsOpen] = useState(false)
  const [visitors, setVisitors] = useState<StoryVisitorEntry[]>([])
  const [loadingVisitors, setLoadingVisitors] = useState(false)
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null)
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null)
  const [floatingReactions, setFloatingReactions] = useState<
    Array<{ id: number; emoji: string; leftPct: number; delayMs: number }>
  >([])
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  const progressRef = useRef(0)
  const lastFrameRef = useRef<number | null>(null)
  const holdTimerRef = useRef<number | null>(null)
  const tapTimerRef = useRef<number | null>(null)
  const lastTapAtRef = useRef<number>(0)
  const gestureRef = useRef<{
    active: boolean
    startX: number
    startY: number
    startTime: number
    isLongPress: boolean
    axis: 'none' | 'x' | 'y'
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    isLongPress: false,
    axis: 'none',
  })

  useEffect(() => {
    if (!initialGroupId) return
    const idx = groups.findIndex((g) => g.groupId === initialGroupId)
    setGroupIdx(idx >= 0 ? idx : 0)
    setSlideIdx(0)
    progressRef.current = 0
    setProgress(0)
    setHolding(false)
    setVisitorsOpen(false)
    setDragOffset({ x: 0, y: 0 })
  }, [initialGroupId])

  const safeGroupIdx = Math.min(groupIdx, Math.max(0, groups.length - 1))
  const currentGroup = initialGroupId ? groups[safeGroupIdx] : undefined
  const safeSlideIdx = currentGroup
    ? Math.min(slideIdx, Math.max(0, currentGroup.slides.length - 1))
    : 0
  const currentSlide = currentGroup?.slides[safeSlideIdx]

  const prevGroup = safeGroupIdx > 0 ? groups[safeGroupIdx - 1] : null
  const nextGroup = safeGroupIdx < groups.length - 1 ? groups[safeGroupIdx + 1] : null

  useEffect(() => {
    if (!initialGroupId || !currentSlide) {
      musicPlayer.stop()
      return
    }
    markStorySlidesSeen([currentSlide.id])
    if (currentGroup?.isUserGroup) {
      let active = true
      setLoadingVisitors(true)
      void fetchStoryVisitors(currentSlide)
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
  }, [initialGroupId, currentSlide?.id, currentGroup?.isUserGroup, visitorsOpen])

  useEffect(() => {
    let revokedUrl: string | null = null
    let active = true
    if (!initialGroupId || !currentSlide || currentSlide.mediaType !== 'video') {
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
  }, [initialGroupId, currentSlide?.id, currentSlide?.mediaType, currentSlide?.videoUrl, currentSlide?.videoIdbKey])

  useEffect(() => {
    if (!initialGroupId || !currentSlide?.music || holding || inputFocused || visitorsOpen) {
      musicPlayer.stop()
      return
    }
    void musicPlayer.play(currentSlide.music, 0.7)
    return () => {
      musicPlayer.stop()
    }
  }, [initialGroupId, currentSlide?.id, holding, inputFocused, visitorsOpen])

  const resetProgress = () => {
    progressRef.current = 0
    setProgress(0)
    lastFrameRef.current = null
  }

  const goNextSlide = () => {
    if (!currentGroup) return
    if (safeSlideIdx < currentGroup.slides.length - 1) {
      setSlideIdx(safeSlideIdx + 1)
      resetProgress()
      return
    }
    if (safeGroupIdx < groups.length - 1) {
      setGroupIdx(safeGroupIdx + 1)
      setSlideIdx(0)
      resetProgress()
      return
    }
    musicPlayer.stop()
    onClose()
  }

  const goPrevSlide = () => {
    if (!currentGroup) return
    if (safeSlideIdx > 0) {
      setSlideIdx(safeSlideIdx - 1)
      resetProgress()
      return
    }
    if (safeGroupIdx > 0) {
      const targetPrev = groups[safeGroupIdx - 1]
      setGroupIdx(safeGroupIdx - 1)
      setSlideIdx(Math.max(0, targetPrev.slides.length - 1))
      resetProgress()
    } else {
      resetProgress()
    }
  }

  const jumpToGroup = (idx: number) => {
    if (idx < 0 || idx >= groups.length) {
      musicPlayer.stop()
      onClose()
      return
    }
    setGroupIdx(idx)
    setSlideIdx(0)
    resetProgress()
  }

  const slideDurationMs = getStorySlideDurationMs(currentSlide)

  // Buttery 60fps requestAnimationFrame timer for Instagram top segmented progress bar
  useEffect(() => {
    const isStopped = !initialGroupId || !currentSlide || holding || inputFocused || visitorsOpen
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
  }, [initialGroupId, currentSlide?.id, slideDurationMs, safeGroupIdx, safeSlideIdx, holding, inputFocused, visitorsOpen])

  useEffect(() => {
    if (!initialGroupId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (visitorsOpen) {
          setVisitorsOpen(false)
        } else {
          musicPlayer.stop()
          onClose()
        }
      } else if (e.key === 'ArrowRight' && !visitorsOpen) {
        goNextSlide()
      } else if (e.key === 'ArrowLeft' && !visitorsOpen) {
        goPrevSlide()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [initialGroupId, safeGroupIdx, safeSlideIdx, groups.length, inputFocused, visitorsOpen])

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current)
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current)
    }
  }, [])

  if (!initialGroupId || !currentGroup || !currentSlide) return null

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
    const text = `${currentGroup.label} · ${currentSlide.location || 'TravelMate Story'}: ${currentSlide.caption || ''}`.trim()
    try {
      if (navigator.share) {
        await navigator.share({ title: `${currentGroup.label} Story`, text })
        return
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        showToast('Link copied')
      }
    } catch {}
  }

  const handleDeleteCurrent = () => {
    const remainingInGroup = currentGroup.slides.length - 1
    deleteUserStory(currentSlide.id)
    if (remainingInGroup <= 0) {
      musicPlayer.stop()
      onClose()
    } else {
      setSlideIdx((prev) => Math.max(0, Math.min(prev, remainingInGroup - 1)))
      resetProgress()
    }
  }

  const handleOpenLinkedTrip = () => {
    if (!currentSlide.tripId) return
    musicPlayer.stop()
    onClose()
    nav(`/trip/${encodeURIComponent(currentSlide.tripId)}`, {
      state: currentGroup.isUserGroup
        ? { fromHome: true }
        : {
            fromHome: true,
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
    gestureRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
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

    // Vertical swipe down -> dismiss story viewer smoothly
    if (axis === 'y' && dy > 70) {
      musicPlayer.stop()
      onClose()
      return
    }

    // Horizontal swipe -> switch cleanly between user story rings
    if (axis === 'x' && Math.abs(dx) > 48) {
      if (dx < 0) {
        jumpToGroup(safeGroupIdx + 1)
      } else {
        jumpToGroup(safeGroupIdx > 0 ? safeGroupIdx - 1 : 0)
      }
      return
    }

    // Tap / double-tap detection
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
        spawnFloatingReaction('❤️')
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

  return (
    <div
      className="fixed inset-0 z-[1060] bg-[#1A1A1A] flex items-center justify-center p-0 sm:p-4 select-none overflow-hidden"
      onClick={() => {
        musicPlayer.stop()
        onClose()
      }}
    >
      {/* Desktop Top Brand & Close Controls (Instagram Web Story Stage) */}
      <div className="hidden sm:flex fixed top-5 left-6 items-center gap-2 z-30 pointer-events-none">
        <img
          src={OFFICIAL_MARK_URL}
          alt="TravelMate"
          className="w-7 h-7 object-contain"
        />
        <span className="text-white font-bold text-base tracking-tight">TravelMate</span>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          musicPlayer.stop()
          onClose()
        }}
        aria-label="Close stories"
        className="hidden sm:flex fixed top-5 right-6 z-30 w-10 h-10 rounded-full text-white/85 hover:text-white hover:bg-white/10 items-center justify-center cursor-pointer"
      >
        <X className="w-6 h-6" />
      </button>

      {/* Desktop Prev Story Thumbnail */}
      {prevGroup && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            jumpToGroup(safeGroupIdx - 1)
          }}
          aria-label={`View ${prevGroup.label} story`}
          className="hidden lg:flex relative w-[168px] h-[300px] mr-8 rounded-xl overflow-hidden bg-black opacity-50 hover:opacity-80 hover:scale-[1.03] transition-all cursor-pointer shrink-0 flex-col items-center justify-center shadow-2xl"
        >
          <img
            src={prevGroup.slides[0]?.image || prevGroup.avatar}
            alt={prevGroup.label}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/55" />
          <div className="relative z-10 flex flex-col items-center text-white px-3 text-center">
            <div
              className={`w-12 h-12 rounded-full mb-2 ${
                prevGroup.hasUnseen
                  ? 'p-[2px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                  : 'p-[1.5px] bg-[#737373]'
              }`}
            >
              <img
                src={prevGroup.avatar}
                alt={prevGroup.label}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover border-2 border-black"
              />
            </div>
            <span className="text-xs font-semibold truncate max-w-full">{prevGroup.label}</span>
            <span className="text-[11px] text-white/70 tabular-nums">
              {prevGroup.slides[0] ? formatInstagramShortTime(prevGroup.slides[0].createdAt) : ''}
            </span>
          </div>
        </button>
      )}

      {/* Main Active 9:16 Instagram Story Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(${dragScale})`,
          transition:
            dragOffset.x === 0 && dragOffset.y === 0
              ? 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)'
              : 'none',
        }}
        className="relative w-full h-full sm:h-[min(90vh,820px)] sm:w-auto sm:aspect-[9/16] sm:rounded-xl overflow-hidden bg-black flex flex-col justify-between shadow-2xl shrink-0"
      >
        {/* Background Media */}
        {currentSlide.mediaType === 'video' && activeVideoUrl ? (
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
            style={{ filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none' }}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        ) : (
          <img
            src={currentSlide.image}
            alt={currentSlide.caption || currentGroup.label}
            referrerPolicy="no-referrer"
            style={{ filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none' }}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        )}
        <div
          className={`absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/75 pointer-events-none transition-opacity duration-200 ${
            isCleanHold ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Interactive Swipe + Tap + Hold Surface */}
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

        {/* @Mention Friend Tag Pills */}
        {!isCleanHold && (currentSlide.taggedFriends || []).length > 0 && (
          <div className="absolute inset-0 z-20 pointer-events-none">
            {(currentSlide.taggedFriends || []).map((tag) => (
              <button
                key={tag.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  const target = tag.uid || tag.handle.replace(/^@+/, '').trim()
                  if (!target) return
                  musicPlayer.stop()
                  onClose()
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
          </div>
        )}

        {/* Floating Emoji Reactions Layer */}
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

        {/* Top Progress Bars & Instagram Header (hides completely on hold) */}
        <div
          className={`relative z-20 px-3 pt-3 pb-2 space-y-2.5 transition-opacity duration-200 ${
            isCleanHold ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="flex gap-[3px]">
            {currentGroup.slides.map((s, idx) => {
              const fillPct =
                idx < safeSlideIdx ? 100 : idx === safeSlideIdx ? Math.min(100, progress) : 0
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
                className="w-8 h-8 rounded-full object-cover border border-white/25 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-semibold truncate drop-shadow-xs">
                    {currentGroup.isUserGroup ? 'Your story' : currentGroup.label}
                  </span>
                  <span className="text-[12px] text-white/65 shrink-0 tabular-nums">
                    {formatInstagramShortTime(currentSlide.createdAt)}
                  </span>
                </div>
                {(currentSlide.music || currentSlide.location) && (
                  <div className="text-[11px] text-white/90 flex items-center gap-1.5 truncate">
                    {currentSlide.music && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <Music className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{currentSlide.music.title}</span>
                      </span>
                    )}
                    {currentSlide.music && currentSlide.location && (
                      <span aria-hidden="true" className="text-white/50">·</span>
                    )}
                    {currentSlide.location && (
                      <button
                        type="button"
                        onClick={handleOpenLinkedTrip}
                        className="inline-flex items-center gap-0.5 truncate hover:underline cursor-pointer"
                      >
                        <MapPin className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{currentSlide.location}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {currentGroup.isUserGroup && (
                <button
                  type="button"
                  onClick={() => {
                    musicPlayer.stop()
                    onClose()
                    onAddAnotherStory()
                  }}
                  title="Add another story"
                  aria-label="Add another story"
                  className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
              {currentSlide.isUserCreated && (
                <button
                  type="button"
                  onClick={handleDeleteCurrent}
                  title="Delete this story"
                  aria-label="Delete story"
                  className="w-8 h-8 rounded-full hover:bg-rose-500/70 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  musicPlayer.stop()
                  onClose()
                }}
                aria-label="Close story viewer"
                className="sm:hidden w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {currentSlide.stickerOverlay && (
            <div className="inline-block bg-black/45 backdrop-blur-xs text-white text-xs font-semibold px-2.5 py-1 rounded-md">
              {currentSlide.stickerOverlay}
            </div>
          )}
        </div>

        {/* Toast Notification */}
        {feedbackToast && (
          <div className="relative z-30 mx-auto px-4 py-1.5 rounded-full bg-white text-slate-900 text-xs font-bold shadow-lg">
            {feedbackToast}
          </div>
        )}

        {/* Instagram Minimal Bottom Bar (Reply Pill + Heart + Paper-Plane Share) */}
        <div
          className={`relative z-20 px-3.5 pb-4 pt-2 space-y-2.5 text-white transition-opacity duration-200 ${
            isCleanHold ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {currentSlide.caption && (
            <p className="text-[13px] font-medium leading-snug drop-shadow-xs line-clamp-2 text-white/95">
              {currentSlide.caption}
            </p>
          )}

          {/* Replies Preview when replies exist */}
          {currentSlide.replies && currentSlide.replies.length > 0 && (
            <div className="max-h-16 overflow-y-auto space-y-1 bg-black/40 rounded-lg px-2.5 py-1.5 text-xs">
              {currentSlide.replies.slice(-2).map((rep) => (
                <div key={rep.id} className="truncate">
                  <span className="font-semibold mr-1.5">{rep.authorName}</span>
                  <span className="text-white/85">{rep.text}</span>
                </div>
              ))}
            </div>
          )}

          {/* Quick Reactions Pop-up ONLY when reply field is focused (exact Instagram behavior) */}
          {inputFocused && (
            <div className="space-y-1.5 pb-1">
              <div className="text-[11px] font-medium text-white/75 text-center">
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

          {/* Reply Input + Heart + Send */}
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
                <Eye className="w-4 h-4 shrink-0" />
                <span className="tabular-nums">{visitors.length}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShareStory()}
                aria-label="Share story"
                className="w-9 h-9 flex items-center justify-center text-white cursor-pointer shrink-0 hover:opacity-80"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <div className="flex-1 flex items-center border border-white/45 bg-black/20 backdrop-blur-xs rounded-full px-4 py-2">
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
                  className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/75 outline-none"
                />
                {replyText.trim() && (
                  <button
                    type="button"
                    onClick={() => handleSendReply()}
                    aria-label="Send reply"
                    className="ml-2 text-xs font-semibold text-[#0095F6] hover:text-sky-300 cursor-pointer"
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
                className="w-9 h-9 flex items-center justify-center cursor-pointer transition-transform active:scale-125 shrink-0"
              >
                <Heart
                  className={`w-6 h-6 ${
                    currentSlide.likedByMe
                      ? 'fill-rose-500 text-rose-500'
                      : 'text-white'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => void handleShareStory()}
                aria-label="Share story"
                className="w-9 h-9 flex items-center justify-center text-white cursor-pointer shrink-0 hover:opacity-80"
              >
                <Send className="w-5 h-5" />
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
                  <div className="py-8 text-center text-xs text-white/60">No visitors</div>
                ) : (
                  visitors.map((v) => (
                    <button
                      key={v.visitorUid}
                      type="button"
                      onClick={() => {
                        setVisitorsOpen(false)
                        musicPlayer.stop()
                        onClose()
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

      {/* Desktop Next Story Thumbnail */}
      {nextGroup && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            jumpToGroup(safeGroupIdx + 1)
          }}
          aria-label={`View ${nextGroup.label} story`}
          className="hidden lg:flex relative w-[168px] h-[300px] ml-8 rounded-xl overflow-hidden bg-black opacity-50 hover:opacity-80 hover:scale-[1.03] transition-all cursor-pointer shrink-0 flex-col items-center justify-center shadow-2xl"
        >
          <img
            src={nextGroup.slides[0]?.image || nextGroup.avatar}
            alt={nextGroup.label}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/55" />
          <div className="relative z-10 flex flex-col items-center text-white px-3 text-center">
            <div
              className={`w-12 h-12 rounded-full mb-2 ${
                nextGroup.hasUnseen
                  ? 'p-[2px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                  : 'p-[1.5px] bg-[#737373]'
              }`}
            >
              <img
                src={nextGroup.avatar}
                alt={nextGroup.label}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover border-2 border-black"
              />
            </div>
            <span className="text-xs font-semibold truncate max-w-full">{nextGroup.label}</span>
            <span className="text-[11px] text-white/70 tabular-nums">
              {nextGroup.slides[0] ? formatInstagramShortTime(nextGroup.slides[0].createdAt) : ''}
            </span>
          </div>
        </button>
      )}

      {/* Desktop Story Card Side Nav Chevrons */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          goPrevSlide()
        }}
        aria-label="Previous story"
        className="hidden sm:flex fixed left-5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/80 hover:bg-white text-slate-900 items-center justify-center cursor-pointer shadow-lg"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          goNextSlide()
        }}
        aria-label="Next story"
        className="hidden sm:flex fixed right-5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/80 hover:bg-white text-slate-900 items-center justify-center cursor-pointer shadow-lg"
      >
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  )
}
