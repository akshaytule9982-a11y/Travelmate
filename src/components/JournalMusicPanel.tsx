import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  Flame,
  Globe,
  Loader2,
  Music,
  Pause,
  Play,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X
} from 'lucide-react'
import { MusicTrackConfig } from '../utils/journalTypes'
import {
  BUILT_IN_SOUNDSCAPES,
  LANGUAGE_MUSIC_FILTERS,
  computeWaveformPeaks,
  deleteTripAudioBlob,
  saveTripAudioBlob
} from '../utils/journalAudio'
import { musicPlayer } from '../lib/musicPlayer'
import { runWithMediaPermission } from '../lib/permissions'
import InstagramMusicTrimmer from './InstagramMusicTrimmer'

export interface CatalogTrackResult {
  id: string
  title: string
  artist: string
  album: string
  genre: string
  year?: string
  artworkUrl: string
  previewUrl: string
  durationMs: number
  isFullTrack?: boolean
}

interface JournalMusicPanelProps {
  tripId: string
  music: MusicTrackConfig
  audioBuffer: AudioBuffer | null
  waveformPeaks: number[]
  audioLoading: boolean
  onChangeMusic: (next: MusicTrackConfig) => void
  onAudioBufferReady: (buffer: AudioBuffer | null, peaks: number[]) => void
  onLoadingChange: (loading: boolean) => void
  onApplyToVideo?: () => void
  onPauseVideo?: () => void
}

