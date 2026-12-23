import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  MapPin,
  Music,
  Pause,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import {
  loadUnifiedFeaturedCompletedTrips,
  loadUnifiedUserCompletedTrips,
} from '../lib/tripStorage'
import { loadTripPhotos } from '../components/TripPhotosTab'
import { askTravelAI } from '../hooks/useTravelAI'
import JournalMusicPanel from '../components/JournalMusicPanel'
import JournalLooksPanel from '../components/JournalLooksPanel'
import { runWithMediaPermission } from '../lib/permissions'
import {
  AspectMode,
  DEFAULT_MUSIC,
  DEFAULT_OVERLAYS,
  DEFAULT_VISUALS,
  DurationWeight,
  FilmGrade,
  JournalProject,
  JournalScene,
  MotionPreset,
  MusicTrackConfig,
  OverlaySettings,
  VisualAdjustments,
  normalizeJournalProject
} from '../utils/journalTypes'
import {
  ScheduledAudioHandle,
  computeWaveformPeaks,
  loadTripAudioBlob,
  saveTripAudioBlob,
  scheduleBufferTrack,
  scheduleSynthesizedSoundscape
} from '../utils/journalAudio'
import {
  autoAddTripToJournal,
  buildAutoProjectSkeleton,
  buildAutoScenesForTrip,
  pickSmartTrendingTrackForTrip,
  syncAllCompletedTripsToJournals
} from '../utils/journalAutoDirector'

const VIDEO_DURATION_SEC = 30
const INTRO_DUR_SEC = 3.5
const OUTRO_DUR_SEC = 3.5
const BODY_DUR_SEC = VIDEO_DURATION_SEC - INTRO_DUR_SEC - OUTRO_DUR_SEC
const FPS = 30

const MOOD_TAGS = ['', 'Sunrise', 'Summit', 'Road Trip', 'Local Food', 'Heritage', 'Coastal', 'Nightlife']

type StudioTool = 'music' | 'clips' | 'looks' | 'notes'

function getJournalStorageKey(tripId: string): string {
  return `travelmate_digital_journal_v1_${tripId}`
}

function getNotesStorageKey(tripId: string): string {
  return `travelmate_trip_notes_${tripId}`
}

function normalizeTripId(trip: any): string {
  return String(trip?.id || trip?.destination || trip?.title || 'trip')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
}

function getTripDaysCount(trip: any, fallback = 4): number {
  if (typeof trip?.daysCount === 'number' && trip.daysCount > 0) return trip.daysCount
  if (typeof trip?.days === 'number' && trip.days > 0) return trip.days
  if (Array.isArray(trip?.itinerary) && trip.itinerary.length > 0) return trip.itinerary.length
  if (Array.isArray(trip?.days) && trip.days.length > 0) return trip.days.length
  return fallback
}

function loadCompletedTripsList(syncMissing = false): any[] {
  const userCompleted = loadUnifiedUserCompletedTrips()
  if (syncMissing && userCompleted.length > 0) {
    syncAllCompletedTripsToJournals(userCompleted, { preloadLatestAudio: false })
  }
  const registryTrips = loadUnifiedFeaturedCompletedTrips()
  const seen = new Set<string>()
  const combined: any[] = []

  for (const t of [...userCompleted, ...registryTrips]) {
    const id = String(t?.id || t?.destination || t?.title || '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    combined.push(t)
  }
  return combined
}

function buildDefaultProject(trip: any): JournalProject {
  const tripId = String(trip?.id || trip?.destination || 'trip')
  const normId = normalizeTripId(trip)
  let savedMainNote = ''
  try {
    savedMainNote =
      localStorage.getItem(getNotesStorageKey(tripId)) ||
      localStorage.getItem(getNotesStorageKey(normId)) ||
      ''
  } catch {
    savedMainNote = ''
  }

  const userPhotos = [
    ...loadTripPhotos(tripId),
    ...(normId !== tripId ? loadTripPhotos(normId) : [])
  ]

  const stops: any[] = Array.isArray(trip?.stops) ? trip.stops : []
  const rawDays: any[] =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : []

  const scenes: JournalScene[] = []

  if (stops.length > 0) {
    stops.slice(0, 6).forEach((s, idx) => {
      const matchingDay = rawDays.find(d => Number(d?.day) === Number(s?.day)) || rawDays[idx]
      const actText = Array.isArray(matchingDay?.activities)
        ? matchingDay.activities.slice(0, 2).join(' · ')
        : Array.isArray(matchingDay?.main)
          ? matchingDay.main.slice(0, 2).join(' · ')
          : ''
      scenes.push({
        id: `scene-${idx}-${Date.now()}`,
        dayLabel: `Day ${s?.day || idx + 1}`,
        title: String(s?.name || `Stop ${idx + 1}`),
        location: String(trip?.destination || trip?.country || ''),
        note: String(
          matchingDay?.tip || actText || trip?.description || `${s?.name}`
        ).slice(0, 140),
        image: userPhotos[idx]?.url || s?.image || trip?.coverImage,
        motion: 'auto',
        durationWeight: 1,
        scrim: 'standard'
      })
    })
  } else if (rawDays.length > 0) {
    rawDays.slice(0, 6).forEach((d, idx) => {
      const actText = Array.isArray(d?.activities)
        ? d.activities.slice(0, 2).join(' · ')
        : Array.isArray(d?.main)
          ? d.main.slice(0, 2).join(' · ')
          : ''
      scenes.push({
        id: `scene-${idx}-${Date.now()}`,
        dayLabel: `Day ${d?.day || idx + 1}`,
        title: String(d?.title || `Day ${idx + 1}`),
        location: String(trip?.destination || trip?.country || ''),
        note: String(d?.tip || actText || `${trip?.destination || trip?.title}`).slice(0, 140),
        image: userPhotos[idx]?.url || trip?.coverImage,
        motion: 'auto',
        durationWeight: 1,
        scrim: 'standard'
      })
    })
  } else {
    scenes.push({
      id: `scene-0-${Date.now()}`,
      dayLabel: 'Day 1',
      title: String(trip?.destination || trip?.title || 'Journey'),
      location: String(trip?.country || ''),
      note: savedMainNote || String(trip?.description || ''),
      image: userPhotos[0]?.url || trip?.coverImage,
      motion: 'auto',
      durationWeight: 1,
      scrim: 'standard'
    })
  }

  return {
    storyTitle: String(trip?.title || trip?.destination || 'Journey'),
    mainNote: savedMainNote || String(trip?.description || ''),
    grade: 'warm',
    aspect: '9:16',
    visuals: { ...DEFAULT_VISUALS },
    overlays: { ...DEFAULT_OVERLAYS },
    music: { ...DEFAULT_MUSIC },
    scenes,
    updatedAt: new Date().toISOString()
  }
}

function loadJournalProject(trip: any): JournalProject {
  const tripId = String(trip?.id || trip?.destination || 'trip')
  const autoBase = buildAutoProjectSkeleton(trip)
  try {
    const raw = localStorage.getItem(getJournalStorageKey(tripId))
    if (raw) {
      const parsed = JSON.parse(raw)
      const normalized = normalizeJournalProject(parsed, autoBase)
      if (normalized.autoGenerated) {
        return {
          ...autoBase,
          music: normalized.music,
          autoAddedAt: normalized.autoAddedAt,
          updatedAt: normalized.updatedAt
        }
      }
      return normalized
    }
  } catch {
    // Fallback
  }
  const ensured = autoAddTripToJournal(trip, { preloadAudio: false })
  return ensured?.project || autoBase
}

function compressFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      const img = new Image()
      img.onload = () => {
        const maxDim = 1080
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(dataUrl)
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.onerror = () => resolve(dataUrl)
      img.src = dataUrl
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = word
      if (lines.length >= maxLines) break
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current)
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'
  }
  return lines
}

function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, Math.min(VIDEO_DURATION_SEC, Math.floor(seconds)))
  const s = String(clamped).padStart(2, '0')
  return `00:${s}`
}

interface SceneTimelineSegment {
  scene: JournalScene
  index: number
  startSec: number
  endSec: number
  durationSec: number
}

function computeSceneSegments(scenes: JournalScene[]): SceneTimelineSegment[] {
  const weights = scenes.map(s => Math.max(0.5, Number(s.durationWeight) || 1))
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1
  let cursor = INTRO_DUR_SEC
  return scenes.map((scene, index) => {
    const durationSec = (weights[index] / totalWeight) * BODY_DUR_SEC
    const startSec = cursor
    const endSec = cursor + durationSec
    cursor = endSec
    return { scene, index, startSec, endSec, durationSec }
  })
}

function SafeThumb({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src || failed) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 text-white/60">
        <ImageIcon className="w-5 h-5" />
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  )
}

