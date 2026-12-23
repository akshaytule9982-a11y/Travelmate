import type { AspectRatioPreset, MusicTrackInfo } from './createStore'
import { loadTripAudioBlob, scheduleSynthesizedSoundscape } from '../utils/journalAudio'

export interface BuildPhotoVideoOptions {
  photos: string[]
  music: MusicTrackInfo
  filterCss?: string
  aspectRatio?: AspectRatioPreset
  onProgress?: (pct: number) => void
}

export interface BuiltPhotoVideoResult {
  blob: Blob
  objectUrl: string
  posterDataUrl: string
  durationSec: number
  mimeType: string
}

function getCanvasSize(aspectRatio?: AspectRatioPreset): { width: number; height: number } {
  if (aspectRatio === '1:1') return { width: 720, height: 720 }
  if (aspectRatio === '16:9') return { width: 960, height: 540 }
  return { width: 720, height: 900 }
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous'
    }
    const timer = window.setTimeout(() => resolve(null), 6000)
    img.onload = () => {
      window.clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      window.clearTimeout(timer)
      resolve(null)
    }
    img.src = src
  })
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasW: number,
  canvasH: number,
  scaleZoom = 1,
  alpha = 1
) {
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  if (!iw || !ih) return
  const baseScale = Math.max(canvasW / iw, canvasH / ih) * scaleZoom
  const dw = iw * baseScale
  const dh = ih * baseScale
  const dx = (canvasW - dw) / 2
  const dy = (canvasH - dh) / 2
  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
  ctx.drawImage(img, dx, dy, dw, dh)
  ctx.restore()
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ]
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type
    } catch {
      // keep trying
    }
  }
  return ''
}

function computeClipWindow(music: MusicTrackInfo, maxDurationSec = 30): {
  startSec: number
  durationSec: number
} {
  const totalSec = Math.max(4, Math.round((music.durationMs || 30000) / 1000))
  const startSec = Math.max(0, Math.min(Math.max(0, totalSec - 2), Number(music.clipStartSec ?? 0)))
  const rawEnd =
    music.clipEndSec !== undefined && music.clipEndSec > startSec
      ? Math.min(totalSec, Number(music.clipEndSec))
      : totalSec
  const durationSec = Math.max(4, Math.min(maxDurationSec, Math.round(rawEnd - startSec)))
  return { startSec, durationSec }
}

async function resolveAudioBuffer(
  ctx: AudioContext,
  music: MusicTrackInfo
): Promise<AudioBuffer | null> {
  try {
    if (music.audioIdbKey) {
      const blob = await loadTripAudioBlob(music.audioIdbKey)
      if (!blob) return null
      const arr = await blob.arrayBuffer()
      return await ctx.decodeAudioData(arr.slice(0))
    }
    if (music.previewUrl) {
      const streamUrl =
        music.previewUrl.startsWith('http') && !music.previewUrl.includes('/api/music/')
          ? `/api/music/stream?url=${encodeURIComponent(music.previewUrl)}`
          : music.previewUrl
      const res = await fetch(streamUrl, { signal: AbortSignal.timeout(15000) })
      if (!res.ok) return null
      const arr = await res.arrayBuffer()
      return await ctx.decodeAudioData(arr.slice(0))
    }
  } catch {
    return null
  }
  return null
}

