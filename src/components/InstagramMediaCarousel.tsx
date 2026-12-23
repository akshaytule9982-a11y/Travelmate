import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Heart,
  Loader2,
  Music,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  FILTER_CSS,
  type AspectRatioPreset,
  type FilterPreset,
  type MusicTrackInfo,
  type TemplatePreset,
  type TextOverlayConfig,
} from '../lib/createStore'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import type { MediaSlide } from '../lib/sharedFeed'

export function CarouselDots({
  count,
  active,
  onSelect,
}: {
  count: number
  active: number
  onSelect: (index: number) => void
}) {
  if (count <= 1) return null
  return (
    <div
      className="flex items-center justify-center gap-1.5"
      role="tablist"
      aria-label="Slide pagination"
    >
      {Array.from({ length: count }).map((_, idx) => {
        const isActive = idx === active
        const dist = Math.abs(idx - active)
        const scaleClass =
          count > 5 && dist >= 3 ? 'scale-75 opacity-50' : 'scale-100'
        return (
          <button
            key={idx}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={`Slide ${idx + 1} of ${count}`}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(idx)
            }}
            className={`w-1.5 h-1.5 rounded-full transition-all duration-200 cursor-pointer ${scaleClass} ${
              isActive
                ? 'bg-[#0072FF] w-2 h-2 shadow-[0_0_6px_rgba(0,114,255,0.45)]'
                : 'bg-slate-300 dark:bg-slate-600 hover:bg-slate-400'
            }`}
          />
        )
      })}
    </div>
  )
}

