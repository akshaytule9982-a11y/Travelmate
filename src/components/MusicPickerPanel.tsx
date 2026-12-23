import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Upload,
  Volume2,
  X,
} from 'lucide-react'
import {
  CURATED_MUSIC_TRACKS,
  fetchAvailableMusicTracks,
  formatSecToMMSS,
  type MusicTrackInfo,
} from '../lib/createStore'
import { musicPlayer, type PlaybackState } from '../lib/musicPlayer'
import { runWithMediaPermission } from '../lib/permissions'
import { LANGUAGE_MUSIC_FILTERS, saveTripAudioBlob } from '../utils/journalAudio'

function SafeTrackThumb({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src || failed) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-200 dark:bg-slate-800 text-[#0072FF]">
        <Music className="w-4 h-4" />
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

function buildWaveformBars(seedText: string, count = 44): number[] {
  let hash = 2166136261
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const bars: number[] = []
  for (let i = 0; i < count; i++) {
    hash ^= i * 37 + 13
    hash = Math.imul(hash, 16777619)
    const norm = ((hash >>> 0) % 100) / 100
    // Musical envelope: softer intro/outro, taller chorus center
    const pos = i / Math.max(1, count - 1)
    const envelope = 0.72 + Math.sin(pos * Math.PI) * 0.28
    bars.push(Math.max(24, Math.min(96, Math.round((26 + norm * 68) * envelope))))
  }
  return bars
}

export default function MusicPickerPanel({
  selected,
  onSelect,
  defaultClipSec = 30,
}: {
  selected?: MusicTrackInfo
  onSelect: (track?: MusicTrackInfo) => void
  defaultClipSec?: number
}) {
  const [tracks, setTracks] = useState<MusicTrackInfo[]>(CURATED_MUSIC_TRACKS)
  const [selectedLang, setSelectedLang] = useState<string>('trending')
  const [showThemesOnly, setShowThemesOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [loadingList, setLoadingList] = useState(false)
  const [loadNotice, setLoadNotice] = useState<string | null>(null)
  const [volume, setVolume] = useState(0.85)
  const [playback, setPlayback] = useState<PlaybackState>(() => musicPlayer.getState())
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const waveformRef = useRef<HTMLDivElement | null>(null)
  const draggingWaveRef = useRef(false)
  const latestSelectedRef = useRef<MusicTrackInfo | undefined>(selected)

  useEffect(() => {
    latestSelectedRef.current = selected
  }, [selected])

  useEffect(() => {
    const unsub = musicPlayer.subscribe(setPlayback)
    return () => {
      unsub()
      musicPlayer.stop()
    }
  }, [])

  const loadLibrary = async (q: string, langId: string) => {
    setShowThemesOnly(false)
    setLoadingList(true)
    setLoadNotice(null)
    const langCfg =
      LANGUAGE_MUSIC_FILTERS.find((l) => l.id === langId) || LANGUAGE_MUSIC_FILTERS[0]
    try {
      const { tracks: fetched, isLive } = await fetchAvailableMusicTracks(
        q,
        langId,
        langCfg.country
      )
      setTracks(fetched)
      if (!isLive) {
        setLoadNotice('Showing built-in travel themes while live catalog reconnects.')
      }
    } finally {
      setLoadingList(false)
    }
  }

  useEffect(() => {
    void loadLibrary('', 'trending')
  }, [])

  const withDefaultClip = (track: MusicTrackInfo): MusicTrackInfo => {
    const totalSec = Math.max(5, Math.round((track.durationMs || 30000) / 1000))
    const start = Math.max(0, Math.min(totalSec - 3, Math.round(track.clipStartSec ?? 0)))
    const preferredLen = Math.max(5, Math.min(totalSec, Math.round(defaultClipSec || 30)))
    const end =
      track.clipEndSec !== undefined && track.clipEndSec > start
        ? Math.min(totalSec, Math.round(track.clipEndSec))
        : Math.min(totalSec, start + preferredLen)
    return {
      ...track,
      clipStartSec: start,
      clipEndSec: end,
    }
  }

  const selectTrack = (track: MusicTrackInfo, autoPlay = true) => {
    const prepared = withDefaultClip(track)
    onSelect(prepared)
    if (autoPlay) {
      void musicPlayer.play(prepared, volume)
    }
  }

  const updateClipRange = (startSec: number, endSec: number, previewNow = false) => {
    if (!selected) return
    const totalSec = Math.max(5, Math.round((selected.durationMs || 30000) / 1000))
    const minLen = Math.min(5, totalSec)
    const safeStart = Math.max(0, Math.min(totalSec - minLen, Math.round(startSec)))
    const safeEnd = Math.max(safeStart + minLen, Math.min(totalSec, Math.round(endSec)))
    const updated: MusicTrackInfo = {
      ...selected,
      clipStartSec: safeStart,
      clipEndSec: safeEnd,
    }
    latestSelectedRef.current = updated
    onSelect(updated)
    if (previewNow || (playback.trackId === selected.id && playback.status === 'playing')) {
      void musicPlayer.play(updated, volume)
    }
  }

  const handleUploadAudio = async (file: File | undefined) => {
    if (!file) return
    setLoadNotice(null)
    try {
      const arr = await file.arrayBuffer()
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      let durationSec = 30
      if (Ctx) {
        const ctx = new Ctx()
        const decoded = await ctx.decodeAudioData(arr.slice(0))
        durationSec = Math.max(5, Math.round(decoded.duration))
        await ctx.close()
      }
      const key = `travelmate_track_${Date.now()}`
      await saveTripAudioBlob(key, file)
      const cleanName =
        file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Song'
      const uploadedTrack = withDefaultClip({
        id: key,
        title: cleanName,
        artist: 'Device Audio',
        audioIdbKey: key,
        durationMs: durationSec * 1000,
        duration: formatSecToMMSS(durationSec),
        genre: 'Custom Upload',
        source: 'Device',
      })
      setTracks((prev) => [uploadedTrack, ...prev])
      onSelect(uploadedTrack)
      void musicPlayer.play(uploadedTrack, volume)
    } catch {
      setLoadNotice('Could not read audio file. Try MP3, M4A, WAV, AAC, or OGG.')
    }
  }

  const selectedTotalSec = selected
    ? Math.max(5, Math.round((selected.durationMs || 30000) / 1000))
    : 30
  const selectedClipStart = selected
    ? Math.max(0, Math.min(selectedTotalSec - 3, Math.round(selected.clipStartSec ?? 0)))
    : 0
  const selectedClipEnd = selected
    ? Math.max(
        selectedClipStart + Math.min(5, selectedTotalSec),
        Math.min(selectedTotalSec, Math.round(selected.clipEndSec ?? selectedTotalSec))
      )
    : 30
  const selectedClipLen = Math.max(1, selectedClipEnd - selectedClipStart)

  const waveformBars = useMemo(
    () => (selected ? buildWaveformBars(selected.id + selected.title, 44) : []),
    [selected?.id, selected?.title]
  )

  const shiftWindowToPointer = (clientX: number, previewOnFinish: boolean) => {
    if (!selected || !waveformRef.current) return
    const rect = waveformRef.current.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const targetCenter = ratio * selectedTotalSec
    const halfLen = selectedClipLen / 2
    const nextStart = Math.max(
      0,
      Math.min(selectedTotalSec - selectedClipLen, Math.round(targetCenter - halfLen))
    )
    const nextEnd = Math.min(selectedTotalSec, nextStart + selectedClipLen)
    updateClipRange(nextStart, nextEnd, previewOnFinish)
  }

  const displayedTracks = showThemesOnly ? CURATED_MUSIC_TRACKS : tracks
  const activePlayingTrack =
    displayedTracks.find((t) => t.id === playback.trackId) ||
    (selected && selected.id === playback.trackId ? selected : undefined)

  const clipDurationPresets = useMemo(() => {
    const base = [15, 30, 45, 60].filter((d) => d < selectedTotalSec)
    return base
  }, [selectedTotalSec])

  return (
    <div className="space-y-3">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg"
        className="hidden"
        onChange={(e) => {
          void handleUploadAudio(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {/* Currently Selected Track + Part / Clip Selector */}
      {selected && (
        <div className="rounded-2xl bg-blue-50/90 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => void musicPlayer.toggle(selected, volume)}
                aria-label={
                  playback.trackId === selected.id && playback.status === 'playing'
                    ? `Pause ${selected.title}`
                    : `Play selected part of ${selected.title}`
                }
                className="w-9 h-9 rounded-full bg-[#0072FF] text-white flex items-center justify-center shrink-0 cursor-pointer shadow-xs"
              >
                {playback.trackId === selected.id && playback.status === 'loading' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : playback.trackId === selected.id && playback.status === 'playing' ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {selected.title}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {selected.artist} · {formatSecToMMSS(selectedTotalSec)} total
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                musicPlayer.stop()
                onSelect(undefined)
              }}
              className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Remove
            </button>
          </div>

          {/* Interactive Song Part / Clip Trimmer */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-700 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                <Scissors className="w-3.5 h-3.5 text-[#0072FF]" />
                Select Part of Music
              </span>
              <span className="text-[11px] font-mono tabular-nums font-semibold text-[#0072FF]">
                {formatSecToMMSS(selectedClipStart)} – {formatSecToMMSS(selectedClipEnd)} (
                {selectedClipLen}s)
              </span>
            </div>

            {/* Interactive Waveform Scrubber Window */}
            <div
              ref={waveformRef}
              onPointerDown={(e) => {
                draggingWaveRef.current = true
                ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
                shiftWindowToPointer(e.clientX, false)
              }}
              onPointerMove={(e) => {
                if (!draggingWaveRef.current) return
                shiftWindowToPointer(e.clientX, false)
              }}
              onPointerUp={(e) => {
                if (!draggingWaveRef.current) return
                draggingWaveRef.current = false
                shiftWindowToPointer(e.clientX, true)
              }}
              onPointerCancel={() => {
                draggingWaveRef.current = false
              }}
              role="slider"
              aria-label="Drag to select which part of the song to keep"
              aria-valuemin={0}
              aria-valuemax={selectedTotalSec}
              aria-valuenow={selectedClipStart}
              className="relative h-12 rounded-lg bg-slate-950/95 px-1.5 flex items-center gap-[2px] select-none touch-none cursor-ew-resize overflow-hidden"
            >
              {/* Selected highlight window */}
              <div
                className="absolute inset-y-0 bg-[#0072FF]/25 border-x-2 border-[#38BDF8] pointer-events-none transition-[left,width] duration-75"
                style={{
                  left: `${(selectedClipStart / selectedTotalSec) * 100}%`,
                  width: `${Math.max(4, (selectedClipLen / selectedTotalSec) * 100)}%`,
                }}
              />

              {/* Live playback needle */}
              {playback.trackId === selected.id &&
                (playback.status === 'playing' || playback.status === 'loading') && (
                  <div
                    className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_6px_#38BDF8] pointer-events-none z-10 transition-[left] duration-200"
                    style={{
                      left: `${Math.min(
                        99,
                        Math.max(0, (playback.progressSec / Math.max(1, playback.durationSec)) * 100)
                      )}%`,
                    }}
                  />
                )}

              {waveformBars.map((heightPct, i) => {
                const barTime = (i / Math.max(1, waveformBars.length - 1)) * selectedTotalSec
                const inSelection = barTime >= selectedClipStart && barTime <= selectedClipEnd
                return (
                  <div
                    key={i}
                    className={`flex-1 rounded-full transition-colors pointer-events-none ${
                      inSelection
                        ? 'bg-gradient-to-t from-[#0072FF] to-[#38BDF8]'
                        : 'bg-slate-600/60'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                )
              })}
            </div>

            {/* Fine Start & End Range Controls */}
            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <label className="space-y-1">
                <div className="flex justify-between text-slate-600 dark:text-slate-300 font-medium">
                  <span>Start</span>
                  <span className="font-mono tabular-nums">
                    {formatSecToMMSS(selectedClipStart)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, selectedClipEnd - Math.min(5, selectedTotalSec))}
                  step={1}
                  value={selectedClipStart}
                  onChange={(e) => updateClipRange(Number(e.target.value), selectedClipEnd, false)}
                  onPointerUp={() => {
                    if (latestSelectedRef.current) void musicPlayer.play(latestSelectedRef.current, volume)
                  }}
                  onKeyUp={() => {
                    if (latestSelectedRef.current) void musicPlayer.play(latestSelectedRef.current, volume)
                  }}
                  className="w-full accent-[#0072FF] cursor-pointer"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-600 dark:text-slate-300 font-medium">
                  <span>End</span>
                  <span className="font-mono tabular-nums">
                    {formatSecToMMSS(selectedClipEnd)}
                  </span>
                </div>
                <input
                  type="range"
                  min={Math.min(selectedTotalSec, selectedClipStart + Math.min(5, selectedTotalSec))}
                  max={selectedTotalSec}
                  step={1}
                  value={selectedClipEnd}
                  onChange={(e) => updateClipRange(selectedClipStart, Number(e.target.value), false)}
                  onPointerUp={() => {
                    if (latestSelectedRef.current) void musicPlayer.play(latestSelectedRef.current, volume)
                  }}
                  onKeyUp={() => {
                    if (latestSelectedRef.current) void musicPlayer.play(latestSelectedRef.current, volume)
                  }}
                  className="w-full accent-[#0072FF] cursor-pointer"
                />
              </label>
            </div>

            {/* Clip Length Presets + Quick Song Section Jumps */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5">
              <div className="flex items-center gap-1 flex-wrap">
                {clipDurationPresets.map((len) => {
                  const isLenActive = Math.abs(selectedClipLen - len) <= 1
                  return (
                    <button
                      key={len}
                      type="button"
                      onClick={() => {
                        const nextStart = Math.min(selectedClipStart, Math.max(0, selectedTotalSec - len))
                        updateClipRange(nextStart, nextStart + len, true)
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
                        isLenActive
                          ? 'bg-[#0072FF] border-[#0072FF] text-white'
                          : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {len}s
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => updateClipRange(0, selectedTotalSec, true)}
                  className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
                    selectedClipStart === 0 && selectedClipEnd >= selectedTotalSec
                      ? 'bg-[#0072FF] border-[#0072FF] text-white'
                      : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Full
                </button>
              </div>

              {selectedTotalSec > 45 && (
                <div className="flex items-center gap-1">
                  {[
                    { label: 'Intro', pct: 0 },
                    { label: 'Verse', pct: 0.25 },
                    { label: 'Chorus', pct: 0.45 },
                  ].map((spot) => (
                    <button
                      key={spot.label}
                      type="button"
                      onClick={() => {
                        const nextStart = Math.min(
                          Math.max(0, selectedTotalSec - selectedClipLen),
                          Math.round(selectedTotalSec * spot.pct)
                        )
                        updateClipRange(nextStart, nextStart + selectedClipLen, true)
                      }}
                      className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:text-[#0072FF] cursor-pointer"
                    >
                      {spot.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void musicPlayer.toggle(selected, volume)}
              className="w-full min-h-[34px] rounded-lg bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-[11px] font-bold text-[#0072FF] flex items-center justify-center gap-1.5 cursor-pointer hover:bg-blue-50 dark:hover:bg-slate-700"
            >
              {playback.trackId === selected.id && playback.status === 'playing' ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause Selected Clip ({formatSecToMMSS(playback.progressSec)} /{' '}
                  {formatSecToMMSS(selectedClipEnd)})
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-[#0072FF]" />
                  Preview Selected Part ({formatSecToMMSS(selectedClipStart)} –{' '}
                  {formatSecToMMSS(selectedClipEnd)})
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Search Bar + Upload Audio */}
      <div className="flex gap-2">
        <div className="flex-1 relative min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void loadLibrary(query, selectedLang)
              }
            }}
            placeholder="Search songs, artists, moods..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none focus:border-[#0072FF]"
          />
        </div>
        <button
          type="button"
          onClick={() => void loadLibrary(query, selectedLang)}
          className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer hover:opacity-90 shrink-0"
        >
          {loadingList ? '…' : 'Find'}
        </button>
        <button
          type="button"
          onClick={() =>
            runWithMediaPermission(
              () => fileInputRef.current?.click(),
              'Allow TravelMate to access your audio files to add custom music from your device.'
            )
          }
          title="Upload song from device"
          className="min-h-[42px] px-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
        >
          <Upload className="w-3.5 h-3.5 text-[#0072FF]" />
          <span>Device</span>
        </button>
      </div>

      {/* Category / Language Library Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {LANGUAGE_MUSIC_FILTERS.slice(0, 12).map((lang) => {
          const active = !showThemesOnly && selectedLang === lang.id
          return (
            <button
              key={lang.id}
              type="button"
              onClick={() => {
                setSelectedLang(lang.id)
                void loadLibrary(query, lang.id)
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer border shrink-0 ${
                active
                  ? 'bg-[#0072FF] border-[#0072FF] text-white'
                  : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {lang.label}
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => {
            setShowThemesOnly(true)
            setLoadNotice(null)
          }}
          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer border shrink-0 ${
            showThemesOnly
              ? 'bg-[#0072FF] border-[#0072FF] text-white'
              : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          Travel Themes
        </button>
      </div>

      {/* Live Playback / Error Banner */}
      {(playback.error || loadNotice) && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>{playback.error || loadNotice}</span>
          <button
            type="button"
            onClick={() => void loadLibrary(query, selectedLang)}
            className="text-amber-900 dark:text-amber-100 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {/* Now Playing Progress & Volume Strip */}
      {activePlayingTrack &&
        (playback.status === 'playing' || playback.status === 'loading') && (
          <div className="rounded-xl bg-slate-900 text-white px-3 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0 flex items-center gap-2">
                {playback.status === 'loading' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8] shrink-0" />
                ) : (
                  <Music className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                )}
                <span className="font-semibold truncate">
                  {playback.status === 'loading' ? 'Buffering: ' : 'Playing: '}
                  {activePlayingTrack.title}
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                {formatSecToMMSS(playback.progressSec)} / {formatSecToMMSS(playback.clipEndSec)}
              </span>
            </div>
            <div className="h-1 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#38BDF8] transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(
                      0,
                      Math.round(
                        ((playback.progressSec - playback.clipStartSec) /
                          Math.max(1, playback.clipEndSec - playback.clipStartSec)) *
                          100
                      )
                    )
                  )}%`,
                }}
              />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  setVolume(v)
                  musicPlayer.setVolume(v)
                }}
                className="flex-1 accent-[#38BDF8] h-1 cursor-pointer"
                aria-label="Preview volume"
              />
            </div>
          </div>
        )}

      {/* Track List */}
      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-[#E6EAF2] dark:border-slate-800 bg-white dark:bg-slate-900">
        {loadingList ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0072FF]" />
            <span>Loading music library…</span>
          </div>
        ) : (
          displayedTracks.map((track) => {
            const isSelected = selected?.id === track.id
            const isThisPlaying = playback.trackId === track.id && playback.status === 'playing'
            const isThisLoading = playback.trackId === track.id && playback.status === 'loading'
            return (
              <div
                key={track.id}
                className={`flex items-center gap-2.5 px-3 py-2.5 ${
                  isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => void musicPlayer.toggle(isSelected && selected ? selected : track, volume)}
                  aria-label={isThisPlaying ? `Pause ${track.title}` : `Listen to ${track.title}`}
                  className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 cursor-pointer group"
                >
                  <SafeTrackThumb src={track.artworkUrl} alt={track.title} />
                  <div
                    className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                      isThisPlaying || isThisLoading
                        ? 'bg-black/55 opacity-100'
                        : 'bg-black/40 opacity-85 group-hover:opacity-100'
                    }`}
                  >
                    {isThisLoading ? (
                      <Loader2 className="w-4 h-4 text-white animate-spin" />
                    ) : isThisPlaying ? (
                      <Pause className="w-4 h-4 text-white" />
                    ) : (
                      <Play className="w-4 h-4 text-white ml-0.5" />
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => selectTrack(track, !isThisPlaying)}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {track.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {track.artist}
                    {track.genre ? ` · ${track.genre}` : ''}
                    {` · ${track.duration || '0:30'}`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => selectTrack(track, true)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer shrink-0 ${
                    isSelected
                      ? 'bg-[#0072FF] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isSelected ? 'Selected' : 'Use'}
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