function SafeArtwork({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src || failed) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-800 text-white/70">
        <Music className="w-5 h-5" />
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

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

export default function JournalMusicPanel({
  tripId,
  music,
  audioBuffer,
  waveformPeaks,
  audioLoading,
  onChangeMusic,
  onAudioBufferReady,
  onLoadingChange,
  onApplyToVideo,
  onPauseVideo
}: JournalMusicPanelProps) {
  const [sourceTab, setSourceTab] = useState<'search' | 'upload' | 'presets'>(() =>
    music.sourceType === 'upload' ? 'upload' : 'search'
  )
  const [selectedLangId, setSelectedLangId] = useState<string>('trending')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [results, setResults] = useState<CatalogTrackResult[]>([])
  const [auditionTrackId, setAuditionTrackId] = useState<string | null>(null)
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null)
  const [autoPlayKey, setAutoPlayKey] = useState<string>('')
  const [uploadError, setUploadError] = useState<string | null>(null)

  const auditionAudioRef = useRef<HTMLAudioElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const trimmerSectionRef = useRef<HTMLDivElement | null>(null)
  const listAbortRef = useRef<AbortController | null>(null)
  const listSeqRef = useRef<number>(0)
  const selectAbortRef = useRef<AbortController | null>(null)
  const selectSeqRef = useRef<number>(0)

  const activeLang =
    LANGUAGE_MUSIC_FILTERS.find(l => l.id === selectedLangId) || LANGUAGE_MUSIC_FILTERS[0]

  const stopAudition = () => {
    musicPlayer.stop()
    if (auditionAudioRef.current) {
      auditionAudioRef.current.onended = null
      auditionAudioRef.current.onerror = null
      auditionAudioRef.current.pause()
      auditionAudioRef.current.removeAttribute('src')
      auditionAudioRef.current.load()
      auditionAudioRef.current = null
    }
    setAuditionTrackId(null)
  }

  useEffect(() => {
    const unsub = musicPlayer.subscribe(state => {
      if (state.status === 'error' && state.trackId) {
        setAuditionTrackId(null)
        setSearchError(state.error || 'Preview unavailable for this song.')
      } else if (state.status === 'idle') {
        setAuditionTrackId(curr => (curr && !auditionAudioRef.current ? null : curr))
      }
    })
    return () => {
      unsub()
      stopAudition()
      listAbortRef.current?.abort()
      selectAbortRef.current?.abort()
    }
  }, [])

  const loadTrending = async (langId: string) => {
    listAbortRef.current?.abort()
    const controller = new AbortController()
    listAbortRef.current = controller
    const seq = ++listSeqRef.current

    setSearching(true)
    setSearchError(null)
    stopAudition()
    try {
      const res = await fetch(`/api/music/trending?lang=${encodeURIComponent(langId)}&limit=18`, {
        signal: controller.signal
      })
      if (!res.ok) throw new Error('Charts unavailable')
      const data = await res.json()
      if (seq !== listSeqRef.current) return
      const tracks: CatalogTrackResult[] = Array.isArray(data?.tracks) ? data.tracks : []
      setResults(tracks)
      if (tracks.length === 0) {
        setSearchError('No songs found for this filter.')
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== listSeqRef.current) return
      setSearchError('Catalog unavailable. Tap Retry or upload audio.')
      setResults([])
    } finally {
      if (seq === listSeqRef.current) {
        setSearching(false)
      }
    }
  }

  const activeQueryRef = useRef<string>('')
  const debounceTimerRef = useRef<number | null>(null)
  const mountedSearchEffectRef = useRef(false)

  const runSearch = async (queryText: string, countryCode: string) => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    const trimmed = queryText.trim()
    if (!trimmed) {
      activeQueryRef.current = ''
      loadTrending(selectedLangId)
      return
    }
    listAbortRef.current?.abort()
    const controller = new AbortController()
    listAbortRef.current = controller
    const seq = ++listSeqRef.current

    activeQueryRef.current = trimmed
    setSearching(true)
    setSearchError(null)
    stopAudition()
    try {
      const res = await fetch(
        `/api/music/search?q=${encodeURIComponent(trimmed)}&country=${encodeURIComponent(countryCode)}&limit=24`,
        { signal: controller.signal }
      )
      if (!res.ok) throw new Error('Catalog unavailable')
      const data = await res.json()
      if (seq !== listSeqRef.current || activeQueryRef.current !== trimmed) return
      const tracks: CatalogTrackResult[] = Array.isArray(data?.tracks) ? data.tracks : []
      setResults(tracks)
      if (tracks.length === 0) {
        setSearchError('No songs found for your search.')
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== listSeqRef.current) return
      if (activeQueryRef.current === trimmed) {
        setSearchError('Catalog unavailable. Tap Retry or upload audio.')
        setResults([])
      }
    } finally {
      if (seq === listSeqRef.current && activeQueryRef.current === trimmed) {
        setSearching(false)
      }
    }
  }

  useEffect(() => {
    if (sourceTab === 'search' && results.length === 0 && !searching && !searchQuery.trim()) {
      loadTrending(selectedLangId)
    }
  }, [sourceTab])

  useEffect(() => {
    if (sourceTab !== 'search') return
    if (!mountedSearchEffectRef.current) {
      mountedSearchEffectRef.current = true
      return
    }
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current)
    }
    const trimmed = searchQuery.trim()
    debounceTimerRef.current = window.setTimeout(() => {
      if (trimmed) {
        runSearch(trimmed, activeLang.country)
      } else {
        activeQueryRef.current = ''
        loadTrending(selectedLangId)
      }
    }, 380)

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current)
      }
    }
  }, [searchQuery])

  const handleLanguagePick = (langId: string) => {
    setSelectedLangId(langId)
    const nextLang = LANGUAGE_MUSIC_FILTERS.find(l => l.id === langId) || LANGUAGE_MUSIC_FILTERS[0]
    if (searchQuery.trim()) {
      runSearch(searchQuery, nextLang.country)
    } else {
      loadTrending(langId)
    }
  }

  const handleToggleAudition = async (track: CatalogTrackResult, e: React.MouseEvent) => {
    e.stopPropagation()
    if (auditionTrackId === track.id) {
      stopAudition()
      return
    }
    stopAudition()
    onPauseVideo?.()
    setSearchError(null)
    setAuditionTrackId(track.id)
    await musicPlayer.play(
      {
        id: track.id,
        title: track.title,
        artist: track.artist,
        previewUrl: track.previewUrl,
        artworkUrl: track.artworkUrl,
        durationMs: track.durationMs,
        genre: track.genre,
      },
      Math.max(0.35, music.volume)
    )
  }

  const handleSelectCatalogTrack = async (track: CatalogTrackResult) => {
    stopAudition()
    onPauseVideo?.()
    selectAbortRef.current?.abort()
    const controller = new AbortController()
    selectAbortRef.current = controller
    const seq = ++selectSeqRef.current

    setLoadingTrackId(track.id)
    onLoadingChange(true)
    setSearchError(null)
    try {
      const streamUrl = `/api/music/stream?url=${encodeURIComponent(track.previewUrl)}`
      const res = await fetch(streamUrl, { signal: controller.signal })
      if (!res.ok) throw new Error('Audio stream failed')
      const ctype = (res.headers.get('content-type') || '').toLowerCase()
      if (ctype.includes('text/html') || ctype.includes('application/json')) {
        throw new Error('Invalid audio response')
      }
      const blob = await res.blob()
      if (seq !== selectSeqRef.current) return
      const arr = await blob.arrayBuffer()
      if (seq !== selectSeqRef.current) return
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      const ctx = new AudioCtx()
      const decoded = await ctx.decodeAudioData(arr)
      await ctx.close()
      if (seq !== selectSeqRef.current) return

      await saveTripAudioBlob(`travelmate_journal_audio_${tripId}`, blob)
      if (seq !== selectSeqRef.current) return
      const peaks = computeWaveformPeaks(decoded, 90)
      onAudioBufferReady(decoded, peaks)
      const dur = Math.round(decoded.duration * 10) / 10
      const defaultStart = dur > 90 ? Math.round(dur * 0.28 * 10) / 10 : 0
      onChangeMusic({
        ...music,
        sourceType: 'catalog',
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        languageLabel:
          activeLang.id === 'all' || activeLang.id === 'trending'
            ? track.genre || 'Trending'
            : activeLang.label,
        artworkUrl: track.artworkUrl,
        previewUrl: track.previewUrl,
        durationSec: dur,
        trimStartSec: defaultStart,
        clipDurationSec: Math.min(30, Math.max(5, dur))
      })
      setAutoPlayKey(`${track.id}-${Date.now()}`)
      trimmerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== selectSeqRef.current) return
      setSearchError('Could not load this song. Pick another track or upload an audio file.')
    } finally {
      if (seq === selectSeqRef.current) {
        setLoadingTrackId(null)
        onLoadingChange(false)
      }
    }
  }

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadError(null)
    stopAudition()
    onLoadingChange(true)

    try {
      const arr = await file.arrayBuffer()
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      const ctx = new AudioCtx()
      const decoded = await ctx.decodeAudioData(arr.slice(0))
      await ctx.close()

      await saveTripAudioBlob(`travelmate_journal_audio_${tripId}`, file)
      const peaks = computeWaveformPeaks(decoded, 90)
      onAudioBufferReady(decoded, peaks)

      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Song'
      const trackId = `upload-${Date.now()}`
      const dur = Math.round(decoded.duration * 10) / 10
      onChangeMusic({
        ...music,
        sourceType: 'upload',
        trackId,
        title: cleanName,
        artist: 'Device Audio',
        languageLabel: 'Custom',
        artworkUrl: undefined,
        previewUrl: undefined,
        durationSec: dur,
        trimStartSec: 0,
        clipDurationSec: Math.min(30, Math.max(5, dur))
      })
      setAutoPlayKey(`${trackId}-${Date.now()}`)
      trimmerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    } catch {
      setUploadError('Unsupported audio format. Try MP3, M4A, WAV, AAC, or OGG.')
    } finally {
      onLoadingChange(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSelectPreset = async (presetId: string) => {
    const preset = BUILT_IN_SOUNDSCAPES.find(p => p.id === presetId)
    if (!preset) return
    stopAudition()
    await deleteTripAudioBlob(`travelmate_journal_audio_${tripId}`)
    onAudioBufferReady(null, [])
    onChangeMusic({
      ...music,
      sourceType: 'preset',
      presetId: preset.id,
      trackId: preset.id,
      title: preset.title,
      artist: 'TravelMate Score',
      languageLabel: preset.region,
      artworkUrl: undefined,
      previewUrl: undefined,
      durationSec: 30,
      trimStartSec: 0,
      clipDurationSec: 30
    })
  }

  const handleDisableMusic = async () => {
    stopAudition()
    await deleteTripAudioBlob(`travelmate_journal_audio_${tripId}`)
    onAudioBufferReady(null, [])
    onChangeMusic({
      ...music,
      sourceType: 'none',
      title: 'Muted',
      artist: '',
      languageLabel: 'Silent'
    })
  }

  return (
    <div className="space-y-5 text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm"
        onChange={handleUploadAudioFile}
        className="hidden"
      />

      {/* Selected Track Sleeve + Trimmer */}
      <div ref={trimmerSectionRef} className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-800 border border-white/10 shrink-0 flex items-center justify-center shadow-sm">
              <SafeArtwork src={music.artworkUrl} alt={music.title} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate flex items-center gap-2">
                <span className="truncate">{music.title}</span>
                {audioLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8] shrink-0" />}
              </div>
              <div className="text-xs text-slate-400 truncate mt-0.5 tabular-nums">
                {music.sourceType === 'none'
                  ? 'Silent track'
                  : `${music.artist} · ${music.languageLabel} · ${formatSec(music.durationSec)}`}
              </div>
            </div>
          </div>

          {music.sourceType !== 'none' && (
            <button
              type="button"
              onClick={handleDisableMusic}
              className="min-w-[40px] min-h-[40px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-red-500/20 text-slate-300 hover:text-red-300 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              aria-label="Remove music"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {(music.sourceType === 'upload' || music.sourceType === 'catalog') && (
          <InstagramMusicTrimmer
            music={music}
            audioBuffer={audioBuffer}
            waveformPeaks={waveformPeaks}
            autoPlayKey={autoPlayKey}
            onChangeMusic={onChangeMusic}
            onApplyToVideo={onApplyToVideo}
          />
        )}

        {music.sourceType !== 'none' && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="flex items-center gap-2.5 flex-1 min-w-[160px]">
              <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={music.volume}
                onChange={e => onChangeMusic({ ...music, volume: Number(e.target.value) })}
                className="flex-1 accent-[#38BDF8] cursor-pointer"
                aria-label="Music volume"
              />
              <span className="text-[11px] font-mono tabular-nums text-slate-400 w-9 text-right">
                {Math.round(music.volume * 100)}%
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeMusic({ ...music, fadeIn: !music.fadeIn })}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  music.fadeIn
                    ? 'bg-white text-[#0A0C12] border-white'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                Fade In
              </button>
              <button
                type="button"
                onClick={() => onChangeMusic({ ...music, fadeOut: !music.fadeOut })}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  music.fadeOut
                    ? 'bg-white text-[#0A0C12] border-white'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                Fade Out
              </button>
              {(music.sourceType === 'upload' || music.sourceType === 'catalog') && (
                <button
                  type="button"
                  onClick={() => onChangeMusic({ ...music, loop: !music.loop })}
                  className={`px-2.5 py-1.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    music.loop
                      ? 'bg-white text-[#0A0C12] border-white'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  Loop
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Music Source Tabs */}
      <div className="space-y-3.5 pt-4 border-t border-white/[0.08]">
        <div className="grid grid-cols-3 gap-1 p-1 bg-white/[0.04] border border-white/[0.08] rounded-xl">
          <button
            type="button"
            onClick={() => setSourceTab('search')}
            className={`px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
              sourceTab === 'search' ? 'bg-white text-[#0A0C12]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Tracks</span>
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('upload')}
            className={`px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
              sourceTab === 'upload' ? 'bg-white text-[#0A0C12]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload</span>
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('presets')}
            className={`px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
              sourceTab === 'presets' ? 'bg-white text-[#0A0C12]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Scores</span>
          </button>
        </div>

        {sourceTab === 'search' && (
          <div className="space-y-3">
            <form
              onSubmit={e => {
                e.preventDefault()
                if (searchQuery.trim()) {
                  runSearch(searchQuery, activeLang.country)
                } else {
                  loadTrending(selectedLangId)
                }
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search song, artist, or mood..."
                  className="w-full min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-8 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8] transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      loadTrending(selectedLangId)
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-4 py-2 min-h-[42px] rounded-xl bg-[#0072FF] text-white text-xs font-bold hover:bg-[#005FD4] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {searching ? '…' : 'Search'}
              </button>
            </form>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {LANGUAGE_MUSIC_FILTERS.map(lang => {
                const active = lang.id === selectedLangId
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => handleLanguagePick(lang.id)}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                      active
                        ? 'bg-white text-[#0A0C12] border-white'
                        : 'bg-white/[0.03] text-slate-300 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {lang.id === 'trending' && <Flame className="w-3 h-3 text-amber-500" />}
                    <span>{lang.label}</span>
                  </button>
                )
              })}
            </div>

            {searchError && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2">
                <span>{searchError}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) runSearch(searchQuery, activeLang.country)
                    else loadTrending(selectedLangId)
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {searching ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
                <span>Curating tracks…</span>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07] border border-white/10 rounded-2xl overflow-hidden max-h-[340px] overflow-y-auto bg-[#0B0E16]">
                {results.map(track => {
                  const isApplied = music.sourceType === 'catalog' && music.trackId === track.id
                  const isPreviewing = auditionTrackId === track.id
                  const isLoadingThis = loadingTrackId === track.id
                  return (
                    <div
                      key={track.id}
                      onClick={() => handleSelectCatalogTrack(track)}
                      className={`p-3 flex items-center gap-3 transition-colors cursor-pointer ${
                        isApplied ? 'bg-[#0072FF]/15' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-800 border border-white/10 shrink-0">
                        <SafeArtwork src={track.artworkUrl} alt={track.title} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate">
                          {track.title}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
                          {track.artist}
                          {track.year ? ` · ${track.year}` : ''}
                          {' · '}
                          {formatSec(track.durationMs / 1000)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={e => handleToggleAudition(track, e)}
                          className="min-w-[36px] min-h-[36px] rounded-lg border border-white/10 bg-white/[0.05] text-white flex items-center justify-center hover:bg-white/15 transition-colors cursor-pointer"
                          aria-label={isPreviewing ? `Pause ${track.title}` : `Preview ${track.title}`}
                        >
                          {isPreviewing ? (
                            <Pause className="w-3.5 h-3.5 text-[#38BDF8]" />
                          ) : (
                            <Play className="w-3.5 h-3.5 ml-0.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation()
                            handleSelectCatalogTrack(track)
                          }}
                          disabled={isLoadingThis}
                          className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1 ${
                            isApplied
                              ? 'bg-[#0072FF] text-white'
                              : 'bg-white text-[#0A0C12] hover:bg-slate-200'
                          }`}
                        >
                          {isLoadingThis ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isApplied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <span>Select</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {sourceTab === 'upload' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(
                  () => fileInputRef.current?.click(),
                  'Allow TravelMate to access your audio files to add custom soundtrack music.'
                )
              }
              disabled={audioLoading}
              className="w-full border border-dashed border-white/20 rounded-2xl p-6 text-center space-y-2 bg-white/[0.02] hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <div className="w-11 h-11 rounded-full bg-[#0072FF]/20 text-[#38BDF8] mx-auto flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div className="text-sm font-bold text-white">
                {audioLoading ? 'Loading Audio…' : 'Upload Personal Audio'}
              </div>
              <div className="text-xs text-slate-400">MP3 · M4A · WAV · AAC · OGG</div>
            </button>

            {uploadError && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {uploadError}
              </div>
            )}
          </div>
        )}

        {sourceTab === 'presets' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {BUILT_IN_SOUNDSCAPES.map(preset => {
              const active = music.sourceType === 'preset' && music.presetId === preset.id
              const isPreviewing = auditionTrackId === preset.id
              return (
                <div
                  key={preset.id}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2.5 min-h-[60px] ${
                    active
                      ? 'bg-[#0072FF]/15 border-[#38BDF8]'
                      : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation()
                      if (isPreviewing) {
                        stopAudition()
                      } else {
                        stopAudition()
                        onPauseVideo?.()
                        setAuditionTrackId(preset.id)
                        void musicPlayer.play(
                          {
                            id: preset.id,
                            soundscapeId: preset.id,
                            title: preset.title,
                            artist: 'TravelMate Score',
                            durationMs: 30000,
                          },
                          Math.max(0.35, music.volume)
                        )
                      }
                    }}
                    aria-label={isPreviewing ? `Pause ${preset.title}` : `Listen to ${preset.title}`}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    {isPreviewing ? (
                      <Pause className="w-3.5 h-3.5 text-[#38BDF8]" />
                    ) : (
                      <Play className="w-3.5 h-3.5 ml-0.5" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{preset.title}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{preset.region}</div>
                  </div>
                  {active && (
                    <div className="w-5 h-5 rounded-full bg-[#0072FF] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
