import type { MusicTrackInfo } from './createStore'
import {
  loadTripAudioBlob,
  scheduleSynthesizedSoundscape,
  type ScheduledAudioHandle,
} from '../utils/journalAudio'

export interface PlaybackState {
  trackId: string | null
  status: 'idle' | 'loading' | 'playing' | 'error'
  progressSec: number
  durationSec: number
  clipStartSec: number
  clipEndSec: number
  error?: string
}

type Listener = (state: PlaybackState) => void

class UnifiedMusicPlayer {
  private audioEl: HTMLAudioElement | null = null
  private objectUrl: string | null = null
  private audioCtx: AudioContext | null = null
  private bufferSource: AudioBufferSourceNode | null = null
  private soundscapeHandle: ScheduledAudioHandle | null = null
  private timerId: number | null = null
  private playStartedAt = 0
  private currentVolume = 0.85
  private listeners = new Set<Listener>()
  private seq = 0

  private state: PlaybackState = {
    trackId: null,
    status: 'idle',
    progressSec: 0,
    durationSec: 30,
    clipStartSec: 0,
    clipEndSec: 30,
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(partial: Partial<PlaybackState>) {
    this.state = { ...this.state, ...partial }
    for (const listener of this.listeners) {
      listener(this.state)
    }
  }

  getState(): PlaybackState {
    return this.state
  }

  setVolume(vol: number) {
    this.currentVolume = Math.max(0, Math.min(1, vol))
    if (this.audioEl) {
      this.audioEl.volume = this.currentVolume
    }
  }

  stop() {
    this.seq++
    if (this.timerId !== null) {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
    if (this.audioEl) {
      this.audioEl.onloadedmetadata = null
      this.audioEl.onended = null
      this.audioEl.onerror = null
      this.audioEl.ontimeupdate = null
      try {
        this.audioEl.pause()
        this.audioEl.removeAttribute('src')
        this.audioEl.load()
      } catch {}
      this.audioEl = null
    }
    if (this.objectUrl) {
      try {
        URL.revokeObjectURL(this.objectUrl)
      } catch {}
      this.objectUrl = null
    }
    if (this.bufferSource) {
      try {
        this.bufferSource.stop()
        this.bufferSource.disconnect()
      } catch {}
      this.bufferSource = null
    }
    if (this.soundscapeHandle) {
      try {
        this.soundscapeHandle.stop()
      } catch {}
      this.soundscapeHandle = null
    }
    this.emit({
      trackId: null,
      status: 'idle',
      progressSec: 0,
      error: undefined,
    })
  }

  async toggle(track: MusicTrackInfo, volume = this.currentVolume): Promise<void> {
    if (
      this.state.trackId === track.id &&
      (this.state.status === 'playing' || this.state.status === 'loading')
    ) {
      this.stop()
      return
    }
    await this.play(track, volume)
  }

  private resolveClipBounds(track: MusicTrackInfo, totalSec: number) {
    const safeTotal = Math.max(5, totalSec)
    const start = Math.max(0, Math.min(safeTotal - 2, Math.floor(track.clipStartSec ?? 0)))
    const rawEnd = track.clipEndSec !== undefined ? Math.ceil(track.clipEndSec) : safeTotal
    const end = rawEnd > start ? Math.min(safeTotal, rawEnd) : safeTotal
    return { clipStart: start, clipEnd: end }
  }

  async play(track: MusicTrackInfo, volume = this.currentVolume): Promise<void> {
    this.stop()
    const mySeq = this.seq
    this.currentVolume = Math.max(0, Math.min(1, volume))
    const fallbackDur = Math.max(10, Math.round((track.durationMs || 30000) / 1000))
    const { clipStart, clipEnd } = this.resolveClipBounds(track, fallbackDur)

    this.emit({
      trackId: track.id,
      status: 'loading',
      progressSec: clipStart,
      durationSec: fallbackDur,
      clipStartSec: clipStart,
      clipEndSec: clipEnd,
      error: undefined,
    })

    // 1. Device audio uploaded & stored in IndexedDB
    if (track.audioIdbKey) {
      const blob = await loadTripAudioBlob(track.audioIdbKey)
      if (mySeq !== this.seq) return
      if (blob) {
        const blobUrl = URL.createObjectURL(blob)
        this.objectUrl = blobUrl
        const played = await this.playAudioElement(blobUrl, mySeq, fallbackDur, clipStart, clipEnd, true)
        if (played) return
        const bufPlayed = await this.playArrayBufferFallback(
          await blob.arrayBuffer(),
          mySeq,
          clipStart,
          clipEnd
        )
        if (bufPlayed) return
      }
      this.emit({
        trackId: track.id,
        status: 'error',
        error: 'Saved device audio could not be decoded. Try re-uploading the file.',
      })
      return
    }

    // 2. Remote live track via CORS-safe /api/music/stream proxy
    if (track.previewUrl) {
      const streamUrl =
        track.previewUrl.startsWith('http') && !track.previewUrl.includes('/api/music/')
          ? `/api/music/stream?url=${encodeURIComponent(track.previewUrl)}`
          : track.previewUrl

      const playedDirect = await this.playAudioElement(
        streamUrl,
        mySeq,
        fallbackDur,
        clipStart,
        clipEnd,
        false
      )
      if (playedDirect || mySeq !== this.seq) return

      // Web Audio buffer decode fallback if HTML5 <audio> element hits range/codec quirk
      try {
        const res = await fetch(streamUrl, { signal: AbortSignal.timeout(15000) })
        if (mySeq !== this.seq) return
        if (res.ok) {
          const arr = await res.arrayBuffer()
          if (mySeq !== this.seq) return
          const ok = await this.playArrayBufferFallback(arr, mySeq, clipStart, clipEnd)
          if (ok) return
        }
      } catch {
        // Handled cleanly below
      }

      if (mySeq === this.seq) {
        this.emit({
          trackId: track.id,
          status: 'error',
          error: `Audio unavailable for "${track.title}". Try another song or pick a Travel Theme.`,
        })
      }
      return
    }

    // 3. Built-in polyphonic synthesized travel soundscape
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) throw new Error('AudioContext unsupported')
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new Ctx()
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume()
      }
      if (mySeq !== this.seq) return

      const dur = 30
      const themeBounds = this.resolveClipBounds(track, dur)
      const clipLen = Math.max(3, themeBounds.clipEnd - themeBounds.clipStart)
      const presetId = track.soundscapeId || this.mapLegacyCuratedPreset(track.id)
      this.soundscapeHandle = scheduleSynthesizedSoundscape(
        this.audioCtx,
        this.audioCtx.destination,
        presetId,
        0,
        clipLen,
        this.currentVolume,
        true,
        true
      )
      this.startSyntheticProgress(mySeq, themeBounds.clipStart, themeBounds.clipEnd, dur)
      this.emit({
        trackId: track.id,
        status: 'playing',
        progressSec: themeBounds.clipStart,
        durationSec: dur,
        clipStartSec: themeBounds.clipStart,
        clipEndSec: themeBounds.clipEnd,
        error: undefined,
      })
    } catch {
      if (mySeq === this.seq) {
        this.emit({
          trackId: track.id,
          status: 'error',
          error: 'Audio playback was blocked by browser permissions. Tap Play again.',
        })
      }
    }
  }

  private mapLegacyCuratedPreset(id: string): string {
    if (id.includes('2') || id.includes('bansuri')) return 'himalayan-bansuri'
    if (id.includes('3') || id.includes('spanish')) return 'spanish-coast'
    if (id.includes('4') || id.includes('paris')) return 'parisian-waltz'
    if (id.includes('5') || id.includes('tokyo')) return 'tokyo-lofi'
    if (id.includes('desert')) return 'desert-oud'
    if (id.includes('seoul')) return 'seoul-indie'
    return 'acoustic-wanderer'
  }

  private playAudioElement(
    src: string,
    mySeq: number,
    fallbackDur: number,
    clipStart: number,
    clipEnd: number,
    isBlob: boolean
  ): Promise<boolean> {
    return new Promise((resolve) => {
      if (mySeq !== this.seq) {
        resolve(false)
        return
      }
      const audio = new Audio()
      if (!isBlob) {
        audio.crossOrigin = 'anonymous'
      }
      audio.preload = 'auto'
      audio.volume = this.currentVolume
      if (clipStart > 0.25) {
        audio.muted = true
      }
      this.audioEl = audio

      let effectiveTotal = fallbackDur
      let effectiveStart = clipStart
      let effectiveEnd = clipEnd > clipStart ? clipEnd : fallbackDur
      let seekApplied = clipStart <= 0.25
      let settled = false

      const settle = (ok: boolean) => {
        if (settled) return
        settled = true
        resolve(ok)
      }

      const applySeekAndUnmute = () => {
        if (mySeq !== this.seq) return
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          effectiveTotal = Math.round(audio.duration)
          effectiveStart = Math.max(0, Math.min(clipStart, Math.max(0, effectiveTotal - 1)))
          effectiveEnd =
            clipEnd > effectiveStart ? Math.min(clipEnd, effectiveTotal) : effectiveTotal
          this.emit({
            durationSec: effectiveTotal,
            clipStartSec: effectiveStart,
            clipEndSec: effectiveEnd,
          })
        }
        if (!seekApplied && effectiveStart > 0.25) {
          try {
            audio.currentTime = effectiveStart
          } catch {}
        }
      }

      audio.onloadedmetadata = applySeekAndUnmute

      audio.onseeked = () => {
        if (mySeq !== this.seq) return
        seekApplied = true
        audio.muted = false
        this.emit({ progressSec: Math.floor(audio.currentTime) })
      }

      audio.ontimeupdate = () => {
        if (mySeq !== this.seq) return
        if (effectiveStart > 0.25 && !seekApplied && audio.readyState >= 1) {
          try {
            audio.currentTime = effectiveStart
            seekApplied = true
            audio.muted = false
          } catch {}
        }
        if (audio.currentTime >= effectiveEnd - 0.15) {
          this.stop()
          return
        }
        this.emit({
          progressSec: Math.floor(audio.currentTime),
          durationSec: effectiveTotal,
          clipStartSec: effectiveStart,
          clipEndSec: effectiveEnd,
        })
      }

      audio.onended = () => {
        if (mySeq === this.seq) this.stop()
      }

      audio.onerror = () => {
        settle(false)
      }

      audio.src = src
      audio
        .play()
        .then(() => {
          if (mySeq !== this.seq) {
            audio.pause()
            settle(false)
            return
          }
          if (effectiveStart > 0.25) {
            applySeekAndUnmute()
            window.setTimeout(() => {
              if (mySeq === this.seq && this.audioEl === audio) {
                audio.muted = false
              }
            }, 350)
          }
          this.emit({
            status: 'playing',
            progressSec: effectiveStart,
            durationSec: effectiveTotal,
            clipStartSec: effectiveStart,
            clipEndSec: effectiveEnd,
            error: undefined,
          })
          settle(true)
        })
        .catch(() => {
          settle(false)
        })
    })
  }

  private async playArrayBufferFallback(
    arr: ArrayBuffer,
    mySeq: number,
    clipStart: number,
    clipEnd: number
  ): Promise<boolean> {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) return false
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new Ctx()
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume()
      }
      const decoded = await this.audioCtx.decodeAudioData(arr.slice(0))
      if (mySeq !== this.seq) return false

      const totalDur = Math.max(1, decoded.duration)
      const safeStart = Math.max(0, Math.min(clipStart, Math.max(0, totalDur - 0.5)))
      const safeEnd = clipEnd > safeStart ? Math.min(clipEnd, totalDur) : totalDur
      const clipLen = Math.max(0.5, safeEnd - safeStart)

      const gain = this.audioCtx.createGain()
      gain.gain.value = this.currentVolume
      gain.connect(this.audioCtx.destination)

      const src = this.audioCtx.createBufferSource()
      src.buffer = decoded
      src.connect(gain)
      src.onended = () => {
        if (mySeq === this.seq) this.stop()
      }
      src.start(0, safeStart, clipLen)
      this.bufferSource = src

      const roundedTotal = Math.max(1, Math.round(totalDur))
      const roundedStart = Math.floor(safeStart)
      const roundedEnd = Math.ceil(safeEnd)
      this.startSyntheticProgress(mySeq, roundedStart, roundedEnd, roundedTotal)
      this.emit({
        status: 'playing',
        progressSec: roundedStart,
        durationSec: roundedTotal,
        clipStartSec: roundedStart,
        clipEndSec: roundedEnd,
        error: undefined,
      })
      return true
    } catch {
      return false
    }
  }

  private startSyntheticProgress(
    mySeq: number,
    clipStart: number,
    clipEnd: number,
    totalDur: number
  ) {
    this.playStartedAt = performance.now()
    if (this.timerId !== null) window.clearInterval(this.timerId)
    const clipLen = Math.max(1, clipEnd - clipStart)
    this.timerId = window.setInterval(() => {
      if (mySeq !== this.seq) {
        if (this.timerId !== null) window.clearInterval(this.timerId)
        return
      }
      const elapsed = Math.floor((performance.now() - this.playStartedAt) / 1000)
      if (elapsed >= clipLen) {
        this.stop()
      } else {
        this.emit({
          progressSec: Math.min(clipEnd, clipStart + elapsed),
          durationSec: totalDur,
          clipStartSec: clipStart,
          clipEndSec: clipEnd,
        })
      }
    }, 400)
  }
}

export const musicPlayer = new UnifiedMusicPlayer()
