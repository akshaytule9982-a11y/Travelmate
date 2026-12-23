export interface SoundscapePreset {
  id: string
  title: string
  region: string
  mood: string
  tempoBpm: number
  scaleHz: number[]
  padHz: number[]
  wave: OscillatorType
}

export const BUILT_IN_SOUNDSCAPES: SoundscapePreset[] = [
  {
    id: 'acoustic-wanderer',
    title: 'Acoustic Wanderer',
    region: 'Global Folk',
    mood: 'Warm & Uplifting',
    tempoBpm: 92,
    scaleHz: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25],
    padHz: [130.81, 196.0, 261.63],
    wave: 'triangle'
  },
  {
    id: 'himalayan-bansuri',
    title: 'Himalayan Bansuri',
    region: 'Indian / Hindi',
    mood: 'Serene Mountain Air',
    tempoBpm: 76,
    scaleHz: [293.66, 329.63, 369.99, 440.0, 493.88, 587.33],
    padHz: [146.83, 220.0],
    wave: 'sine'
  },
  {
    id: 'tokyo-lofi',
    title: 'Tokyo Neon Rain',
    region: 'Japanese Lo-Fi',
    mood: 'Dreamy & Nostalgic',
    tempoBpm: 84,
    scaleHz: [261.63, 311.13, 349.23, 392.0, 466.16, 523.25],
    padHz: [130.81, 155.56, 196.0],
    wave: 'sine'
  },
  {
    id: 'spanish-coast',
    title: 'Andalusian Sunset',
    region: 'Spanish Guitar',
    mood: 'Sun-Drenched Romance',
    tempoBpm: 98,
    scaleHz: [220.0, 233.08, 277.18, 329.63, 349.23, 440.0],
    padHz: [110.0, 164.81, 220.0],
    wave: 'triangle'
  },
  {
    id: 'parisian-waltz',
    title: 'Montmartre Morning',
    region: 'French Café',
    mood: 'Light & Playful',
    tempoBpm: 104,
    scaleHz: [261.63, 293.66, 329.63, 349.23, 440.0, 493.88],
    padHz: [174.61, 220.0, 261.63],
    wave: 'triangle'
  },
  {
    id: 'desert-oud',
    title: 'Mirage Oud Horizon',
    region: 'Arabic / Middle East',
    mood: 'Evocative & Golden',
    tempoBpm: 80,
    scaleHz: [246.94, 261.63, 311.13, 329.63, 392.0, 440.0],
    padHz: [123.47, 185.0, 246.94],
    wave: 'sawtooth'
  },
  {
    id: 'seoul-indie',
    title: 'Seoul Skyline Glow',
    region: 'Korean Indie',
    mood: 'Crisp & Modern',
    tempoBpm: 100,
    scaleHz: [293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
    padHz: [146.83, 220.0, 261.63],
    wave: 'sine'
  }
]

export interface LanguageCatalogPreset {
  id: string
  label: string
  country: string
  defaultQuery: string
}

export const LANGUAGE_MUSIC_FILTERS: LanguageCatalogPreset[] = [
  { id: 'trending', label: 'Trending', country: 'IN', defaultQuery: 'trending hits' },
  { id: 'all', label: 'Latest All', country: 'US', defaultQuery: 'latest hits' },
  { id: 'roadtrip', label: 'Road Trip', country: 'IN', defaultQuery: 'road trip travel songs' },
  { id: 'devotional', label: 'Devotional', country: 'IN', defaultQuery: 'kedarnath shiv tandav' },
  { id: 'lofi', label: 'Lo-Fi Chill', country: 'US', defaultQuery: 'lofi chill travel' },
  { id: 'hindi', label: 'Hindi', country: 'IN', defaultQuery: 'latest hindi hits' },
  { id: 'punjabi', label: 'Punjabi', country: 'IN', defaultQuery: 'latest punjabi hits' },
  { id: 'tamil', label: 'Tamil', country: 'IN', defaultQuery: 'latest tamil hits' },
  { id: 'telugu', label: 'Telugu', country: 'IN', defaultQuery: 'latest telugu hits' },
  { id: 'marathi', label: 'Marathi', country: 'IN', defaultQuery: 'latest marathi hits' },
  { id: 'english', label: 'English', country: 'US', defaultQuery: 'english pop hits' },
  { id: 'korean', label: 'Korean', country: 'KR', defaultQuery: 'kpop hits' },
  { id: 'japanese', label: 'Japanese', country: 'JP', defaultQuery: 'jpop hits' },
  { id: 'spanish', label: 'Spanish', country: 'ES', defaultQuery: 'latin pop hits' },
  { id: 'french', label: 'French', country: 'FR', defaultQuery: 'french pop hits' },
  { id: 'arabic', label: 'Arabic', country: 'AE', defaultQuery: 'arabic pop hits' }
]