export async function buildVideoFromPhotosAndMusic(
  options: BuildPhotoVideoOptions
): Promise<BuiltPhotoVideoResult> {
  const { photos, music, filterCss = 'none', aspectRatio = '4:5', onProgress } = options
  if (!photos.length) {
    throw new Error('Add at least one photo first.')
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video creation is not supported in this browser.')
  }

  const loadedImages = (await Promise.all(photos.map(loadImageElement))).filter(
    (img): img is HTMLImageElement => Boolean(img)
  )
  if (loadedImages.length === 0) {
    throw new Error('Could not load photos for video.')
  }

  const { width, height } = getCanvasSize(aspectRatio)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas unavailable.')
  }

  // Render first frame as poster
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  ctx.filter = filterCss || 'none'
  drawCoverImage(ctx, loadedImages[0], width, height, 1, 1)
  ctx.filter = 'none'
  const posterDataUrl = canvas.toDataURL('image/jpeg', 0.82)

  const { startSec, durationSec } = computeClipWindow(music, 30)
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
  let audioCtx: AudioContext | null = null
  let bufferSource: AudioBufferSourceNode | null = null
  let soundscapeStop: (() => void) | null = null

  const videoStream = canvas.captureStream(24)
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()]

  if (AudioCtx) {
    audioCtx = new AudioCtx()
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {})
    }
    const dest = audioCtx.createMediaStreamDestination()
    const decoded = await resolveAudioBuffer(audioCtx, music)
    if (decoded) {
      const safeOffset = Math.max(0, Math.min(Math.max(0, decoded.duration - 0.5), startSec))
      bufferSource = audioCtx.createBufferSource()
      bufferSource.buffer = decoded
      bufferSource.loop = decoded.duration - safeOffset < durationSec
      bufferSource.loopStart = safeOffset
      bufferSource.loopEnd = Math.min(decoded.duration, safeOffset + durationSec)
      bufferSource.connect(dest)
      bufferSource.start(0, safeOffset)
    } else if (music.soundscapeId) {
      const handle = scheduleSynthesizedSoundscape(
        audioCtx,
        dest,
        music.soundscapeId,
        0,
        durationSec,
        0.85,
        true,
        true
      )
      soundscapeStop = handle.stop
    }
    combinedTracks.push(...dest.stream.getAudioTracks())
  }

  const stream = new MediaStream(combinedTracks)
  const mimeType = pickSupportedMimeType()
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_800_000 })
    : new MediaRecorder(stream)

  const chunks: BlobPart[] = []
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data)
  }

  const finalBlob = await new Promise<Blob>((resolve, reject) => {
    let rafId = 0
    const startedAt = performance.now()
    const totalMs = durationSec * 1000
    const slideMs = totalMs / loadedImages.length
    const fadeMs = Math.min(450, slideMs * 0.28)

    recorder.onerror = () => {
      if (rafId) cancelAnimationFrame(rafId)
      reject(new Error('Could not record video.'))
    }
    recorder.onstop = () => {
      if (rafId) cancelAnimationFrame(rafId)
      const type = recorder.mimeType || mimeType || 'video/webm'
      resolve(new Blob(chunks, { type }))
    }

    recorder.start(250)

    const renderFrame = () => {
      const elapsed = performance.now() - startedAt
      const progress = Math.min(1, elapsed / totalMs)
      onProgress?.(Math.round(progress * 100))

      const slideIdx = Math.min(loadedImages.length - 1, Math.floor(elapsed / slideMs))
      const nextIdx = Math.min(loadedImages.length - 1, slideIdx + 1)
      const withinSlide = elapsed - slideIdx * slideMs
      const slideFrac = Math.min(1, withinSlide / Math.max(1, slideMs))
      const zoom = 1 + slideFrac * 0.05

      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, width, height)
      ctx.filter = filterCss || 'none'

      drawCoverImage(ctx, loadedImages[slideIdx], width, height, zoom, 1)

      if (nextIdx !== slideIdx && withinSlide > slideMs - fadeMs) {
        const fadeAlpha = Math.min(1, (withinSlide - (slideMs - fadeMs)) / fadeMs)
        drawCoverImage(ctx, loadedImages[nextIdx], width, height, 1.0, fadeAlpha)
      }
      ctx.filter = 'none'

      if (elapsed < totalMs) {
        rafId = requestAnimationFrame(renderFrame)
      } else if (recorder.state === 'recording') {
        recorder.stop()
      }
    }

    rafId = requestAnimationFrame(renderFrame)
  }).finally(() => {
    try {
      bufferSource?.stop()
    } catch {}
    try {
      soundscapeStop?.()
    } catch {}
    try {
      videoStream.getTracks().forEach((t) => t.stop())
    } catch {}
    try {
      void audioCtx?.close()
    } catch {}
  })

  const resolvedMime = finalBlob.type || mimeType || 'video/webm'
  const objectUrl = URL.createObjectURL(finalBlob)
  onProgress?.(100)

  return {
    blob: finalBlob,
    objectUrl,
    posterDataUrl,
    durationSec,
    mimeType: resolvedMime,
  }
}