export default function DigitalTravelJournalsScreen({
  onBack,
  initialTripId
}: {
  onBack: () => void
  initialTripId?: string
}) {
  const [completedTrips, setCompletedTrips] = useState<any[]>(() => loadCompletedTripsList(true))
  const [selectedTripId, setSelectedTripId] = useState<string>(() => {
    if (initialTripId) return String(initialTripId)
    return String(completedTrips[0]?.id || '')
  })

  useEffect(() => {
    if (initialTripId) {
      setSelectedTripId(String(initialTripId))
    }
  }, [initialTripId])

  useEffect(() => {
    const syncTrips = () => setCompletedTrips(loadCompletedTripsList(true))
    window.addEventListener('travelmate_trips_updated', syncTrips)
    window.addEventListener('storage', syncTrips)
    return () => {
      window.removeEventListener('travelmate_trips_updated', syncTrips)
      window.removeEventListener('storage', syncTrips)
    }
  }, [])

  const selectedTrip = useMemo(
    () => completedTrips.find(t => String(t?.id) === selectedTripId) || completedTrips[0] || null,
    [completedTrips, selectedTripId]
  )

  const tripId = String(selectedTrip?.id || selectedTrip?.destination || 'trip')

  const [project, setProject] = useState<JournalProject>(() =>
    selectedTrip ? loadJournalProject(selectedTrip) : buildDefaultProject({})
  )

  // Watch vs Customize mode (Watch mode is default so auto-generated film is immediately ready)
  const [isCustomizing, setIsCustomizing] = useState(false)
  const [autoGenerating, setAutoGenerating] = useState(false)

  // Desktop side panel active tab + Mobile bottom sheet open state
  const [activeTool, setActiveTool] = useState<StudioTool>('music')
  const [mobileSheetTool, setMobileSheetTool] = useState<StudioTool | null>(null)

  const [savedNotice, setSavedNotice] = useState(false)
  const [aiPolishing, setAiPolishing] = useState(false)
  const [aiCaptioning, setAiCaptioning] = useState(false)

  // Playback & video export state
  const [playing, setPlaying] = useState(false)
  const [currentTimeSec, setCurrentTimeSec] = useState(0)
  const [muted, setMuted] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [renderPct, setRenderPct] = useState(0)
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null)
  const [showExportModal, setShowExportModal] = useState(false)
  const [assetTick, setAssetTick] = useState(0)

  // Music audio buffer & waveform state
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null)
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([])
  const [audioLoading, setAudioLoading] = useState(false)

  // Add scene quick inputs
  const [newSceneDay, setNewSceneDay] = useState('')
  const [newSceneTitle, setNewSceneTitle] = useState('')
  const [newSceneNote, setNewSceneNote] = useState('')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const imgCacheRef = useRef<Map<string, HTMLImageElement | 'loading' | 'error'>>(new Map())
  const audioCtxRef = useRef<AudioContext | null>(null)
  const activeAudioHandleRef = useRef<ScheduledAudioHandle | null>(null)
  const sceneFileInputRef = useRef<HTMLInputElement | null>(null)
  const uploadTargetSceneIdRef = useRef<string | null>(null)
  const exportCancelRef = useRef<boolean>(false)
  const manualMusicOverrideRef = useRef<string | null>(null)
  const currentTimeRef = useRef<number>(0)
  currentTimeRef.current = currentTimeSec

  const savedTripPhotos = useMemo(() => {
    const norm = normalizeTripId(selectedTrip)
    return [...loadTripPhotos(tripId), ...(norm !== tripId ? loadTripPhotos(norm) : [])]
  }, [tripId, selectedTrip])

  // Switch trip cleanly + auto-generate video & trending song from photos + TravelAI behavior
  useEffect(() => {
    if (!selectedTrip) return
    let cancelled = false
    manualMusicOverrideRef.current = null
    setPlaying(false)
    setCurrentTimeSec(0)
    setShowExportModal(false)
    if (recordedVideoUrl) {
      URL.revokeObjectURL(recordedVideoUrl)
      setRecordedVideoUrl(null)
    }
    const loaded = loadJournalProject(selectedTrip)
    setProject(loaded)
    setAudioBuffer(null)
    setWaveformPeaks([])

    const hydrateOrAutoDirect = async () => {
      if (loaded.music.sourceType === 'upload' || loaded.music.sourceType === 'catalog') {
        setAudioLoading(true)
        try {
          let blob = await loadTripAudioBlob(`travelmate_journal_audio_${tripId}`)
          if (!blob && loaded.music.sourceType === 'catalog' && loaded.music.previewUrl) {
            const res = await fetch(
              `/api/music/stream?url=${encodeURIComponent(loaded.music.previewUrl)}`
            )
            if (res.ok) blob = await res.blob()
          }
          if (blob && !cancelled) {
            const arr = await blob.arrayBuffer()
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
            const ctx = new AudioCtx()
            const decoded = await ctx.decodeAudioData(arr)
            await ctx.close()
            if (!cancelled) {
              setAudioBuffer(decoded)
              setWaveformPeaks(computeWaveformPeaks(decoded, 90))
            }
          }
        } catch {
          // Ignore restore error
        } finally {
          if (!cancelled) setAudioLoading(false)
        }
        return
      }

      // If auto-generated project doesn't have a trending track assigned yet, pick one automatically!
      if (loaded.autoGenerated && loaded.music.sourceType === 'preset') {
        setAutoGenerating(true)
        setAudioLoading(true)
        try {
          const match = await pickSmartTrendingTrackForTrip(selectedTrip)
          if (!match || cancelled || manualMusicOverrideRef.current === tripId) return
          const arr = await match.blob.arrayBuffer()
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
          const ctx = new AudioCtx()
          const decoded = await ctx.decodeAudioData(arr)
          await ctx.close()
          if (cancelled || manualMusicOverrideRef.current === tripId) return

          await saveTripAudioBlob(`travelmate_journal_audio_${tripId}`, match.blob)
          if (cancelled || manualMusicOverrideRef.current === tripId) return
          const peaks = computeWaveformPeaks(decoded, 90)
          const dur = Math.round(decoded.duration * 10) / 10
          const smartStart = dur > 90 ? Math.round(dur * 0.28 * 10) / 10 : 0

          setAudioBuffer(decoded)
          setWaveformPeaks(peaks)

          const nextProj: JournalProject = {
            ...loaded,
            music: {
              ...loaded.music,
              sourceType: 'catalog',
              trackId: match.track.id,
              title: match.track.title,
              artist: match.track.artist,
              languageLabel: match.languageLabel,
              artworkUrl: match.track.artworkUrl,
              previewUrl: match.track.previewUrl,
              durationSec: dur,
              trimStartSec: smartStart,
              clipDurationSec: Math.min(30, Math.max(5, dur))
            },
            autoGenerated: true,
            updatedAt: new Date().toISOString()
          }
          setProject(nextProj)
          try {
            localStorage.setItem(getJournalStorageKey(tripId), JSON.stringify(nextProj))
          } catch {}
        } catch {
          // Fallback to built-in cultural score silently
        } finally {
          if (!cancelled) {
            setAutoGenerating(false)
            setAudioLoading(false)
          }
        }
      }
    }

    hydrateOrAutoDirect()

    // Also listen for background auto-journal audio completion while viewing this trip
    const handleJournalUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ tripId?: string }>)?.detail
      if (detail?.tripId && detail.tripId !== tripId) return
      const refreshed = loadJournalProject(selectedTrip)
      setProject(prev => {
        if (
          prev.updatedAt === refreshed.updatedAt &&
          prev.music.sourceType === refreshed.music.sourceType &&
          prev.music.trackId === refreshed.music.trackId
        ) {
          return prev
        }
        return refreshed
      })
      if (
        (refreshed.music.sourceType === 'catalog' || refreshed.music.sourceType === 'upload') &&
        !cancelled
      ) {
        loadTripAudioBlob(`travelmate_journal_audio_${tripId}`)
          .then(async blob => {
            if (!blob || cancelled) return
            const arr = await blob.arrayBuffer()
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
            const ctx = new AudioCtx()
            const decoded = await ctx.decodeAudioData(arr)
            await ctx.close()
            if (!cancelled) {
              setAudioBuffer(decoded)
              setWaveformPeaks(computeWaveformPeaks(decoded, 90))
            }
          })
          .catch(() => {})
      }
    }
    window.addEventListener('travelmate_journals_updated', handleJournalUpdated)

    return () => {
      cancelled = true
      window.removeEventListener('travelmate_journals_updated', handleJournalUpdated)
    }
  }, [tripId])

  const persistProject = useCallback(
    (next: JournalProject, keepAutoFlag = false) => {
      const savedNext: JournalProject = keepAutoFlag ? next : { ...next, autoGenerated: false }
      setProject(savedNext)
      try {
        localStorage.setItem(getJournalStorageKey(tripId), JSON.stringify(savedNext))
        localStorage.setItem(getNotesStorageKey(tripId), savedNext.mainNote)
      } catch {
        // Ignore storage errors
      }
    },
    [tripId]
  )

  const handleAutoRegenerate = async () => {
    if (!selectedTrip || autoGenerating) return
    setPlaying(false)
    setAutoGenerating(true)
    setAudioLoading(true)
    try {
      const skeleton = buildAutoProjectSkeleton(selectedTrip)
      const freshScenes = buildAutoScenesForTrip(selectedTrip)
      const match = await pickSmartTrendingTrackForTrip(selectedTrip, project.music.trackId)

      let nextMusic = skeleton.music
      if (match) {
        const arr = await match.blob.arrayBuffer()
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
        const ctx = new AudioCtx()
        const decoded = await ctx.decodeAudioData(arr)
        await ctx.close()

        await saveTripAudioBlob(`travelmate_journal_audio_${tripId}`, match.blob)
        const peaks = computeWaveformPeaks(decoded, 90)
        const dur = Math.round(decoded.duration * 10) / 10
        const smartStart = dur > 90 ? Math.round(dur * 0.28 * 10) / 10 : 0
        setAudioBuffer(decoded)
        setWaveformPeaks(peaks)
        nextMusic = {
          ...skeleton.music,
          sourceType: 'catalog',
          trackId: match.track.id,
          title: match.track.title,
          artist: match.track.artist,
          languageLabel: match.languageLabel,
          artworkUrl: match.track.artworkUrl,
          previewUrl: match.track.previewUrl,
          durationSec: dur,
          trimStartSec: smartStart,
          clipDurationSec: Math.min(30, Math.max(5, dur))
        }
      }

      const regenerated: JournalProject = {
        ...skeleton,
        scenes: freshScenes,
        music: nextMusic,
        autoGenerated: true,
        updatedAt: new Date().toISOString()
      }
      persistProject(regenerated, true)
      setCurrentTimeSec(0)
      setPlaying(true)
    } catch {
      // Keep current project on network hiccup
    } finally {
      setAutoGenerating(false)
      setAudioLoading(false)
    }
  }

  const handleManualSaveNote = () => {
    persistProject({ ...project, updatedAt: new Date().toISOString() })
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 1500)
  }

  const getCanvasImage = useCallback((url?: string): HTMLImageElement | null => {
    if (!url) return null
    const cache = imgCacheRef.current
    const cached = cache.get(url)
    if (cached === 'error' || cached === 'loading') return null
    if (cached) return cached

    cache.set(url, 'loading')
    const img = new Image()
    if (!url.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => {
      cache.set(url, img)
      setAssetTick(t => t + 1)
    }
    img.onerror = () => {
      cache.set(url, 'error')
      setAssetTick(t => t + 1)
    }
    img.src = url
    return null
  }, [])

  useEffect(() => {
    project.scenes.forEach(s => {
      if (s.image) getCanvasImage(s.image)
    })
    if (selectedTrip?.coverImage) getCanvasImage(selectedTrip.coverImage)
  }, [project.scenes, selectedTrip?.coverImage, getCanvasImage])

  const dims =
    project.aspect === '9:16'
      ? { w: 540, h: 960 }
      : project.aspect === '16:9'
        ? { w: 960, h: 540 }
        : { w: 720, h: 720 }

  const sceneSegments = useMemo(() => computeSceneSegments(project.scenes), [project.scenes])

  const activeSegmentIndex = useMemo(() => {
    if (currentTimeSec < INTRO_DUR_SEC) return -1
    if (currentTimeSec >= INTRO_DUR_SEC + BODY_DUR_SEC) return sceneSegments.length
    const idx = sceneSegments.findIndex(
      seg => currentTimeSec >= seg.startSec && currentTimeSec < seg.endSec
    )
    return idx >= 0 ? idx : Math.max(0, sceneSegments.length - 1)
  }, [currentTimeSec, sceneSegments])

  const activeVisualSrc =
    activeSegmentIndex >= 0 && activeSegmentIndex < project.scenes.length
      ? project.scenes[activeSegmentIndex]?.image || selectedTrip?.coverImage
      : project.scenes[0]?.image || selectedTrip?.coverImage

  // Render exact timestamp tSec (0..30s) on Canvas
  const drawCinemaFrame = useCallback(
    (ctx: CanvasRenderingContext2D, W: number, H: number, tSec: number) => {
      const clampedT = Math.max(0, Math.min(VIDEO_DURATION_SEC, tSec))
      const grade = project.grade
      const visuals = project.visuals || DEFAULT_VISUALS
      const overlays = project.overlays || DEFAULT_OVERLAYS
      const scenes = project.scenes.length > 0 ? project.scenes : buildDefaultProject(selectedTrip).scenes
      const segments = computeSceneSegments(scenes)

      ctx.fillStyle = grade === 'noir' ? '#09090B' : grade === 'crisp' ? '#0B1324' : '#120E0B'
      ctx.fillRect(0, 0, W, H)

      const buildFilterString = (): string => {
        const b = (visuals.brightness / 100).toFixed(2)
        const c = (visuals.contrast / 100).toFixed(2)
        const s = (visuals.saturation / 100).toFixed(2)
        if (grade === 'noir') return `grayscale(100%) brightness(${b}) contrast(${Number(c) * 1.12})`
        if (grade === 'crisp') return `brightness(${b}) contrast(${Number(c) * 1.04}) saturate(${s})`
        if (grade === 'golden') return `sepia(0.28) brightness(${Number(b) * 1.04}) contrast(${c}) saturate(${Number(s) * 1.18})`
        if (grade === 'fujifilm') return `brightness(${b}) contrast(${Number(c) * 0.96}) saturate(${Number(s) * 0.95}) hue-rotate(-6deg)`
        if (grade === 'teal-amber') return `brightness(${b}) contrast(${Number(c) * 1.08}) saturate(${Number(s) * 1.12})`
        return `sepia(0.16) brightness(${b}) contrast(${c}) saturate(${Number(s) * 1.08})`
      }

      const drawPhotoCover = (
        img: HTMLImageElement | null,
        scale: number,
        panX: number,
        panY: number,
        alpha: number,
        idxSeed: number
      ) => {
        ctx.save()
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
        ctx.filter = buildFilterString()

        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const imgRatio = img.naturalWidth / img.naturalHeight
          const boxRatio = W / H
          let drawW = W * scale
          let drawH = H * scale
          if (imgRatio > boxRatio) {
            drawH = H * scale
            drawW = drawH * imgRatio
          } else {
            drawW = W * scale
            drawH = drawW / imgRatio
          }
          const dx = (W - drawW) / 2 + panX
          const dy = (H - drawH) / 2 + panY
          ctx.drawImage(img, dx, dy, drawW, drawH)
        } else {
          const palettes = [
            ['#1E293B', '#0F172A', '#334155'],
            ['#292524', '#1C1917', '#44403C'],
            ['#172554', '#0F172A', '#1E3A8A'],
            ['#312E81', '#1E1B4B', '#3730A3']
          ]
          const pal = palettes[idxSeed % palettes.length]
          const grad = ctx.createLinearGradient(0, 0, W, H)
          grad.addColorStop(0, pal[0])
          grad.addColorStop(0.55, pal[1])
          grad.addColorStop(1, pal[2])
          ctx.fillStyle = grad
          ctx.fillRect(0, 0, W, H)
        }
        ctx.restore()

        if (grade === 'teal-amber') {
          ctx.save()
          ctx.globalAlpha = 0.16 * alpha
          const splitGrad = ctx.createLinearGradient(0, 0, W, H)
          splitGrad.addColorStop(0, '#0D9488')
          splitGrad.addColorStop(1, '#D97706')
          ctx.fillStyle = splitGrad
          ctx.fillRect(0, 0, W, H)
          ctx.restore()
        }
      }

      const titleFontFamily =
        overlays.typography === 'modern'
          ? '"Plus Jakarta Sans", sans-serif'
          : overlays.typography === 'classic'
            ? '"JetBrains Mono", monospace'
            : '"Playfair Display", Georgia, serif'
      const bodyFontFamily = '"Plus Jakarta Sans", sans-serif'

      if (clampedT < INTRO_DUR_SEC) {
        const p = clampedT / INTRO_DUR_SEC
        const coverImg = getCanvasImage(scenes[0]?.image || selectedTrip?.coverImage)
        drawPhotoCover(coverImg, 1.06 + p * 0.06, -10 * p, 0, 0.58, 0)

        const scrim = ctx.createLinearGradient(0, 0, 0, H)
        scrim.addColorStop(0, 'rgba(0,0,0,0.62)')
        scrim.addColorStop(0.5, 'rgba(0,0,0,0.45)')
        scrim.addColorStop(1, 'rgba(0,0,0,0.88)')
        ctx.fillStyle = scrim
        ctx.fillRect(0, 0, W, H)

        const fade = p < 0.2 ? p / 0.2 : p > 0.82 ? (1 - p) / 0.18 : 1
        ctx.save()
        ctx.globalAlpha = Math.max(0, Math.min(1, fade))
        ctx.textAlign = 'center'

        ctx.fillStyle = grade === 'warm' || grade === 'golden' ? '#FDE68A' : '#93C5FD'
        ctx.font = `600 ${Math.round(W * 0.025)}px ${bodyFontFamily}`
        const metaLine = [
          String(selectedTrip?.country || 'Journey'),
          `${getTripDaysCount(selectedTrip, scenes.length)} Days`,
          String(selectedTrip?.startDate || 'Completed')
        ]
          .filter(Boolean)
          .join('  ·  ')
        ctx.fillText(metaLine, W / 2, H * 0.41)

        ctx.fillStyle = '#FFFFFF'
        ctx.font = `700 ${Math.round(W * 0.066)}px ${titleFontFamily}`
        const titleLines = wrapCanvasText(ctx, project.storyTitle, W * 0.82, 2)
        titleLines.forEach((line, i) => {
          ctx.fillText(line, W / 2, H * 0.49 + i * Math.round(W * 0.078))
        })

        ctx.fillStyle = 'rgba(255,255,255,0.78)'
        ctx.font = `500 ${Math.round(W * 0.026)}px ${bodyFontFamily}`
        const routeText = String(
          overlays.creatorHandle.trim()
            ? `${selectedTrip?.route || selectedTrip?.destination || ''}  ·  ${overlays.creatorHandle.trim()}`
            : selectedTrip?.route || selectedTrip?.destination || ''
        )
        const routeLines = wrapCanvasText(ctx, routeText, W * 0.78, 1)
        if (routeLines[0]) {
          ctx.fillText(routeLines[0], W / 2, H * 0.65)
        }
        ctx.restore()
      } else if (clampedT < INTRO_DUR_SEC + BODY_DUR_SEC) {
        const seg =
          segments.find(s => clampedT >= s.startSec && clampedT < s.endSec) ||
          segments[segments.length - 1]
        const idx = seg.index
        const scene = seg.scene
        const nextScene = segments[idx + 1]?.scene
        const localT = Math.max(0, Math.min(1, (clampedT - seg.startSec) / seg.durationSec))

        const computeMotion = (preset: MotionPreset | undefined, p: number, seed: number) => {
          const eff =
            preset && preset !== 'auto'
              ? preset
              : (['zoom-in', 'pan-right', 'zoom-out', 'pan-left'][seed % 4] as MotionPreset)
          if (eff === 'still') return { scale: 1.03, px: 0, py: 0 }
          if (eff === 'zoom-out') return { scale: 1.13 - p * 0.09, px: 0, py: (p - 0.5) * 10 }
          if (eff === 'pan-left') return { scale: 1.08, px: (0.5 - p) * 32, py: 0 }
          if (eff === 'pan-right') return { scale: 1.08, px: (p - 0.5) * 32, py: 0 }
          return { scale: 1.02 + p * 0.1, px: (seed % 2 === 0 ? 1 : -1) * (p - 0.5) * 18, py: (p - 0.5) * -12 }
        }

        const motion = computeMotion(scene.motion, localT, idx)
        const currImg = getCanvasImage(scene.image || selectedTrip?.coverImage)

        const transStart = overlays.transition === 'whip' ? 0.88 : 0.82
        if (nextScene && localT > transStart) {
          const transP = (localT - transStart) / (1 - transStart)
          const ease = 1 - Math.pow(1 - transP, 3)
          const nextImg = getCanvasImage(nextScene.image || selectedTrip?.coverImage)

          if (overlays.transition === 'slide') {
            drawPhotoCover(currImg, motion.scale, motion.px - W * 0.28 * ease, motion.py, 1 - ease * 0.35, idx)
            drawPhotoCover(nextImg, 1.04, W * (1 - ease), 0, 1, idx + 1)
          } else if (overlays.transition === 'zoom') {
            drawPhotoCover(currImg, motion.scale + ease * 0.16, motion.px, motion.py, 1 - ease, idx)
            drawPhotoCover(nextImg, 1.12 - ease * 0.08, 0, 0, ease, idx + 1)
          } else if (overlays.transition === 'whip') {
            drawPhotoCover(currImg, motion.scale, motion.px - W * 0.65 * ease, motion.py, 1 - ease, idx)
            drawPhotoCover(nextImg, 1.04, W * 0.65 * (1 - ease), 0, ease, idx + 1)
          } else {
            drawPhotoCover(currImg, motion.scale, motion.px, motion.py, 1, idx)
            drawPhotoCover(nextImg, 1.02, 0, 0, ease, idx + 1)
          }
        } else {
          drawPhotoCover(currImg, motion.scale, motion.px, motion.py, 1, idx)
        }

        const deep = scene.scrim === 'deep'
        const scrim = ctx.createLinearGradient(0, H * 0.38, 0, H)
        scrim.addColorStop(0, 'rgba(0,0,0,0)')
        scrim.addColorStop(0.55, deep ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.48)')
        scrim.addColorStop(1, deep ? 'rgba(0,0,0,0.95)' : 'rgba(0,0,0,0.88)')
        ctx.fillStyle = scrim
        ctx.fillRect(0, H * 0.38, W, H * 0.62)

        const topScrim = ctx.createLinearGradient(0, 0, 0, H * 0.18)
        topScrim.addColorStop(0, 'rgba(0,0,0,0.58)')
        topScrim.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = topScrim
        ctx.fillRect(0, 0, W, H * 0.18)

        const textAlpha = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? (1 - localT) / 0.12 : 1
        ctx.save()
        ctx.globalAlpha = Math.max(0, Math.min(1, textAlpha))

        const padX = Math.round(W * 0.065)
        const isCentered = overlays.alignment === 'center'
        const anchorX = isCentered ? W / 2 : padX
        ctx.textAlign = isCentered ? 'center' : 'left'

        if (overlays.showLocationStamp || overlays.showCounter) {
          const topParts: string[] = []
          if (overlays.showLocationStamp) {
            topParts.push(scene.dayLabel)
            if (scene.location?.trim()) topParts.push(scene.location.trim())
            if (scene.moodTag?.trim()) topParts.push(scene.moodTag.trim())
          }
          if (overlays.showCounter) {
            topParts.push(`${idx + 1} / ${scenes.length}`)
          }
          ctx.fillStyle = 'rgba(255,255,255,0.86)'
          ctx.font = `600 ${Math.round(W * 0.024)}px ${bodyFontFamily}`
          ctx.fillText(topParts.join('  ·  '), anchorX, Math.round(H * 0.085))
        }

        if (overlays.creatorHandle.trim() && !isCentered) {
          ctx.save()
          ctx.textAlign = 'right'
          ctx.fillStyle = 'rgba(255,255,255,0.68)'
          ctx.font = `500 ${Math.round(W * 0.021)}px ${bodyFontFamily}`
          ctx.fillText(overlays.creatorHandle.trim(), W - padX, Math.round(H * 0.085))
          ctx.restore()
        }

        const titleSize = Math.round(W * 0.047)
        const noteSize = Math.round(W * 0.028)
        ctx.font = `500 ${noteSize}px ${bodyFontFamily}`
        const noteLines = wrapCanvasText(ctx, scene.note || '', W - padX * 2, 3)

        const noteBlockH = noteLines.length * Math.round(noteSize * 1.42)
        const titleY = H - Math.round(H * 0.09) - noteBlockH - Math.round(titleSize * 0.55)

        ctx.fillStyle = '#FFFFFF'
        ctx.font = `700 ${titleSize}px ${titleFontFamily}`
        const titleLines = wrapCanvasText(ctx, scene.title, W - padX * 2, 1)
        if (titleLines[0]) {
          ctx.fillText(titleLines[0], anchorX, titleY)
        }

        ctx.fillStyle = 'rgba(255,255,255,0.9)'
        ctx.font = `400 ${noteSize}px ${bodyFontFamily}`
        noteLines.forEach((line, lIdx) => {
          ctx.fillText(
            line,
            anchorX,
            titleY + Math.round(titleSize * 0.92) + lIdx * Math.round(noteSize * 1.42)
          )
        })

        ctx.restore()
      } else {
        const p = (clampedT - INTRO_DUR_SEC - BODY_DUR_SEC) / OUTRO_DUR_SEC
        const lastImg = getCanvasImage(scenes[scenes.length - 1]?.image || selectedTrip?.coverImage)
        drawPhotoCover(lastImg, 1.12 - p * 0.04, 0, 0, 0.35 * (1 - p * 0.5), scenes.length)

        ctx.fillStyle = 'rgba(8, 10, 15, 0.76)'
        ctx.fillRect(0, 0, W, H)

        const fadeOut = p > 0.84 ? Math.max(0, (1 - p) / 0.16) : Math.min(1, p / 0.2)
        ctx.save()
        ctx.globalAlpha = fadeOut
        ctx.textAlign = 'center'

        ctx.fillStyle = grade === 'warm' || grade === 'golden' ? '#FDE68A' : '#93C5FD'
        ctx.font = `600 ${Math.round(W * 0.025)}px ${bodyFontFamily}`
        ctx.fillText('Journal Note', W / 2, H * 0.34)

        ctx.fillStyle = '#FFFFFF'
        ctx.font = `500 ${Math.round(W * 0.036)}px ${titleFontFamily}`
        const reflectionLines = wrapCanvasText(ctx, project.mainNote || project.storyTitle, W * 0.78, 4)
        reflectionLines.forEach((line, i) => {
          ctx.fillText(line, W / 2, H * 0.43 + i * Math.round(W * 0.052))
        })

        const footerParts = [
          String(selectedTrip?.destination || project.storyTitle),
          overlays.creatorHandle.trim() || 'TravelMate'
        ].filter(Boolean)
        ctx.fillStyle = 'rgba(255,255,255,0.72)'
        ctx.font = `500 ${Math.round(W * 0.023)}px ${bodyFontFamily}`
        ctx.fillText(footerParts.join('  ·  '), W / 2, H * 0.74)

        if (overlays.showMusicCredit && project.music.sourceType !== 'none') {
          ctx.fillStyle = 'rgba(255,255,255,0.52)'
          ctx.font = `500 ${Math.round(W * 0.021)}px ${bodyFontFamily}`
          const credit = `♪ ${project.music.title} — ${project.music.artist}`
          const creditLines = wrapCanvasText(ctx, credit, W * 0.78, 1)
          if (creditLines[0]) {
            ctx.fillText(creditLines[0], W / 2, H * 0.79)
          }
        }
        ctx.restore()
      }

      if (visuals.vignette > 0) {
        ctx.save()
        const vig = ctx.createRadialGradient(
          W / 2,
          H / 2,
          Math.min(W, H) * 0.3,
          W / 2,
          H / 2,
          Math.max(W, H) * 0.74
        )
        vig.addColorStop(0, 'rgba(0,0,0,0)')
        vig.addColorStop(1, `rgba(0,0,0,${(visuals.vignette / 100) * 0.78})`)
        ctx.fillStyle = vig
        ctx.fillRect(0, 0, W, H)
        ctx.restore()
      }

      if (visuals.filmGrain) {
        ctx.save()
        ctx.fillStyle = 'rgba(255,255,255,0.045)'
        const frameSeed = Math.floor(clampedT * 24)
        for (let i = 0; i < 90; i++) {
          const x = (i * 73 + frameSeed * 197) % W
          const y = (i * 139 + frameSeed * 313) % H
          ctx.fillRect(x, y, 1.5, 1.5)
        }
        ctx.restore()
      }
    },
    [project, selectedTrip, getCanvasImage]
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawCinemaFrame(ctx, canvas.width, canvas.height, currentTimeSec)
  }, [currentTimeSec, assetTick, drawCinemaFrame, dims.w, dims.h])

  const stopLiveAudio = useCallback(() => {
    if (activeAudioHandleRef.current) {
      activeAudioHandleRef.current.stop()
      activeAudioHandleRef.current = null
    }
  }, [])

  useEffect(() => {
    stopLiveAudio()
    if (!playing || muted || rendering || project.music.sourceType === 'none') {
      return
    }

    const startAudio = async () => {
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (!Ctx) return
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new Ctx()
        }
        const ctx = audioCtxRef.current
        if (ctx.state === 'suspended') {
          await ctx.resume()
        }

        const tOffset = Math.max(0, Math.min(VIDEO_DURATION_SEC - 0.1, currentTimeRef.current))
        if (
          (project.music.sourceType === 'upload' || project.music.sourceType === 'catalog') &&
          audioBuffer
        ) {
          activeAudioHandleRef.current = scheduleBufferTrack(
            ctx,
            ctx.destination,
            audioBuffer,
            tOffset,
            VIDEO_DURATION_SEC,
            project.music.trimStartSec,
            project.music.volume,
            project.music.fadeIn,
            project.music.fadeOut,
            project.music.loop,
            project.music.clipDurationSec
          )
        } else {
          activeAudioHandleRef.current = scheduleSynthesizedSoundscape(
            ctx,
            ctx.destination,
            project.music.presetId,
            tOffset,
            VIDEO_DURATION_SEC,
            project.music.volume,
            project.music.fadeIn,
            project.music.fadeOut
          )
        }
      } catch {
        // Ignore audio errors
      }
    }

    startAudio()
    return () => {
      stopLiveAudio()
    }
  }, [
    playing,
    muted,
    rendering,
    audioBuffer,
    project.music.sourceType,
    project.music.presetId,
    project.music.trackId,
    project.music.trimStartSec,
    project.music.clipDurationSec,
    project.music.volume,
    project.music.fadeIn,
    project.music.fadeOut,
    project.music.loop,
    stopLiveAudio
  ])

  useEffect(() => {
    return () => {
      stopLiveAudio()
      try {
        audioCtxRef.current?.close()
      } catch {}
    }
  }, [stopLiveAudio])

  useEffect(() => {
    if (!playing) return
    let rafId = 0
    let last = performance.now()

    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      setCurrentTimeSec(prev => {
        const next = prev + dt
        if (next >= VIDEO_DURATION_SEC) {
          setPlaying(false)
          return VIDEO_DURATION_SEC
        }
        return next
      })
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [playing])

  const handleSeek = (tSec: number) => {
    const clamped = Math.max(0, Math.min(VIDEO_DURATION_SEC, tSec))
    setCurrentTimeSec(clamped)
    if (playing) {
      setPlaying(false)
      setTimeout(() => setPlaying(true), 20)
    }
  }

  const handleCreate30sVideo = async () => {
    if (rendering || !selectedTrip) return

    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = dims.w
    exportCanvas.height = dims.h
    const exportCtx = exportCanvas.getContext('2d')
    if (!exportCtx || typeof MediaRecorder === 'undefined' || !exportCanvas.captureStream) {
      return
    }

    if (recordedVideoUrl) {
      URL.revokeObjectURL(recordedVideoUrl)
      setRecordedVideoUrl(null)
    }

    exportCancelRef.current = false
    setMobileSheetTool(null)
    setPlaying(false)
    stopLiveAudio()
    setRendering(true)
    setRenderPct(0)

    const videoStream = exportCanvas.captureStream(FPS)
    let exportAudioCtx: AudioContext | null = null
    let exportAudioHandle: ScheduledAudioHandle | null = null
    let combinedStream: MediaStream = videoStream

    if (project.music.sourceType !== 'none') {
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        if (Ctx) {
          exportAudioCtx = new Ctx()
          if (exportAudioCtx.state === 'suspended') {
            await exportAudioCtx.resume()
          }
          const dest = exportAudioCtx.createMediaStreamDestination()

          if (
            (project.music.sourceType === 'upload' || project.music.sourceType === 'catalog') &&
            audioBuffer
          ) {
            exportAudioHandle = scheduleBufferTrack(
              exportAudioCtx,
              dest,
              audioBuffer,
              0,
              VIDEO_DURATION_SEC,
              project.music.trimStartSec,
              project.music.volume,
              project.music.fadeIn,
              project.music.fadeOut,
              project.music.loop,
              project.music.clipDurationSec
            )
          } else {
            exportAudioHandle = scheduleSynthesizedSoundscape(
              exportAudioCtx,
              dest,
              project.music.presetId,
              0,
              VIDEO_DURATION_SEC,
              project.music.volume,
              project.music.fadeIn,
              project.music.fadeOut
            )
          }

          combinedStream = new MediaStream([
            ...videoStream.getVideoTracks(),
            ...dest.stream.getAudioTracks()
          ])
        }
      } catch {
        combinedStream = videoStream
      }
    }

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : ''

    let recorder: MediaRecorder
    try {
      recorder = mimeType
        ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 3_200_000 })
        : new MediaRecorder(combinedStream)
    } catch {
      setRendering(false)
      try {
        exportAudioHandle?.stop()
        exportAudioCtx?.close()
      } catch {}
      return
    }

    const chunks: BlobPart[] = []
    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) chunks.push(e.data)
    }
    recorder.onstop = () => {
      try {
        exportAudioHandle?.stop()
        exportAudioCtx?.close()
      } catch {}
      if (exportCancelRef.current) {
        setRendering(false)
        setRenderPct(0)
        return
      }
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' })
      const url = URL.createObjectURL(blob)
      setRecordedVideoUrl(url)
      setRendering(false)
      setRenderPct(100)
      setShowExportModal(true)
    }

    recorder.start(250)
    const startMs = performance.now()
    const totalMs = VIDEO_DURATION_SEC * 1000

    const step = (now: number) => {
      if (exportCancelRef.current) {
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      const elapsedMs = now - startMs
      const tSec = Math.min(VIDEO_DURATION_SEC, elapsedMs / 1000)
      setCurrentTimeSec(tSec)
      setRenderPct(Math.min(99, Math.round((elapsedMs / totalMs) * 100)))
      drawCinemaFrame(exportCtx, dims.w, dims.h, tSec)

      if (elapsedMs < totalMs) {
        requestAnimationFrame(step)
      } else {
        drawCinemaFrame(exportCtx, dims.w, dims.h, VIDEO_DURATION_SEC)
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop()
        }, 180)
      }
    }

    requestAnimationFrame(step)
  }

  const handleDownloadVideo = () => {
    if (!recordedVideoUrl) return
    const slug = String(selectedTrip?.destination || selectedTrip?.title || 'story')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
    const a = document.createElement('a')
    a.href = recordedVideoUrl
    a.download = `${slug || 'travel'}-story.webm`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  const handlePolishNoteWithAI = async () => {
    if (aiPolishing || !selectedTrip) return
    setAiPolishing(true)
    try {
      const sceneList = project.scenes.map(s => `${s.dayLabel}: ${s.title}`).join(', ')
      const prompt = `Write a vivid 2-sentence travel reflection for a trip to ${selectedTrip.destination || selectedTrip.title}. User draft: "${project.mainNote}". Stops: ${sceneList}. Plain text only.`
      const reply = await askTravelAI([{ role: 'user', parts: [{ text: prompt }] }], 'chat')
      const cleaned = String(reply || '').replace(/[#*_`>]/g, '').trim()
      if (cleaned) {
        persistProject({
          ...project,
          mainNote: cleaned,
          updatedAt: new Date().toISOString()
        })
      }
    } catch {
      // Quiet fallback
    } finally {
      setAiPolishing(false)
    }
  }

  const handleAutoWriteCaptions = async () => {
    if (aiCaptioning || !selectedTrip || project.scenes.length === 0) return
    setAiCaptioning(true)
    try {
      const scenesDesc = project.scenes
        .map((s, i) => `${i + 1}. ${s.dayLabel} - ${s.title}`)
        .join('\n')
      const prompt = `Write one short 10-word story caption for each numbered scene below from a trip to ${selectedTrip.destination || selectedTrip.title}. Return ONLY numbered lines "1: ...", no markdown.\n${scenesDesc}`
      const reply = await askTravelAI([{ role: 'user', parts: [{ text: prompt }] }], 'chat')
      const lines = String(reply || '')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean)

      const updated = project.scenes.map((scene, idx) => {
        const prefixRe = new RegExp(`^${idx + 1}[.:\\)]\\s*`)
        const matchLine = lines.find(l => prefixRe.test(l)) || lines[idx]
        if (!matchLine) return scene
        const cleaned = matchLine.replace(/^\d+[.:)]\s*/, '').replace(/^["']|["']$/g, '').trim()
        return cleaned ? { ...scene, note: cleaned.slice(0, 140) } : scene
      })

      persistProject({
        ...project,
        scenes: updated,
        updatedAt: new Date().toISOString()
      })
    } catch {
      // Quiet fallback
    } finally {
      setAiCaptioning(false)
    }
  }

  const handleAddScene = () => {
    const title = newSceneTitle.trim()
    if (!title) return
    const nextScene: JournalScene = {
      id: `scene-${Date.now()}`,
      dayLabel: newSceneDay.trim() || `Day ${project.scenes.length + 1}`,
      title,
      location: String(selectedTrip?.destination || ''),
      note: newSceneNote.trim() || title,
      image: selectedTrip?.coverImage,
      motion: 'auto',
      durationWeight: 1,
      scrim: 'standard'
    }
    persistProject({
      ...project,
      scenes: [...project.scenes, nextScene],
      updatedAt: new Date().toISOString()
    })
    setNewSceneDay('')
    setNewSceneTitle('')
    setNewSceneNote('')
  }

  const handleScenePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    const targetId = uploadTargetSceneIdRef.current
    if (!file || !targetId) return
    try {
      const dataUrl = await compressFileToDataUrl(file)
      persistProject({
        ...project,
        scenes: project.scenes.map(s => (s.id === targetId ? { ...s, image: dataUrl } : s)),
        updatedAt: new Date().toISOString()
      })
    } finally {
      if (sceneFileInputRef.current) sceneFileInputRef.current.value = ''
      uploadTargetSceneIdRef.current = null
    }
  }

  const updateScene = (id: string, patch: Partial<JournalScene>) => {
    persistProject({
      ...project,
      scenes: project.scenes.map(s => (s.id === id ? { ...s, ...patch } : s)),
      updatedAt: new Date().toISOString()
    })
  }

  const moveScene = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= project.scenes.length) return
    const copy = [...project.scenes]
    const [item] = copy.splice(index, 1)
    copy.splice(target, 0, item)
    persistProject({
      ...project,
      scenes: copy,
      updatedAt: new Date().toISOString()
    })
  }

  const duplicateScene = (index: number) => {
    const src = project.scenes[index]
    if (!src) return
    const copy = [...project.scenes]
    copy.splice(index + 1, 0, {
      ...src,
      id: `scene-${Date.now()}`,
      title: `${src.title} (2)`
    })
    persistProject({
      ...project,
      scenes: copy,
      updatedAt: new Date().toISOString()
    })
  }

  const deleteScene = (id: string) => {
    if (project.scenes.length <= 1) return
    persistProject({
      ...project,
      scenes: project.scenes.filter(s => s.id !== id),
      updatedAt: new Date().toISOString()
    })
  }

  const updateVisuals = (visuals: VisualAdjustments) => {
    persistProject({ ...project, visuals, updatedAt: new Date().toISOString() })
  }

  const updateOverlays = (overlays: OverlaySettings) => {
    persistProject({ ...project, overlays, updatedAt: new Date().toISOString() })
  }

  const updateMusic = (music: MusicTrackConfig) => {
    manualMusicOverrideRef.current = tripId
    persistProject({ ...project, music, updatedAt: new Date().toISOString() })
  }

  const renderToolContent = (tool: StudioTool) => {
    if (tool === 'music') {
      return (
        <JournalMusicPanel
          key={tripId}
          tripId={tripId}
          music={project.music}
          audioBuffer={audioBuffer}
          waveformPeaks={waveformPeaks}
          audioLoading={audioLoading}
          onChangeMusic={updateMusic}
          onAudioBufferReady={(buf, peaks) => {
            manualMusicOverrideRef.current = tripId
            setAudioBuffer(buf)
            setWaveformPeaks(peaks)
          }}
          onLoadingChange={setAudioLoading}
          onPauseVideo={() => setPlaying(false)}
          onApplyToVideo={() => {
            setMobileSheetTool(null)
            setCurrentTimeSec(0)
            setPlaying(true)
          }}
        />
      )
    }

    if (tool === 'looks') {
      return (
        <JournalLooksPanel
          aspect={project.aspect}
          grade={project.grade}
          visuals={project.visuals}
          overlays={project.overlays}
          previewImageUrl={project.scenes[0]?.image || selectedTrip?.coverImage}
          onChangeAspect={(aspect: AspectMode) =>
            persistProject({ ...project, aspect, updatedAt: new Date().toISOString() })
          }
          onChangeGrade={(grade: FilmGrade) =>
            persistProject({ ...project, grade, updatedAt: new Date().toISOString() })
          }
          onChangeVisuals={updateVisuals}
          onChangeOverlays={updateOverlays}
        />
      )
    }

    if (tool === 'clips') {
      return (
        <div className="space-y-5 text-slate-100">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-slate-300">
                Storyboard Chapters
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {project.scenes.length} clips · 30s timeline
              </p>
            </div>
            <button
              type="button"
              onClick={handleAutoWriteCaptions}
              disabled={aiCaptioning}
              className="px-3 py-1.5 min-h-[38px] rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>{aiCaptioning ? 'Writing…' : 'AI Captions'}</span>
            </button>
          </div>

          <div className="space-y-3">
            {project.scenes.map((scene, idx) => {
              const seg = sceneSegments[idx]
              return (
                <div
                  key={scene.id}
                  className="p-3.5 rounded-2xl border border-white/10 bg-[#0D1018] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                    <button
                      type="button"
                      onClick={() => seg && handleSeek(seg.startSec + 0.05)}
                      className="hover:text-[#38BDF8] transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <span className="text-white font-semibold">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {seg ? `${formatTimecode(seg.startSec)} – ${formatTimecode(seg.endSec)}` : ''}
                      </span>
                    </button>
                    {scene.moodTag ? <span>{scene.moodTag}</span> : null}
                  </div>

                  <div className="flex gap-3 items-start">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-800 border border-white/10 relative shrink-0">
                      <SafeThumb src={scene.image} alt={scene.title} />
                      <button
                        type="button"
                        onClick={() =>
                          runWithMediaPermission(() => {
                            uploadTargetSceneIdRef.current = scene.id
                            sceneFileInputRef.current?.click()
                          }, 'Allow TravelMate to access your photos to customize journal scenes.')
                        }
                        className="absolute inset-x-1 bottom-1 py-0.5 rounded-md bg-black/80 text-white text-[10px] font-semibold flex items-center justify-center gap-1 hover:bg-black cursor-pointer"
                      >
                        <Upload className="w-2.5 h-2.5" />
                        <span>Photo</span>
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={scene.dayLabel}
                          onChange={e => updateScene(scene.id, { dayLabel: e.target.value })}
                          className="w-16 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs font-semibold text-white outline-none focus:border-[#38BDF8]"
                          aria-label={`Clip ${idx + 1} label`}
                        />
                        <input
                          type="text"
                          value={scene.title}
                          onChange={e => updateScene(scene.id, { title: e.target.value })}
                          className="flex-1 min-w-0 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-[#38BDF8]"
                          aria-label={`Clip ${idx + 1} title`}
                        />
                      </div>

                      <input
                        type="text"
                        value={scene.note}
                        onChange={e => updateScene(scene.id, { note: e.target.value })}
                        placeholder="Add story caption"
                        className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
                      />
                    </div>
                  </div>

                  {savedTripPhotos.length > 0 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      {savedTripPhotos.slice(0, 6).map((p: any, pIdx: number) => (
                        <button
                          key={pIdx}
                          type="button"
                          onClick={() => updateScene(scene.id, { image: p.url })}
                          className="w-9 h-9 rounded-lg overflow-hidden border border-white/15 hover:border-[#38BDF8] shrink-0 cursor-pointer transition-colors"
                          aria-label="Pick photo"
                        >
                          <SafeThumb src={p.url} alt="Trip photo" />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <select
                        value={scene.motion || 'auto'}
                        onChange={e =>
                          updateScene(scene.id, { motion: e.target.value as MotionPreset })
                        }
                        className="rounded-lg border border-white/10 bg-[#151A26] text-white px-2 py-1.5 text-[11px] font-medium outline-none"
                        aria-label="Motion"
                      >
                        <option value="auto">Motion: Auto</option>
                        <option value="zoom-in">Zoom In</option>
                        <option value="zoom-out">Zoom Out</option>
                        <option value="pan-left">Pan Left</option>
                        <option value="pan-right">Pan Right</option>
                        <option value="still">Still</option>
                      </select>

                      <select
                        value={String(scene.durationWeight || 1)}
                        onChange={e =>
                          updateScene(scene.id, {
                            durationWeight: Number(e.target.value) as DurationWeight
                          })
                        }
                        className="rounded-lg border border-white/10 bg-[#151A26] text-white px-2 py-1.5 text-[11px] font-medium outline-none tabular-nums"
                        aria-label="Pace"
                      >
                        <option value="0.7">0.7x Pace</option>
                        <option value="1">1x Pace</option>
                        <option value="1.5">1.5x Pace</option>
                      </select>

                      <select
                        value={scene.moodTag || ''}
                        onChange={e => updateScene(scene.id, { moodTag: e.target.value })}
                        className="rounded-lg border border-white/10 bg-[#151A26] text-white px-2 py-1.5 text-[11px] font-medium outline-none"
                        aria-label="Tag"
                      >
                        {MOOD_TAGS.map(m => (
                          <option key={m || 'none'} value={m}>
                            {m || 'No Mood'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveScene(idx, -1)}
                        disabled={idx === 0}
                        className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/15 flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveScene(idx, 1)}
                        disabled={idx === project.scenes.length - 1}
                        className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/15 flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateScene(idx)}
                        className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/15 flex items-center justify-center text-slate-300 cursor-pointer"
                        aria-label="Duplicate clip"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteScene(scene.id)}
                        disabled={project.scenes.length <= 1}
                        className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-red-500/20 flex items-center justify-center text-slate-300 hover:text-red-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Remove clip"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Add Clip */}
          <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
            <div className="text-xs font-semibold tracking-wide text-slate-300">Add Chapter</div>
            <div className="grid grid-cols-[88px_1fr] gap-2">
              <input
                type="text"
                value={newSceneDay}
                onChange={e => setNewSceneDay(e.target.value)}
                placeholder={`Day ${project.scenes.length + 1}`}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
              />
              <input
                type="text"
                value={newSceneTitle}
                onChange={e => setNewSceneTitle(e.target.value)}
                placeholder="Chapter title"
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSceneNote}
                onChange={e => setNewSceneNote(e.target.value)}
                placeholder="Moment caption"
                className="flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                onClick={handleAddScene}
                disabled={!newSceneTitle.trim()}
                className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0072FF] text-white text-xs font-bold hover:bg-[#005FD4] disabled:opacity-40 cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>
      )
    }

    // tool === 'notes'
    const previewTitleClass =
      project.overlays.typography === 'modern'
        ? 'font-sans'
        : project.overlays.typography === 'classic'
          ? 'font-mono'
          : 'font-editorial'

    return (
      <div className="space-y-5 text-slate-100">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-300">
              Editorial Story &amp; Outro Note
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Shown in your opening &amp; closing film titles</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePolishNoteWithAI}
              disabled={aiPolishing}
              className="px-3 py-1.5 min-h-[38px] rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>{aiPolishing ? 'Refining…' : 'Refine'}</span>
            </button>
            <button
              type="button"
              onClick={handleManualSaveNote}
              className="px-3.5 py-1.5 min-h-[38px] rounded-xl bg-white text-[#0A0C12] text-xs font-bold hover:bg-slate-200 transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              {savedNotice ? <Check className="w-3.5 h-3.5" /> : null}
              <span>{savedNotice ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        </div>

        {/* Live Title Plate Preview */}
        <div className="rounded-2xl border border-white/10 bg-[#0D1018] p-4 space-y-2">
          <div className="text-[11px] text-slate-400">
            {[
              selectedTrip?.country || 'Expedition',
              `${getTripDaysCount(selectedTrip, project.scenes.length)} Days`,
              `${project.scenes.length} Chapters`
            ].join(' · ')}
          </div>
          <div className={`${previewTitleClass} text-xl font-semibold text-white leading-snug text-balance`}>
            {project.storyTitle || selectedTrip?.destination || 'Untitled Journey'}
          </div>
          <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
            {project.mainNote || 'Your travel reflection appears on the closing film frame.'}
          </p>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Edition Title</span>
            <input
              type="text"
              value={project.storyTitle}
              onChange={e =>
                persistProject({
                  ...project,
                  storyTitle: e.target.value,
                  updatedAt: new Date().toISOString()
                })
              }
              placeholder="Story title"
              className="w-full min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm font-semibold text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Journal Reflection</span>
            <textarea
              value={project.mainNote}
              onChange={e =>
                persistProject({
                  ...project,
                  mainNote: e.target.value,
                  updatedAt: new Date().toISOString()
                })
              }
              rows={6}
              placeholder="Write your travel note..."
              className="w-full rounded-xl border border-white/10 bg-white/[0.04] p-3.5 text-sm leading-relaxed text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8]"
            />
          </label>
        </div>
      </div>
    )
  }

  const tripCountry = String(selectedTrip?.country || 'Journey')
  const tripDays = getTripDaysCount(selectedTrip, project.scenes.length)
  const tripHeadline = String(project.storyTitle || selectedTrip?.destination || 'Travel Journal')
  const gradeLabel =
    project.grade === 'teal-amber'
      ? 'Cinema'
      : project.grade.charAt(0).toUpperCase() + project.grade.slice(1)

  return (
    <div className="fixed inset-0 z-[200] bg-[#080A0F] flex flex-col font-sans text-white overflow-hidden">
      <input
        ref={sceneFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleScenePhotoUpload}
        className="hidden"
      />

      {/* Minimal Architectural Studio Header */}
      <header className="h-[56px] px-3 sm:px-6 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0 bg-[#0A0C12]/95 backdrop-blur-md z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[42px] min-h-[42px] -ml-1.5 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5 text-white" />
          </button>
          <div className="min-w-0">
            <h1 className="font-editorial text-[17px] sm:text-[19px] font-semibold tracking-tight text-white truncate">
              {tripHeadline}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isCustomizing ? (
            <>
              <div className="hidden sm:flex items-center gap-0.5 p-1 bg-white/[0.06] border border-white/10 rounded-xl">
                {(['9:16', '16:9', '1:1'] as AspectMode[]).map(a => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => persistProject({ ...project, aspect: a })}
                    className={`px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      project.aspect === a
                        ? 'bg-white text-[#0A0C12]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileSheetTool(null)
                  setIsCustomizing(false)
                }}
                className="px-3.5 py-2 min-h-[40px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/15 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsCustomizing(true)}
              className="px-3.5 py-2 min-h-[40px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Customize</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCreate30sVideo}
            disabled={rendering}
            className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0072FF] text-white text-xs font-bold hover:bg-[#005FD4] transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Film className="w-3.5 h-3.5" />
            <span className="tabular-nums">{rendering ? `${renderPct}%` : 'Export 30s'}</span>
          </button>
        </div>
      </header>

      {/* Editorial Story Reel Selector (Completed Trips Film Strip) */}
      <div className="px-3 sm:px-6 py-2.5 border-b border-white/[0.08] flex items-center gap-2.5 overflow-x-auto no-scrollbar shrink-0 bg-[#0B0D14]">
        {completedTrips.map(trip => {
          const isSelected = String(trip?.id) === String(selectedTrip?.id)
          const label = String(trip.destination || trip.title || 'Trip')
          const daysCount = getTripDaysCount(trip, 4)
          return (
            <button
              key={trip.id}
              type="button"
              onClick={() => setSelectedTripId(String(trip.id))}
              className={`group flex items-center gap-2.5 pr-3.5 pl-1.5 py-1.5 min-h-[48px] rounded-xl border transition-all duration-150 shrink-0 cursor-pointer text-left ${
                isSelected
                  ? 'bg-white/[0.09] border-[#38BDF8]/70 shadow-sm'
                  : 'bg-white/[0.02] border-white/[0.07] hover:bg-white/[0.05] hover:border-white/20'
              }`}
            >
              <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-900 border border-white/10 shrink-0">
                <SafeThumb src={trip.coverImage} alt={label} />
              </div>
              <div className="min-w-0 max-w-[140px]">
                <div
                  className={`text-xs truncate ${
                    isSelected ? 'font-bold text-white' : 'font-medium text-slate-300'
                  }`}
                >
                  {label}
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums truncate">
                  {daysCount} Days
                </div>
              </div>
            </button>
          )
        })}
      </div>

      {/* Main Screening Workspace: Stage + Editorial Dossier (Watch) / Tool Dock (Customize) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Screening Room Stage Column */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-between p-3 sm:p-6 relative overflow-hidden bg-[#07090E]">
          {/* Subtle Ambient Darkroom Halo matched to current scene */}
          {activeVisualSrc && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center"
            >
              <img
                src={activeVisualSrc}
                alt=""
                referrerPolicy="no-referrer"
                className="w-[65%] h-[65%] object-cover rounded-full blur-[95px] opacity-20 scale-125 transition-opacity duration-500"
              />
            </div>
          )}

          {/* Video Canvas Frame */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center relative z-10 py-1">
            <div
              style={{
                aspectRatio:
                  project.aspect === '9:16'
                    ? '9 / 16'
                    : project.aspect === '1:1'
                      ? '1 / 1'
                      : '16 / 9'
              }}
              className={`relative rounded-2xl overflow-hidden bg-black shadow-[0_24px_70px_rgba(0,0,0,0.85)] border border-white/15 flex items-center justify-center ${
                project.aspect === '9:16'
                  ? 'h-full max-h-[560px] max-w-full w-auto'
                  : project.aspect === '1:1'
                    ? 'w-full max-w-[460px] max-h-full'
                    : 'w-full max-w-[780px] max-h-full'
              }`}
            >
              <canvas
                ref={canvasRef}
                width={dims.w}
                height={dims.h}
                onClick={() => {
                  if (rendering) return
                  if (currentTimeSec >= VIDEO_DURATION_SEC) setCurrentTimeSec(0)
                  setPlaying(p => !p)
                }}
                className="w-full h-full object-contain block cursor-pointer"
              />

              {!playing && !rendering && (
                <button
                  type="button"
                  onClick={() => {
                    if (currentTimeSec >= VIDEO_DURATION_SEC) setCurrentTimeSec(0)
                    setPlaying(true)
                  }}
                  className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md border border-white/30 text-white flex items-center justify-center hover:scale-105 transition-transform cursor-pointer absolute z-10 shadow-xl"
                  aria-label="Play"
                >
                  <Play className="w-6 h-6 ml-0.5" />
                </button>
              )}

              {/* Live Rendering Overlay */}
              {rendering && (
                <div className="absolute inset-0 z-30 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-4">
                  <div className="text-base font-mono font-bold tabular-nums text-white">
                    {renderPct}%
                  </div>
                  <div className="w-48 h-1.5 rounded-full bg-white/20 overflow-hidden">
                    <div
                      style={{ width: `${renderPct}%` }}
                      className="h-full bg-[#38BDF8] transition-all"
                    />
                  </div>
                  <div className="text-xs text-slate-300">Rendering 30s travel film</div>
                  <button
                    type="button"
                    onClick={() => {
                      exportCancelRef.current = true
                    }}
                    className="mt-1 px-4 py-2 min-h-[38px] rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Bottom Stage Transport Controls */}
              <div className="absolute bottom-0 inset-x-0 z-20 p-3 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2">
                {/* Proportional Interactive Scene Timeline Segments */}
                <div className="flex items-center gap-1 h-1.5 w-full" aria-label="Story chapters">
                  <button
                    type="button"
                    onClick={() => handleSeek(0)}
                    style={{ flex: INTRO_DUR_SEC }}
                    title="Opening Title"
                    className={`h-full rounded-full transition-colors cursor-pointer ${
                      activeSegmentIndex === -1
                        ? 'bg-white'
                        : currentTimeSec >= INTRO_DUR_SEC
                          ? 'bg-[#38BDF8]/80'
                          : 'bg-white/25 hover:bg-white/45'
                    }`}
                  />
                  {sceneSegments.map(seg => {
                    const isCurrent = activeSegmentIndex === seg.index
                    const isPassed = currentTimeSec >= seg.endSec
                    return (
                      <button
                        key={seg.scene.id}
                        type="button"
                        onClick={() => handleSeek(seg.startSec + 0.05)}
                        style={{ flex: seg.durationSec }}
                        title={`${seg.scene.dayLabel}: ${seg.scene.title}`}
                        className={`h-full rounded-full transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-white'
                            : isPassed
                              ? 'bg-[#38BDF8]/80'
                              : 'bg-white/25 hover:bg-white/45'
                        }`}
                      />
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => handleSeek(INTRO_DUR_SEC + BODY_DUR_SEC + 0.05)}
                    style={{ flex: OUTRO_DUR_SEC }}
                    title="Closing Journal Note"
                    className={`h-full rounded-full transition-colors cursor-pointer ${
                      activeSegmentIndex === sceneSegments.length
                        ? 'bg-white'
                        : 'bg-white/25 hover:bg-white/45'
                    }`}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={rendering}
                    onClick={() => {
                      if (currentTimeSec >= VIDEO_DURATION_SEC) setCurrentTimeSec(0)
                      setPlaying(p => !p)
                    }}
                    className="min-w-[36px] min-h-[36px] rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
                    aria-label={playing ? 'Pause' : 'Play'}
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>

                  <button
                    type="button"
                    disabled={rendering}
                    onClick={() => {
                      setPlaying(false)
                      setCurrentTimeSec(0)
                    }}
                    className="min-w-[36px] min-h-[36px] rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
                    aria-label="Restart"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={VIDEO_DURATION_SEC}
                    step={0.1}
                    value={currentTimeSec}
                    disabled={rendering}
                    onChange={e => handleSeek(Number(e.target.value))}
                    className="flex-1 accent-[#38BDF8] cursor-pointer"
                    aria-label="Scrub"
                  />

                  <span className="text-[11px] font-mono tabular-nums text-white/90 shrink-0">
                    {formatTimecode(currentTimeSec)} / 00:30
                  </span>

                  <button
                    type="button"
                    onClick={() => setMuted(m => !m)}
                    className="min-w-[36px] min-h-[36px] rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Storyboard Contact Sheet Strip */}
          <div className="relative z-10 w-full max-w-2xl pt-2 shrink-0 hidden sm:flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
            {sceneSegments.map(seg => {
              const isCurr = activeSegmentIndex === seg.index
              return (
                <button
                  key={seg.scene.id}
                  type="button"
                  onClick={() => handleSeek(seg.startSec + 0.05)}
                  className={`group flex items-center gap-2 px-2 py-1.5 rounded-xl border transition-all duration-150 shrink-0 cursor-pointer ${
                    isCurr
                      ? 'bg-white/[0.12] border-white/60 text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white hover:border-white/25'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                    <SafeThumb src={seg.scene.image || selectedTrip?.coverImage} alt={seg.scene.title} />
                  </div>
                  <div className="text-left max-w-[110px]">
                    <div className="text-[10px] font-mono tabular-nums text-slate-400">
                      {formatTimecode(seg.startSec)}
                    </div>
                    <div className="text-[11px] font-semibold truncate">{seg.scene.title}</div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Watch Mode: Desktop Editorial Dossier Companion (prevents empty viewport void) */}
        {!isCustomizing && (
          <aside className="hidden lg:flex lg:w-[440px] flex-col bg-[#0D1018] border-l border-white/[0.08] shrink-0 min-h-0">
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Monograph Header & Metadata */}
              <section className="space-y-3">
                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5 tabular-nums">
                  <span>{tripCountry}</span>
                  <span aria-hidden="true">·</span>
                  <span>{tripDays} Days</span>
                  <span aria-hidden="true">·</span>
                  <span>{project.scenes.length} Chapters</span>
                  <span aria-hidden="true">·</span>
                  <span>{gradeLabel} Grade</span>
                  {project.autoGenerated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#38BDF8]">Auto-Journaled</span>
                    </>
                  )}
                </div>

                <h2 className="font-editorial text-2xl xl:text-[28px] font-semibold leading-tight text-white text-balance">
                  {tripHeadline}
                </h2>

                <p className="text-sm leading-relaxed text-slate-300">
                  {project.mainNote || 'Tap Edit Note to write a personal reflection for this journey.'}
                </p>

                <div className="pt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomizing(true)
                      setActiveTool('notes')
                    }}
                    className="px-3.5 py-2 min-h-[38px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <PenLine className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Edit Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomizing(true)
                      setActiveTool('looks')
                    }}
                    className="px-3.5 py-2 min-h-[38px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Film Look</span>
                  </button>
                </div>
              </section>

              {/* Soundtrack Sleeve */}
              <section className="pt-5 border-t border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-300">
                    Soundtrack
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoRegenerate}
                    disabled={autoGenerating || rendering}
                    className="text-xs font-semibold text-[#38BDF8] hover:text-sky-300 transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{autoGenerating ? 'Mixing…' : 'Auto-Mix'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsCustomizing(true)
                    setActiveTool('music')
                  }}
                  className="w-full p-3 rounded-2xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-800 border border-white/10 shrink-0 flex items-center justify-center">
                    {project.music.artworkUrl ? (
                      <SafeThumb src={project.music.artworkUrl} alt={project.music.title} />
                    ) : (
                      <Music className="w-5 h-5 text-[#38BDF8]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">
                      {autoGenerating
                        ? 'Matching soundtrack…'
                        : project.music.sourceType === 'none'
                          ? 'Add Soundtrack'
                          : project.music.title}
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">
                      {project.music.sourceType === 'none'
                        ? 'Tap to browse tracks or upload audio'
                        : `${project.music.artist || 'TravelMate Score'} · ${project.music.languageLabel}`}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-300 shrink-0">Change</span>
                </button>
              </section>

              {/* Editorial Chapter Index */}
              <section className="pt-5 border-t border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-300">
                    Chapters
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomizing(true)
                      setActiveTool('clips')
                    }}
                    className="text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Manage
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {sceneSegments.map(seg => {
                    const isActive = activeSegmentIndex === seg.index
                    return (
                      <button
                        key={seg.scene.id}
                        type="button"
                        onClick={() => handleSeek(seg.startSec + 0.05)}
                        className={`w-full py-2.5 px-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                          isActive ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <span
                          className={`text-xs font-mono tabular-nums w-5 shrink-0 ${
                            isActive ? 'text-[#38BDF8] font-bold' : 'text-slate-500'
                          }`}
                        >
                          {String(seg.index + 1).padStart(2, '0')}
                        </span>
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                          <SafeThumb
                            src={seg.scene.image || selectedTrip?.coverImage}
                            alt={seg.scene.title}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {seg.scene.title}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0 text-slate-500" />
                            <span>
                              {seg.scene.dayLabel}
                              {seg.scene.location ? ` · ${seg.scene.location}` : ''}
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {formatTimecode(seg.startSec)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>

            <div className="p-4 border-t border-white/[0.08] flex items-center gap-2 shrink-0 bg-[#0A0C12]">
              <button
                type="button"
                onClick={() => {
                  setIsCustomizing(true)
                  setActiveTool('music')
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-white text-[#0A0C12] text-xs font-bold hover:bg-slate-200 transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Open Studio Editor</span>
              </button>
            </div>
          </aside>
        )}

        {/* Watch Mode Bottom Action Strip (Mobile / Tablet only) */}
        {!isCustomizing && (
          <div className="lg:hidden border-t border-white/[0.08] bg-[#0D1018] px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsCustomizing(true)
                setActiveTool('music')
                setMobileSheetTool('music')
              }}
              className="min-w-0 flex-1 px-3 py-2 min-h-[44px] rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
            >
              <Music className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {autoGenerating
                    ? 'Matching song…'
                    : project.music.sourceType === 'none'
                      ? 'Add Music'
                      : project.music.title}
                </div>
                {project.music.sourceType !== 'none' && !autoGenerating && (
                  <div className="text-[11px] text-slate-400 truncate">
                    {project.music.artist}
                  </div>
                )}
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleAutoRegenerate}
                disabled={autoGenerating || rendering}
                className="px-3.5 py-2 min-h-[44px] rounded-xl border border-white/10 bg-white/[0.06] hover:bg-white/15 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{autoGenerating ? 'Mixing…' : 'Auto-Mix'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsCustomizing(true)
                  setActiveTool('music')
                  setMobileSheetTool('music')
                }}
                className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white text-[#0A0C12] text-xs font-bold hover:bg-slate-200 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Studio</span>
              </button>
            </div>
          </div>
        )}

        {/* Desktop Side Editor Dock (Customize Mode) */}
        {isCustomizing && (
          <aside className="hidden lg:flex lg:w-[440px] flex-col bg-[#0D1018] border-l border-white/[0.08] shrink-0 min-h-0">
            <div className="grid grid-cols-4 gap-1 p-2 border-b border-white/[0.08] shrink-0 bg-[#0A0C12]">
              {(
                [
                  { id: 'music', label: 'Music', icon: Music },
                  { id: 'clips', label: 'Clips', icon: Layers },
                  { id: 'looks', label: 'Looks', icon: SlidersHorizontal },
                  { id: 'notes', label: 'Notes', icon: BookOpen }
                ] as { id: StudioTool; label: string; icon: any }[]
              ).map(t => {
                const Icon = t.icon
                const active = activeTool === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTool(t.id)}
                    className={`py-2.5 min-h-[42px] rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0A0C12]'
                        : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-5">{renderToolContent(activeTool)}</div>
          </aside>
        )}

        {/* Mobile Bottom Thumb Dock (Customize Mode) */}
        {isCustomizing && (
          <div className="lg:hidden border-t border-white/[0.08] bg-[#0D1018] shrink-0">
            <nav className="px-2 py-1.5 grid grid-cols-5 gap-1">
              {(
                [
                  { id: 'music', label: 'Music', icon: Music },
                  { id: 'clips', label: 'Clips', icon: Layers },
                  { id: 'looks', label: 'Looks', icon: SlidersHorizontal },
                  { id: 'notes', label: 'Notes', icon: BookOpen }
                ] as { id: StudioTool; label: string; icon: any }[]
              ).map(t => {
                const Icon = t.icon
                const open = mobileSheetTool === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTool(t.id)
                      setMobileSheetTool(open ? null : t.id)
                    }}
                    className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                      open ? 'bg-white text-[#0A0C12]' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-[11px] font-semibold">{t.label}</span>
                  </button>
                )
              })}

              <button
                type="button"
                onClick={handleCreate30sVideo}
                disabled={rendering}
                className="min-h-[48px] rounded-xl bg-[#0072FF] text-white flex flex-col items-center justify-center gap-1 hover:bg-[#005FD4] disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span className="text-[11px] font-bold tabular-nums">
                  {rendering ? `${renderPct}%` : 'Export'}
                </span>
              </button>
            </nav>
          </div>
        )}
      </div>

      {/* Mobile Slide-Up Bottom Sheet Drawer */}
      {mobileSheetTool && (
        <div
          className="lg:hidden fixed inset-0 z-[220] bg-black/65 backdrop-blur-xs flex items-end"
          onClick={() => setMobileSheetTool(null)}
        >
          <div
            className="w-full max-h-[78vh] bg-[#0D1018] rounded-t-3xl border-t border-white/15 flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="pt-2.5 pb-2 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0 relative">
              <div className="w-10 h-1 rounded-full bg-white/25 mx-auto absolute left-1/2 -translate-x-1/2 top-2" />
              <span className="text-sm font-bold capitalize text-white">{mobileSheetTool}</span>
              <button
                type="button"
                onClick={() => setMobileSheetTool(null)}
                className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">{renderToolContent(mobileSheetTool)}</div>
          </div>
        </div>
      )}

      {/* Exported 30s Film Ready Overlay */}
      {showExportModal && recordedVideoUrl && (
        <div
          className="fixed inset-0 z-[240] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowExportModal(false)}
        >
          <div
            className="w-full max-w-md bg-[#0D1018] border border-white/15 rounded-3xl p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-editorial text-lg font-semibold text-white">
                  Your 30s Travel Film
                </h3>
                <p className="text-xs text-slate-400">
                  {tripHeadline} · {project.aspect}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>

            <video
              src={recordedVideoUrl}
              controls
              autoPlay
              className="w-full max-h-[55vh] rounded-2xl bg-black border border-white/10"
            />

            <button
              type="button"
              onClick={handleDownloadVideo}
              className="w-full min-h-[46px] rounded-xl bg-[#0072FF] text-white text-sm font-bold hover:bg-[#005FD4] transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Video</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