const DB_NAME = 'travelmate_journal_audio_v1'
const STORE_NAME = 'audio_blobs'

function openAudioDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveTripAudioBlob(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openAudioDB()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(blob, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // Ignore IndexedDB quota/privacy issues
  }
}

export async function loadTripAudioBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openAudioDB()
    const res = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve((req.result as Blob) || null)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return res
  } catch {
    return null
  }
}

export async function deleteTripAudioBlob(key: string): Promise<void> {
  try {
    const db = await openAudioDB()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // Ignore
  }
}

export function computeWaveformPeaks(buffer: AudioBuffer, bars = 76): number[] {
  const channel = buffer.getChannelData(0)
  const blockSize = Math.max(1, Math.floor(channel.length / bars))
  const peaks: number[] = []
  let maxPeak = 0.01
  for (let i = 0; i < bars; i++) {
    const start = i * blockSize
    let sum = 0
    const end = Math.min(channel.length, start + blockSize)
    const step = Math.max(1, Math.floor((end - start) / 64))
    let count = 0
    for (let j = start; j < end; j += step) {
      const v = Math.abs(channel[j])
      if (v > sum) sum = v
      count++
    }
    const val = count > 0 ? sum : 0.05
    if (val > maxPeak) maxPeak = val
    peaks.push(val)
  }
  return peaks.map(p => Math.max(0.12, Math.min(1, p / maxPeak)))
}

export interface ScheduledAudioHandle {
  stop: () => void
}

/**
 * Schedules a synthesized multilingual cultural soundscape from videoOffsetSec..totalVideoSec.
 */
export function scheduleSynthesizedSoundscape(
  ctx: AudioContext,
  dest: AudioNode,
  presetId: string,
  videoOffsetSec: number,
  totalVideoSec: number,
  volume: number,
  fadeIn: boolean,
  fadeOut: boolean
): ScheduledAudioHandle {
  const preset = BUILT_IN_SOUNDSCAPES.find(p => p.id === presetId) || BUILT_IN_SOUNDSCAPES[0]
  const now = ctx.currentTime
  const remaining = Math.max(0.05, totalVideoSec - videoOffsetSec)

  const master = ctx.createGain()
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = preset.wave === 'sawtooth' ? 950 : 1900

  master.connect(filter)
  filter.connect(dest)

  const maxGain = Math.max(0.001, volume * 0.24)
  if (fadeIn && videoOffsetSec < 2.0) {
    const startGain = (videoOffsetSec / 2.0) * maxGain
    master.gain.setValueAtTime(Math.max(0.0001, startGain), now)
    master.gain.linearRampToValueAtTime(maxGain, now + Math.max(0.05, 2.0 - videoOffsetSec))
  } else {
    master.gain.setValueAtTime(maxGain, now)
  }

  if (fadeOut && totalVideoSec - videoOffsetSec > 0.2) {
    const fadeStartVideoSec = Math.max(videoOffsetSec, totalVideoSec - 2.6)
    const fadeStartAt = now + (fadeStartVideoSec - videoOffsetSec)
    master.gain.setValueAtTime(maxGain, fadeStartAt)
    master.gain.linearRampToValueAtTime(0.0001, now + remaining)
  }

  const stoppers: AudioNode[] = []

  // Warm ambient pads
  preset.padHz.forEach(freq => {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    g.gain.value = 0.22 / preset.padHz.length
    osc.connect(g)
    g.connect(master)
    osc.start(now)
    osc.stop(now + remaining + 0.05)
    stoppers.push(osc)
  })

  // Deterministic melodic pattern across the 30s timeline
  const stepSec = 60 / preset.tempoBpm / 2
  const firstStepIdx = Math.floor(videoOffsetSec / stepSec)
  const lastStepIdx = Math.ceil(totalVideoSec / stepSec)
  const melodyPattern = [0, 2, 4, 3, 5, 4, 2, 1, 0, 3, 4, 5, 3, 2, 4, 1]

  for (let i = firstStepIdx; i < lastStepIdx; i++) {
    const eventVideoSec = i * stepSec
    if (eventVideoSec < videoOffsetSec - 0.05 || eventVideoSec >= totalVideoSec) continue
    const startAt = now + Math.max(0, eventVideoSec - videoOffsetSec)
    const noteIdx = melodyPattern[i % melodyPattern.length] % preset.scaleHz.length
    const freq = preset.scaleHz[noteIdx]
    const dur = stepSec * 1.65

    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = preset.wave
    osc.frequency.setValueAtTime(freq, startAt)

    env.gain.setValueAtTime(0.0001, startAt)
    env.gain.linearRampToValueAtTime(0.28, startAt + 0.04)
    env.gain.exponentialRampToValueAtTime(0.0001, Math.min(now + remaining + 0.02, startAt + dur))

    osc.connect(env)
    env.connect(master)
    osc.start(startAt)
    osc.stop(Math.min(now + remaining + 0.05, startAt + dur + 0.02))
    stoppers.push(osc)
  }

  return {
    stop: () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime)
        master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03)
      } catch {}
      stoppers.forEach(node => {
        try {
          if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
            ;(node as OscillatorNode).stop(ctx.currentTime + 0.05)
          }
          node.disconnect()
        } catch {}
      })
    }
  }
}

