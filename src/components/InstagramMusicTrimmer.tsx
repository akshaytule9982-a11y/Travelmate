import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Pause, Play, Scissors } from 'lucide-react'
import { MusicTrackConfig } from '../utils/journalTypes'

interface InstagramMusicTrimmerProps {
  music: MusicTrackConfig
  audioBuffer: AudioBuffer | null
  waveformPeaks: number[]
  autoPlayKey?: string
  onChangeMusic: (next: MusicTrackConfig) => void
  onApplyToVideo?: () => void
}

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

const MIN_CLIP_SEC = 5
const MAX_CLIP_SEC = 30

export default function InstagramMusicTrimmer({
  music,
  audioBuffer,
  waveformPeaks,
  autoPlayKey,
  onChangeMusic,
  onApplyToVideo
}: InstagramMusicTrimmerProps) {
  const trackDur = Math.max(1, audioBuffer?.duration || music.durationSec || 30)
  const effectiveMaxClip = Math.min(MAX_CLIP_SEC, Math.max(MIN_CLIP_SEC, trackDur))
  const clipDur = Math.min(effectiveMaxClip, Math.max(MIN_CLIP_SEC, music.clipDurationSec || effectiveMaxClip))
  const maxStart = Math.max(0, trackDur - clipDur)
  const trimStart = Math.min(maxStart, Math.max(0, music.trimStartSec || 0))
  const trimEnd = Math.min(trackDur, trimStart + clipDur)

  const [auditioning, setAuditioning] = useState(false)
  const [playheadOffsetSec, setPlayheadOffsetSec] = useState(0)
  const [appliedFlash, setAppliedFlash] = useState(false)

  const trackRef = useRef<HTMLDivElement | null>(null)
  const dragModeRef = useRef<'move' | 'left' | 'right' | null>(null)
  const dragOriginRef = useRef<{
    clientX: number
    startTrim: number
    startClip: number
    trackWidth: number
  }>({ clientX: 0, startTrim: 0, startClip: 30, trackWidth: 300 })

  const audioCtxRef = useRef<AudioContext | null>(null)
  const srcNodeRef = useRef<AudioBufferSourceNode | null>(null)
  const rafRef = useRef<number>(0)
  const playStartPerfRef = useRef<number>(0)

  const stopClipPreview = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    if (srcNodeRef.current) {
      try {
        srcNodeRef.current.stop()
        srcNodeRef.current.disconnect()
      } catch {}
      srcNodeRef.current = null
    }
    setAuditioning(false)
    setPlayheadOffsetSec(0)
  }, [])

  const startClipPreview = useCallback(
    async (startAtSec: number, durSec: number) => {
      if (!audioBuffer) return
      stopClipPreview()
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

        const gain = ctx.createGain()
        gain.gain.value = Math.max(0.2, music.volume)
        gain.connect(ctx.destination)

        const src = ctx.createBufferSource()
        src.buffer = audioBuffer
        src.loop = true
        src.loopStart = startAtSec
        src.loopEnd = Math.min(audioBuffer.duration, startAtSec + durSec)
        src.connect(gain)
        src.start(0, startAtSec)

        srcNodeRef.current = src
        setAuditioning(true)
        playStartPerfRef.current = performance.now()

        const tick = (now: number) => {
          const elapsed = (now - playStartPerfRef.current) / 1000
          setPlayheadOffsetSec(elapsed % Math.max(0.5, durSec))
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      } catch {
        setAuditioning(false)
      }
    },
    [audioBuffer, music.volume, stopClipPreview]
  )

  useEffect(() => {
    return () => {
      stopClipPreview()
      try {
        audioCtxRef.current?.close()
      } catch {}
    }
  }, [stopClipPreview])

  // Stop audition smoothly if track switches
  useEffect(() => {
    stopClipPreview()
  }, [music.trackId, stopClipPreview])

  // Auto-play the selected clip whenever a new track finishes decoding (Instagram Stories flow)
  const lastAutoKeyRef = useRef<string>('')
  useEffect(() => {
    if (!autoPlayKey || !audioBuffer || lastAutoKeyRef.current === autoPlayKey) return
    lastAutoKeyRef.current = autoPlayKey
    startClipPreview(trimStart, clipDur)
  }, [autoPlayKey, audioBuffer, trimStart, clipDur, startClipPreview])

  // Restart loop seamlessly when user finishes dragging a new region while auditioning
  const latestTrimRef = useRef({ trimStart, clipDur, auditioning })
  latestTrimRef.current = { trimStart, clipDur, auditioning }

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const mode = dragModeRef.current
      if (!mode) return
      const { clientX, startTrim, startClip, trackWidth } = dragOriginRef.current
      const dx = e.clientX - clientX
      const dtSec = (dx / Math.max(80, trackWidth)) * trackDur

      if (mode === 'move') {
        const nextStart = Math.min(Math.max(0, trackDur - startClip), Math.max(0, startTrim + dtSec))
        onChangeMusic({
          ...music,
          trimStartSec: Math.round(nextStart * 10) / 10,
          clipDurationSec: Math.round(startClip * 10) / 10
        })
      } else if (mode === 'left') {
        const fixedEnd = startTrim + startClip
        const minStartAllowed = Math.max(0, fixedEnd - effectiveMaxClip)
        const maxStartAllowed = Math.max(0, fixedEnd - MIN_CLIP_SEC)
        const nextStart = Math.min(maxStartAllowed, Math.max(minStartAllowed, startTrim + dtSec))
        const nextClip = fixedEnd - nextStart
        onChangeMusic({
          ...music,
          trimStartSec: Math.round(nextStart * 10) / 10,
          clipDurationSec: Math.round(nextClip * 10) / 10
        })
      } else if (mode === 'right') {
        const maxClipAllowed = Math.min(effectiveMaxClip, trackDur - startTrim)
        const nextClip = Math.min(maxClipAllowed, Math.max(MIN_CLIP_SEC, startClip + dtSec))
        onChangeMusic({
          ...music,
          trimStartSec: Math.round(startTrim * 10) / 10,
          clipDurationSec: Math.round(nextClip * 10) / 10
        })
      }
    }

    const handlePointerUp = () => {
      if (!dragModeRef.current) return
      dragModeRef.current = null
      if (latestTrimRef.current.auditioning) {
        startClipPreview(latestTrimRef.current.trimStart, latestTrimRef.current.clipDur)
      }
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [trackDur, effectiveMaxClip, music, onChangeMusic, startClipPreview])

  const beginDrag = (e: React.PointerEvent, mode: 'move' | 'left' | 'right') => {
    e.stopPropagation()
    e.preventDefault()
    const rect = trackRef.current?.getBoundingClientRect()
    dragModeRef.current = mode
    dragOriginRef.current = {
      clientX: e.clientX,
      startTrim: trimStart,
      startClip: clipDur,
      trackWidth: rect?.width || 300
    }
  }

  const handleTrackTap = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current) return
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const tappedSec = ratio * trackDur
    const nextStart = Math.min(maxStart, Math.max(0, tappedSec - clipDur / 2))
    const rounded = Math.round(nextStart * 10) / 10
    onChangeMusic({
      ...music,
      trimStartSec: rounded
    })
    startClipPreview(rounded, clipDur)
  }

  const nudgeStart = (deltaSec: number) => {
    const nextStart = Math.round(Math.min(maxStart, Math.max(0, trimStart + deltaSec)) * 10) / 10
    onChangeMusic({ ...music, trimStartSec: nextStart })
    if (auditioning) startClipPreview(nextStart, clipDur)
  }

  const setClipPreset = (sec: number) => {
    const clamped = Math.min(effectiveMaxClip, Math.max(MIN_CLIP_SEC, sec))
    const nextStart = Math.round(Math.min(Math.max(0, trackDur - clamped), trimStart) * 10) / 10
    onChangeMusic({ ...music, trimStartSec: nextStart, clipDurationSec: clamped })
    if (auditioning) startClipPreview(nextStart, clamped)
  }

  const jumpToRatio = (ratio: number) => {
    const targetCenter = ratio * trackDur
    const nextStart = Math.round(Math.min(maxStart, Math.max(0, targetCenter)) * 10) / 10
    onChangeMusic({ ...music, trimStartSec: nextStart })
    startClipPreview(nextStart, clipDur)
  }

  const displayBars =
    waveformPeaks.length > 0
      ? waveformPeaks
      : Array.from({ length: 90 }, (_, i) => 0.22 + 0.65 * Math.abs(Math.sin(i * 0.37 + 0.9)))

  const leftPct = (trimStart / trackDur) * 100
  const widthPct = Math.max(4, Math.min(100 - leftPct, (clipDur / trackDur) * 100))
  const playheadPct = ((trimStart + playheadOffsetSec) / trackDur) * 100

  return (
    <div className="rounded-2xl bg-[#0D1018] border border-white/[0.08] text-white p-4 space-y-4">
      {/* Header Row: Time Window & Play Preview */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            disabled={!audioBuffer}
            onClick={() => {
              if (auditioning) stopClipPreview()
              else startClipPreview(trimStart, clipDur)
            }}
            className="min-w-[44px] min-h-[44px] rounded-full bg-white text-[#0A0C12] flex items-center justify-center hover:bg-slate-200 transition-colors cursor-pointer disabled:opacity-40 shrink-0 shadow-sm"
            aria-label={auditioning ? 'Pause selected song clip' : 'Preview selected song clip'}
          >
            {auditioning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <div className="min-w-0">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5 font-mono tabular-nums">
              <Scissors className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span>
                {formatMMSS(trimStart)} – {formatMMSS(trimEnd)}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
              {Math.round(clipDur)}s window · {formatMMSS(trackDur)} total
            </div>
          </div>
        </div>

        {/* Clip Length Presets */}
        <div className="flex items-center gap-1 p-1 bg-white/[0.05] border border-white/[0.08] rounded-xl shrink-0">
          {[10, 15, 20, 30]
            .filter(d => d <= Math.ceil(trackDur) || d === 30)
            .map(sec => {
              const target = Math.min(effectiveMaxClip, sec)
              const active = Math.abs(clipDur - target) < 0.6
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setClipPreset(sec)}
                  className={`px-2.5 py-1.5 min-h-[32px] rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    active ? 'bg-white text-[#0A0C12]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {sec}s
                </button>
              )
            })}
        </div>
      </div>

      {/* Draggable Full-Song Waveform Track */}
      <div className="space-y-1.5">
        <div
          ref={trackRef}
          onPointerDown={handleTrackTap}
          className="relative h-24 rounded-xl bg-[#07090E] border border-white/10 px-2 flex items-center gap-[2px] select-none touch-none cursor-pointer overflow-hidden"
        >
          {/* Full Song Waveform Bars */}
          {displayBars.map((peak, idx) => {
            const barSec = (idx / displayBars.length) * trackDur
            const inClip = barSec >= trimStart && barSec <= trimEnd
            return (
              <div
                key={idx}
                style={{ height: `${Math.round(peak * 78)}%` }}
                className={`flex-1 rounded-full transition-colors duration-100 ${
                  inClip ? 'bg-[#38BDF8]' : 'bg-white/15'
                }`}
              />
            )
          })}

          {/* Draggable Selection Window Frame */}
          <div
            onPointerDown={e => beginDrag(e, 'move')}
            style={{ left: `${leftPct}%`, width: `${widthPct}%`, minWidth: '34px' }}
            className="absolute inset-y-1 rounded-lg border-2 border-white/95 bg-[#0072FF]/20 cursor-grab active:cursor-grabbing flex items-center justify-between touch-none shadow-[0_0_20px_rgba(0,114,255,0.22)]"
          >
            {/* Left Trim Handle */}
            <div
              onPointerDown={e => beginDrag(e, 'left')}
              className="w-4 h-full -ml-1 flex items-center justify-center cursor-ew-resize touch-none"
              aria-label="Adjust clip start"
            >
              <div className="w-1 h-8 rounded-full bg-white shadow" />
            </div>

            {/* Right Trim Handle */}
            <div
              onPointerDown={e => beginDrag(e, 'right')}
              className="w-4 h-full -mr-1 flex items-center justify-center cursor-ew-resize touch-none"
              aria-label="Adjust clip length"
            >
              <div className="w-1 h-8 rounded-full bg-white shadow" />
            </div>
          </div>

          {/* Live Audition Playhead */}
          {auditioning && (
            <div
              style={{ left: `${Math.min(99.5, Math.max(0.5, playheadPct))}%` }}
              className="absolute inset-y-1 w-[2px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.95)] pointer-events-none"
            />
          )}
        </div>

        {/* Full-Track Timeline Ruler */}
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 px-1">
          <span>0:00</span>
          {trackDur > 60 && <span>{formatMMSS(trackDur * 0.25)}</span>}
          {trackDur > 60 && <span>{formatMMSS(trackDur * 0.5)}</span>}
          {trackDur > 60 && <span>{formatMMSS(trackDur * 0.75)}</span>}
          <span>{formatMMSS(trackDur)}</span>
        </div>
      </div>

      {/* Bottom Fine-Tune & Apply Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => nudgeStart(-5)}
            disabled={trimStart <= 0}
            className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 disabled:opacity-35 cursor-pointer whitespace-nowrap tabular-nums"
          >
            -5s
          </button>
          <button
            type="button"
            onClick={() => nudgeStart(-1)}
            disabled={trimStart <= 0}
            className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 disabled:opacity-35 cursor-pointer whitespace-nowrap tabular-nums"
          >
            -1s
          </button>
          <button
            type="button"
            onClick={() => nudgeStart(1)}
            disabled={trimStart >= maxStart}
            className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 disabled:opacity-35 cursor-pointer whitespace-nowrap tabular-nums"
          >
            +1s
          </button>
          <button
            type="button"
            onClick={() => nudgeStart(5)}
            disabled={trimStart >= maxStart}
            className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 disabled:opacity-35 cursor-pointer whitespace-nowrap tabular-nums"
          >
            +5s
          </button>

          {trackDur > 45 && (
            <>
              <button
                type="button"
                onClick={() => jumpToRatio(0)}
                className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                Intro
              </button>
              <button
                type="button"
                onClick={() => jumpToRatio(0.24)}
                className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                Verse
              </button>
              <button
                type="button"
                onClick={() => jumpToRatio(0.45)}
                className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                Chorus
              </button>
              <button
                type="button"
                onClick={() => jumpToRatio(0.7)}
                className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] text-xs font-semibold hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                Bridge
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            stopClipPreview()
            setAppliedFlash(true)
            setTimeout(() => setAppliedFlash(false), 1400)
            onApplyToVideo?.()
          }}
          className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0072FF] text-white text-xs font-bold hover:bg-[#005FD4] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{appliedFlash ? 'Applied' : 'Apply Clip'}</span>
        </button>
      </div>
    </div>
  )
}