export default function InstagramMediaCarousel({
  photos,
  mediaItems,
  alt,
  activeIndex,
  onIndexChange,
  aspectRatio,
  filter,
  template,
  textOverlay,
  stickerOverlay,
  taggedPeople,
  music,
  isCardActive = true,
  isAudioPlaying,
  isAudioLoading,
  isAudioMuted,
  onToggleAudio,
  onDoubleTapLike,
  onOpenLightbox,
  onTagClick,
}: {
  photos?: string[]
  mediaItems?: MediaSlide[]
  alt: string
  activeIndex: number
  onIndexChange: (index: number) => void
  aspectRatio: AspectRatioPreset
  filter: FilterPreset
  template: TemplatePreset
  textOverlay?: TextOverlayConfig
  stickerOverlay?: string
  taggedPeople?: string[]
  music?: MusicTrackInfo
  isCardActive?: boolean
  isAudioPlaying?: boolean
  isAudioLoading?: boolean
  isAudioMuted?: boolean
  onToggleAudio?: () => void
  onDoubleTapLike: () => void
  onOpenLightbox: () => void
  onTagClick?: (handle: string) => void
}) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const tapTimerRef = useRef<number | null>(null)
  const lastTapAtRef = useRef<number>(0)
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({})
  const isTouchActiveRef = useRef(false)
  const touchGestureRef = useRef<{ x: number; y: number; moved: boolean }>({
    x: 0,
    y: 0,
    moved: false,
  })
  const pointerDragRef = useRef<{
    active: boolean
    startX: number
    startScrollLeft: number
    moved: boolean
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false })

  const [burstKey, setBurstKey] = useState(0)
  const [showCounter, setShowCounter] = useState(true)
  const [showTags, setShowTags] = useState(false)
  const [mediaErrors, setMediaErrors] = useState<Record<number, boolean>>({})

  const slides: MediaSlide[] = useMemo(() => {
    if (mediaItems && mediaItems.length > 0) return mediaItems
    if (photos && photos.length > 0) {
      return photos.map((url) => ({ type: 'image' as const, url }))
    }
    return [{ type: 'image', url: DESTINATION_COVERS.defaultMountain }]
  }, [mediaItems, photos])

  const safeIdx = Math.max(0, Math.min(activeIndex, slides.length - 1))

  const aspectClass =
    aspectRatio === '1:1'
      ? 'aspect-square'
      : aspectRatio === '16:9'
        ? 'aspect-video'
        : 'aspect-[4/5]'

  // Keep scroll track aligned when parent changes activeIndex (e.g., dot tap or lightbox sync),
  // without interrupting an active finger swipe or mouse drag.
  useEffect(() => {
    if (isTouchActiveRef.current || pointerDragRef.current.active) return
    const el = trackRef.current
    if (!el || !el.clientWidth) return
    const targetLeft = safeIdx * el.clientWidth
    if (Math.abs(el.scrollLeft - targetLeft) > 8) {
      el.scrollTo({ left: targetLeft, behavior: 'smooth' })
    }
  }, [safeIdx])

  // Auto-play visible video slide muted & pause inactive video slides
  useEffect(() => {
    slides.forEach((slide, idx) => {
      if (slide.type !== 'video') return
      const video = videoRefs.current[idx]
      if (!video) return
      if (isCardActive && idx === safeIdx) {
        video.muted = true
        void video.play().catch(() => {})
      } else {
        try {
          video.pause()
        } catch {}
      }
    })
  }, [slides, safeIdx, isCardActive])

  // Auto-fade the 1/N slide counter gently after 2.6s
  useEffect(() => {
    if (slides.length <= 1) return
    setShowCounter(true)
    const timer = window.setTimeout(() => setShowCounter(false), 2600)
    return () => window.clearTimeout(timer)
  }, [safeIdx, slides.length])

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current)
    }
  }, [])

  const scrollToSlide = (targetIdx: number) => {
    const wrapped =
      slides.length > 0
        ? ((targetIdx % slides.length) + slides.length) % slides.length
        : 0
    onIndexChange(wrapped)
    const el = trackRef.current
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: wrapped * el.clientWidth, behavior: 'smooth' })
    }
    setShowCounter(true)
  }

  const handleTrackScroll = () => {
    const el = trackRef.current
    if (!el || el.clientWidth <= 0) return
    const nextIdx = Math.round(el.scrollLeft / el.clientWidth)
    const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx))
    if (clamped !== safeIdx) {
      onIndexChange(clamped)
    }
  }

  const handleMediaClick = () => {
    if (pointerDragRef.current.moved || touchGestureRef.current.moved) {
      pointerDragRef.current.moved = false
      touchGestureRef.current.moved = false
      return
    }
    const now = Date.now()
    if (now - lastTapAtRef.current < 270) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current)
        tapTimerRef.current = null
      }
      lastTapAtRef.current = 0
      setBurstKey((k) => k + 1)
      onDoubleTapLike()
      return
    }
    lastTapAtRef.current = now
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null
      onOpenLightbox()
    }, 260)
  }

  return (
    <div
      className={
        template === 'polaroid'
          ? 'mx-4 mb-2 p-2.5 pb-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50'
          : template === 'postcard'
            ? 'mx-4 mb-2 p-1.5 rounded-2xl border border-dashed border-[#0072FF]/50'
            : ''
      }
    >
      <div
        className={`relative w-full ${aspectClass} max-h-[540px] bg-slate-100 dark:bg-slate-800 overflow-hidden group select-none ${
          template === 'polaroid' || template === 'postcard' ? 'rounded-xl' : ''
        }`}
        onMouseEnter={() => slides.length > 1 && setShowCounter(true)}
      >
        {/* Horizontal Swipeable Scroll-Snap Track */}
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return
            isTouchActiveRef.current = true
            touchGestureRef.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
              moved: false,
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length !== 1) return
            const dx = Math.abs(e.touches[0].clientX - touchGestureRef.current.x)
            const dy = Math.abs(e.touches[0].clientY - touchGestureRef.current.y)
            if (dx > 8 || dy > 8) {
              touchGestureRef.current.moved = true
            }
          }}
          onTouchEnd={() => {
            isTouchActiveRef.current = false
          }}
          onTouchCancel={() => {
            isTouchActiveRef.current = false
          }}
          onMouseDown={(e) => {
            if (isTouchActiveRef.current || slides.length <= 1 || !trackRef.current) return
            pointerDragRef.current = {
              active: true,
              startX: e.clientX,
              startScrollLeft: trackRef.current.scrollLeft,
              moved: false,
            }
          }}
          onMouseMove={(e) => {
            if (!pointerDragRef.current.active || !trackRef.current) return
            const delta = e.clientX - pointerDragRef.current.startX
            if (Math.abs(delta) > 6) {
              pointerDragRef.current.moved = true
              trackRef.current.scrollLeft = pointerDragRef.current.startScrollLeft - delta
            }
          }}
          onMouseUp={() => {
            if (!pointerDragRef.current.active || !trackRef.current) return
            pointerDragRef.current.active = false
            if (pointerDragRef.current.moved) {
              const w = trackRef.current.clientWidth || 1
              const target = Math.round(trackRef.current.scrollLeft / w)
              scrollToSlide(target)
            }
          }}
          onMouseLeave={() => {
            if (pointerDragRef.current.active && trackRef.current) {
              pointerDragRef.current.active = false
              if (pointerDragRef.current.moved) {
                const w = trackRef.current.clientWidth || 1
                scrollToSlide(Math.round(trackRef.current.scrollLeft / w))
              }
            }
          }}
          onClick={handleMediaClick}
          className="w-full h-full flex overflow-x-auto snap-x snap-mandatory no-scrollbar cursor-pointer"
          style={{
            touchAction: 'pan-x pan-y',
            WebkitOverflowScrolling: 'touch',
            overscrollBehaviorX: 'contain',
          }}
        >
          {slides.map((slide, idx) => (
            <div
              key={`${idx}-${slide.type}-${slide.url.slice(0, 28)}`}
              className="w-full h-full shrink-0 snap-center snap-always relative"
            >
              {mediaErrors[idx] ? (
                <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950 flex flex-col items-center justify-center p-6 text-center text-white">
                  <span className="text-sm font-bold">{alt}</span>
                  <span className="text-xs text-white/65 mt-1">Slide {idx + 1}</span>
                </div>
              ) : slide.type === 'video' ? (
                <video
                  ref={(el) => {
                    videoRefs.current[idx] = el
                  }}
                  src={slide.url}
                  poster={slide.poster}
                  playsInline
                  muted
                  loop
                  preload="metadata"
                  onError={() => setMediaErrors((prev) => ({ ...prev, [idx]: true }))}
                  style={{ filter: FILTER_CSS[filter || 'original']?.css || 'none' }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={slide.url}
                  alt={`${alt} slide ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => setMediaErrors((prev) => ({ ...prev, [idx]: true }))}
                  style={{ filter: FILTER_CSS[filter || 'original']?.css || 'none' }}
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          ))}
        </div>

        {/* Double-Tap Animated Instagram Heart Burst */}
        {burstKey > 0 && (
          <div
            key={burstKey}
            className="pointer-events-none absolute left-1/2 top-1/2 z-30 ig-heart-burst drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
          >
            <Heart className="w-24 h-24 text-white fill-rose-500 stroke-white stroke-[1.5]" />
          </div>
        )}

        {/* Mood Sticker Overlay */}
        {stickerOverlay && (
          <div className="pointer-events-none absolute top-3 left-3 z-20 bg-black/65 backdrop-blur-xs text-white text-xs font-semibold px-3 py-1.5 rounded-lg">
            {stickerOverlay}
          </div>
        )}

        {/* Text Overlay */}
        {textOverlay?.text && (
          <div
            className={`pointer-events-none absolute inset-x-4 z-20 text-center px-3 py-1.5 rounded-lg bg-black/45 text-sm font-bold ${
              textOverlay.position === 'top'
                ? 'top-3'
                : textOverlay.position === 'center'
                  ? 'top-1/2 -translate-y-1/2'
                  : 'bottom-10'
            }`}
            style={{ color: textOverlay.color || '#FFFFFF' }}
          >
            {textOverlay.text}
          </div>
        )}

        {/* Top-Right Slide Counter Pill (1/N) */}
        {slides.length > 1 && (
          <div
            className={`pointer-events-none absolute top-3 right-3 z-20 px-2.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-sm text-white text-[11px] font-bold tabular-nums tracking-tight transition-opacity duration-300 ${
              showCounter ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'
            }`}
          >
            {safeIdx + 1}/{slides.length}
          </div>
        )}

        {/* Bottom-Left Tagged Travelers Badge */}
        {taggedPeople && taggedPeople.length > 0 && (
          <div
            className="absolute bottom-3 left-3 z-20 flex flex-col items-start gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            {showTags && (
              <div className="flex flex-wrap gap-1.5 max-w-[260px]">
                {taggedPeople.map((person) => (
                  <button
                    key={person}
                    type="button"
                    onClick={() => onTagClick?.(person)}
                    className="px-2.5 py-1 rounded-lg bg-slate-950/85 text-white text-[11px] font-semibold shadow-lg backdrop-blur-sm hover:bg-[#0072FF] transition-colors cursor-pointer"
                  >
                    {person}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowTags((s) => !s)}
              aria-label="Show tagged travelers"
              aria-expanded={showTags}
              className="w-7 h-7 rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer shadow-sm"
            >
              <User className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Bottom-Right Post Soundtrack Audio Toggle */}
        {music && onToggleAudio && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onToggleAudio()
            }}
            aria-label={isAudioPlaying ? 'Mute post music' : 'Play post music'}
            className={`absolute bottom-3 right-3 z-20 h-7 px-2.5 rounded-full text-white text-[11px] font-medium flex items-center gap-1.5 backdrop-blur-sm cursor-pointer shadow-sm max-w-[195px] transition-colors ${
              isAudioPlaying && !isAudioMuted
                ? 'bg-slate-950/85 border border-sky-400/50'
                : 'bg-slate-950/75 hover:bg-slate-950/90'
            }`}
          >
            {isAudioLoading ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0 text-[#38BDF8]" />
            ) : isAudioPlaying && !isAudioMuted ? (
              <Volume2 className="w-3 h-3 shrink-0 text-[#38BDF8]" />
            ) : (
              <VolumeX className="w-3 h-3 shrink-0 text-white/80" />
            )}
            <Music className="w-3 h-3 shrink-0 text-[#38BDF8]" />
            <span className="truncate">{music.title}</span>
          </button>
        )}
      </div>
    </div>
  )
}