/**
 * Schedules a decoded AudioBuffer (user-uploaded song or searched song in any language)
 * synced cleanly from videoOffsetSec..totalVideoSec with trim, loop, volume, fade-in, fade-out.
 */
export function scheduleBufferTrack(
  ctx: AudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  videoOffsetSec: number,
  totalVideoSec: number,
  trimStartSec: number,
  volume: number,
  fadeIn: boolean,
  fadeOut: boolean,
  loop: boolean,
  clipDurationSec = 30
): ScheduledAudioHandle {
  const now = ctx.currentTime
  const remaining = Math.max(0.05, totalVideoSec - videoOffsetSec)
  const bufDur = Math.max(0.5, buffer.duration)
  const safeTrim = Math.min(Math.max(0, trimStartSec), Math.max(0, bufDur - 1))
  const effectiveSpan = Math.min(Math.max(1, clipDurationSec), Math.max(0.5, bufDur - safeTrim))
  const clipEnd = Math.min(bufDur, safeTrim + effectiveSpan)

  const gain = ctx.createGain()
  gain.connect(dest)

  const maxGain = Math.max(0.001, Math.min(1, volume))
  if (fadeIn && videoOffsetSec < 2.0) {
    const startVal = (videoOffsetSec / 2.0) * maxGain
    gain.gain.setValueAtTime(Math.max(0.0001, startVal), now)
    gain.gain.linearRampToValueAtTime(maxGain, now + Math.max(0.05, 2.0 - videoOffsetSec))
  } else {
    gain.gain.setValueAtTime(maxGain, now)
  }

  if (fadeOut && remaining > 0.2) {
    const fadeStartVideoSec = Math.max(videoOffsetSec, totalVideoSec - 2.6)
    const fadeStartAt = now + (fadeStartVideoSec - videoOffsetSec)
    gain.gain.setValueAtTime(maxGain, fadeStartAt)
    gain.gain.linearRampToValueAtTime(0.0001, now + remaining)
  }

  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(gain)

  if (loop && effectiveSpan >= 0.5) {
    const offset = safeTrim + (videoOffsetSec % effectiveSpan)
    src.loop = true
    src.loopStart = safeTrim
    src.loopEnd = clipEnd
    src.start(now, offset)
    src.stop(now + remaining)
  } else {
    const offset = safeTrim + videoOffsetSec
    if (offset < clipEnd) {
      const dur = Math.min(remaining, clipEnd - offset)
      src.start(now, offset, dur)
    }
  }

  return {
    stop: () => {
      try {
        gain.gain.cancelScheduledValues(ctx.currentTime)
        gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03)
        src.stop(ctx.currentTime + 0.05)
      } catch {}
    }
  }
}
