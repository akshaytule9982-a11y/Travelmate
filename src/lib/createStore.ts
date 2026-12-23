import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { DESTINATION_COVERS, resolveTripCoverImage } from './destinationCovers'
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  waitForFirestoreSubscriptionReady,
} from './firebase'
import { isFirebaseAccountEligibleForFirestore, isOfflineError, waitForUserSync } from './userSync'
import { inferCountryFromTrip } from './countries'
import { getAccurateTripDistanceKm } from './geoDistance'
import {
  collectFollowingAndFriendUids,
  compressImageDataUrlForFirestore,
  deleteSharedFeedItem,
  publishSharedFeedItem,
  type MediaSlide,
} from './sharedFeed'
import { addAcceptedTripToStorage } from './tripStorage'

export type FilterPreset = 'original' | 'warm' | 'cool' | 'mono' | 'vivid' | 'golden'
export type AspectRatioPreset = '1:1' | '4:5' | '16:9'
export type TemplatePreset = 'none' | 'postcard' | 'polaroid' | 'minimal'
export type AudiencePreset = 'Public' | 'Friends' | 'Followers' | 'Private'
export type ReelCategory =
  | 'Mountains'
  | 'Beaches'
  | 'Temples'
  | 'City Life'
  | 'Food'
  | 'Wildlife'
  | 'Adventure'

export const FILTER_CSS: Record<FilterPreset, { label: string; css: string }> = {
  original: { label: 'Original', css: 'none' },
  warm: { label: 'Sunset', css: 'sepia(0.24) saturate(1.28) contrast(1.04) brightness(1.03)' },
  cool: { label: 'Alpine', css: 'saturate(1.05) contrast(1.08) hue-rotate(-8deg) brightness(1.02)' },
  vivid: { label: 'Vivid', css: 'saturate(1.42) contrast(1.1)' },
  golden: { label: 'Golden', css: 'sepia(0.32) saturate(1.35) brightness(1.06)' },
  mono: { label: 'Film B&W', css: 'grayscale(1) contrast(1.18)' },
}

export const STICKER_OPTIONS = [
  '🏔️ Summit Bound',
  '🧭 Wanderlust',
  '📍 Bucket List',
  '✨ Pure Magic',
  '🛕 Sacred Trail',
  '🌊 Ocean Breeze',
  '✈️ Passport Ready',
  '🌅 Golden Hour',
]

export interface MusicTrackInfo {
  id: string
  title: string
  artist: string
  previewUrl?: string
  artworkUrl?: string
  duration?: string
  durationMs?: number
  clipStartSec?: number
  clipEndSec?: number
  genre?: string
  album?: string
  year?: string
  isFullTrack?: boolean
  soundscapeId?: string
  audioIdbKey?: string
  source?: string
}

export function formatSecToMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatMusicClipLabel(track?: MusicTrackInfo): string | null {
  if (!track) return null
  const totalSec = Math.max(5, Math.round((track.durationMs || 30000) / 1000))
  const start = Math.max(0, Math.round(track.clipStartSec ?? 0))
  const end =
    track.clipEndSec !== undefined && track.clipEndSec > start
      ? Math.min(totalSec, Math.round(track.clipEndSec))
      : totalSec
  if (start === 0 && end >= totalSec) return null
  return `${formatSecToMMSS(start)}–${formatSecToMMSS(end)}`
}

export const CURATED_MUSIC_TRACKS: MusicTrackInfo[] = [
  { id: 'cur-bansuri', soundscapeId: 'himalayan-bansuri', title: 'Himalayan Bansuri', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Mountain Ambient', source: 'Built-in Theme' },
  { id: 'cur-acoustic', soundscapeId: 'acoustic-wanderer', title: 'Acoustic Wanderer', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Road Trip Folk', source: 'Built-in Theme' },
  { id: 'cur-tokyo', soundscapeId: 'tokyo-lofi', title: 'Tokyo Neon Rain', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Chill Lo-Fi', source: 'Built-in Theme' },
  { id: 'cur-spanish', soundscapeId: 'spanish-coast', title: 'Andalusian Sunset', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Coastal Guitar', source: 'Built-in Theme' },
  { id: 'cur-paris', soundscapeId: 'parisian-waltz', title: 'Montmartre Morning', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Acoustic Café', source: 'Built-in Theme' },
  { id: 'cur-desert', soundscapeId: 'desert-oud', title: 'Mirage Oud Horizon', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Desert Breeze', source: 'Built-in Theme' },
  { id: 'cur-seoul', soundscapeId: 'seoul-indie', title: 'Seoul Skyline Glow', artist: 'TravelMate Score', duration: '0:30', durationMs: 30000, genre: 'Indie Chill', source: 'Built-in Theme' },
]

export interface FeedComment {
  id: string
  authorUid?: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  text: string
  replyToHandle?: string
  likesCount?: number
  likedByMe?: boolean
  createdAt: string
}

export interface TextOverlayConfig {
  text: string
  color: string
  position: 'top' | 'center' | 'bottom'
}

export interface BlogSection {
  id: string
  heading: string
  body: string
  tip?: string
}

export interface CreatedPost {
  id: string
  kind: 'photo' | 'blog'
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  location: string
  caption: string
  hashtags: string[]
  photos: string[]
  mediaSlides?: MediaSlide[]
  videoIdbKey?: string
  filter: FilterPreset
  aspectRatio: AspectRatioPreset
  template: TemplatePreset
  textOverlay?: TextOverlayConfig
  stickerOverlay?: string
  taggedPeople: string[]
  music?: MusicTrackInfo
  linkUrl?: string
  audience: AudiencePreset
  allowComments: boolean
  blogTitle?: string
  blogCategory?: string
  readMinutes?: number
  blogSections?: BlogSection[]
  likesCount: number
  likedByMe?: boolean
  bookmarked?: boolean
  comments: FeedComment[]
  createdAt: string
  isUserCreated?: boolean
}

export interface CreatedReel {
  id: string
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  title: string
  caption: string
  location: string
  category: ReelCategory
  hashtags: string[]
  taggedPeople?: string[]
  mediaType: 'video' | 'photo-reel'
  videoIdbKey?: string
  videoDataUrl?: string
  coverFrame?: string
  frames: string[]
  filter: FilterPreset
  durationSec: number
  trimStartSec: number
  trimEndSec: number
  music?: MusicTrackInfo
  audience: AudiencePreset
  allowComments: boolean
  likesCount: number
  likedByMe?: boolean
  bookmarked?: boolean
  followed?: boolean
  comments: FeedComment[]
  createdAt: string
  isUserCreated?: boolean
  isRemoteShared?: boolean
  allowedFriendUids?: string[]
}

const POSTS_STORAGE_KEY = 'travelmate_feed_posts_v1'
const REELS_STORAGE_KEY = 'travelmate_reels_v1'
const VIDEO_IDB_NAME = 'travelmate_media_db'
const VIDEO_IDB_STORE = 'videos'

const SEED_POSTS: CreatedPost[] = [
  {
    id: 'seed-post-manali',
    kind: 'photo',
    authorId: 'aarav-mehta',
    authorName: 'Aarav Mehta',
    authorHandle: '@aarav_trails',
    location: 'Manali, Himachal Pradesh',
    caption: 'Early morning mist lifting over the Beas river valley before heading up towards Rohtang.',
    hashtags: ['#Manali', '#Himachal', '#RoadTrip', '#Mountains'],
    photos: [
      DESTINATION_COVERS.ladakh,
      DESTINATION_COVERS.defaultMountain,
      DESTINATION_COVERS.swiss,
      DESTINATION_COVERS.kedarnath,
    ],
    filter: 'original',
    aspectRatio: '4:5',
    template: 'none',
    taggedPeople: ['@kavya_travels', '@rohan_drives'],
    music: CURATED_MUSIC_TRACKS[0],
    audience: 'Public',
    allowComments: true,
    likesCount: 1204,
    likedByMe: false,
    bookmarked: false,
    comments: [
      {
        id: 'c-1',
        authorName: 'Priya K.',
        authorHandle: '@priya_wanders',
        authorAvatar: DESTINATION_COVERS.ladakh,
        text: 'That morning light over the ridge is unreal!',
        likesCount: 18,
        likedByMe: false,
        createdAt: new Date(Date.now() - 3600_000).toISOString(),
      },
      {
        id: 'c-2',
        authorName: 'Vikram Nair',
        authorHandle: '@theexplorer',
        authorAvatar: DESTINATION_COVERS.kedarnath,
        text: 'Slide 3 looks straight out of a cinema frame.',
        likesCount: 9,
        likedByMe: false,
        createdAt: new Date(Date.now() - 1800_000).toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  },
  {
    id: 'seed-blog-kedarnath',
    kind: 'blog',
    authorId: 'ananya-sharma',
    authorName: 'Ananya Sharma',
    authorHandle: '@ananya_writes',
    location: 'Kedarnath, Uttarakhand',
    caption: 'Complete packing, trek timing, and altitude notes from our 5-day Garhwal temple trail.',
    hashtags: ['#Kedarnath', '#TravelJournal', '#Garhwal', '#Himalayas'],
    photos: [
      DESTINATION_COVERS.kedarnath,
      DESTINATION_COVERS.defaultMountain,
      DESTINATION_COVERS.ladakh,
    ],
    filter: 'warm',
    aspectRatio: '4:5',
    template: 'none',
    taggedPeople: ['@mountain_club'],
    audience: 'Public',
    allowComments: true,
    blogTitle: 'Trekking to Kedarnath at Dawn: Acclimatization, Trail Timing & Stays',
    blogCategory: 'Spiritual & Mountains',
    readMinutes: 4,
    blogSections: [
      {
        id: 'sec-1',
        heading: 'Starting from Gaurikund at 4:30 AM',
        body: 'The 16 km uphill walk rewards early risers. Crisp mountain air, lantern-lit tea stalls, and steady pacing keep altitude fatigue low before the mid-day clouds roll into the valley.',
        tip: 'Carry thermal gloves and waterproof trekking shoes even in clear weather.',
      },
      {
        id: 'sec-2',
        heading: 'Evening Aarti & Staying Warm at 11,755 ft',
        body: 'Temperatures dip quickly after sunset. Book a heated camp near the temple complex early and hydrate well with warm ginger water.',
      },
    ],
    likesCount: 842,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
  },
  {
    id: 'seed-post-amalfi',
    kind: 'photo',
    authorId: 'marco-rossi',
    authorName: 'Elena & Marco',
    authorHandle: '@coastal_frames',
    location: 'Positano, Amalfi Coast',
    caption: 'Golden hour over cliffside terraces before catching the last ferry back to Sorrento.',
    hashtags: ['#AmalfiCoast', '#Positano', '#SlowTravel'],
    photos: [
      DESTINATION_COVERS.amalfi,
      DESTINATION_COVERS.goa,
      DESTINATION_COVERS.dubai,
    ],
    filter: 'golden',
    aspectRatio: '4:5',
    template: 'none',
    taggedPeople: ['@elena_shots'],
    music: CURATED_MUSIC_TRACKS[3],
    audience: 'Public',
    allowComments: true,
    likesCount: 935,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 12 * 3600_000).toISOString(),
  },
  {
    id: 'seed-post-tokyo',
    kind: 'photo',
    authorId: 'kenji-sato',
    authorName: 'Kenji Sato',
    authorHandle: '@tokyo_after_dark',
    location: 'Shinjuku, Tokyo',
    caption: 'Autumn dusk into neon skyline glow across Tokyo and alpine day-trips out to Fuji.',
    hashtags: ['#Tokyo', '#Japan', '#NightWalk', '#CityLife'],
    photos: [
      DESTINATION_COVERS.tokyo,
      DESTINATION_COVERS.dubai,
      DESTINATION_COVERS.swiss,
    ],
    filter: 'vivid',
    aspectRatio: '1:1',
    template: 'none',
    taggedPeople: ['@hana_creates'],
    music: CURATED_MUSIC_TRACKS[2],
    audience: 'Public',
    allowComments: true,
    likesCount: 1580,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 18 * 3600_000).toISOString(),
  },
  {
    id: 'seed-post-priya-friends',
    kind: 'photo',
    authorId: 'seed_friend_priya',
    authorName: 'Priya Kapoor',
    authorHandle: '@priya_wanders',
    authorAvatar: DESTINATION_COVERS.ladakh,
    location: 'Spiti Valley, Himachal',
    caption: 'Quick dump from our friends-only drive across Kunzum Pass before cell signal dropped!',
    hashtags: ['#SpitiValley', '#FriendsOnly', '#RoadTrip'],
    photos: [
      DESTINATION_COVERS.defaultMountain,
      DESTINATION_COVERS.ladakh,
      DESTINATION_COVERS.kedarnath,
    ],
    filter: 'cool',
    aspectRatio: '4:5',
    template: 'none',
    taggedPeople: ['@aarav_trails'],
    music: CURATED_MUSIC_TRACKS[1],
    audience: 'Friends',
    allowComments: true,
    likesCount: 48,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
  },
]

const LEGACY_SEED_REEL_IDS = new Set([
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
])

function isFakeSeedReel(reel: Partial<CreatedReel> | null | undefined): boolean {
  if (!reel || typeof reel.id !== 'string' || !reel.id.trim()) return true
  if (reel.isUserCreated) return false
  if (LEGACY_SEED_REEL_IDS.has(reel.id)) return true
  if (reel.id.startsWith('seed_') || reel.id.startsWith('reel-seed-')) return true
  if (
    typeof reel.authorId === 'string' &&
    (reel.authorId.startsWith('seed_') || reel.authorId.startsWith('pf_'))
  ) {
    return true
  }
  return false
}

function openVideoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(VIDEO_IDB_NAME, 1)
    req.onupgradeneeded = () => {
      const database = req.result
      if (!database.objectStoreNames.contains(VIDEO_IDB_STORE)) {
        database.createObjectStore(VIDEO_IDB_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveVideoBlobToIdb(key: string, blob: Blob): Promise<void> {
  let database: IDBDatabase | null = null
  try {
    database = await openVideoDb()
    const db = database
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_IDB_STORE, 'readwrite')
      tx.objectStore(VIDEO_IDB_STORE).put(blob, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // Graceful fallback if IndexedDB is restricted
  } finally {
    try {
      database?.close()
    } catch {
      // Ignore close errors
    }
  }
}

export async function loadVideoObjectUrlFromIdb(key: string): Promise<string | null> {
  let database: IDBDatabase | null = null
  try {
    database = await openVideoDb()
    const db = database
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(VIDEO_IDB_STORE, 'readonly')
      const req = tx.objectStore(VIDEO_IDB_STORE).get(key)
      req.onsuccess = () => resolve(req.result as Blob | undefined)
      req.onerror = () => reject(req.error)
    })
    if (blob instanceof Blob) {
      return URL.createObjectURL(blob)
    }
    return null
  } catch {
    return null
  } finally {
    try {
      database?.close()
    } catch {
      // Ignore close errors
    }
  }
}

export async function compressImageFile(
  file: File,
  maxDim = 1080,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.onerror = () => resolve(String(reader.result))
      img.src = String(reader.result)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function extractVideoPosterFrame(
  file: File | Blob,
  maxDurationSec = 30
): Promise<{ posterDataUrl: string; durationSec: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'

    let settled = false
    let timeoutId = 0

    const finish = (poster: string, duration: number) => {
      if (settled) return
      settled = true
      if (timeoutId) window.clearTimeout(timeoutId)
      video.onloadeddata = null
      video.onseeked = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      const safeDur = Number.isFinite(duration) && duration > 0 ? duration : Math.min(30, maxDurationSec)
      resolve({
        posterDataUrl: poster,
        durationSec: Math.max(1, Math.min(maxDurationSec, Math.round(safeDur))),
      })
    }

    timeoutId = window.setTimeout(() => {
      finish(DESTINATION_COVERS.defaultMountain, video.duration)
    }, 4000)

    video.onloadeddata = () => {
      try {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1
        video.currentTime = Math.min(0.5, dur / 3)
      } catch {
        finish(DESTINATION_COVERS.defaultMountain, video.duration)
      }
    }

    video.onseeked = () => {
      try {
        const scale = Math.min(1, 720 / Math.max(video.videoWidth || 720, video.videoHeight || 1280))
        const w = Math.max(1, Math.round((video.videoWidth || 720) * scale))
        const h = Math.max(1, Math.round((video.videoHeight || 1280) * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h)
          finish(canvas.toDataURL('image/jpeg', 0.8), video.duration)
          return
        }
      } catch {}
      finish(DESTINATION_COVERS.defaultMountain, video.duration)
    }

    video.onerror = () => finish(DESTINATION_COVERS.defaultMountain, Math.min(30, maxDurationSec))
    video.src = url
  })
}

export function extractVideoFrameAtTime(
  file: File | Blob,
  timeSec: number
): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'

    let settled = false
    const finish = (dataUrl: string | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      video.onloadeddata = null
      video.onseeked = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(dataUrl)
    }

    const timeoutId = window.setTimeout(() => finish(null), 5000)

    video.onloadeddata = () => {
      try {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1
        video.currentTime = Math.max(0, Math.min(Math.max(0, dur - 0.05), timeSec))
      } catch {
        finish(null)
      }
    }

    video.onseeked = () => {
      try {
        const scale = Math.min(1, 720 / Math.max(video.videoWidth || 720, video.videoHeight || 1280))
        const w = Math.max(1, Math.round((video.videoWidth || 720) * scale))
        const h = Math.max(1, Math.round((video.videoHeight || 1280) * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish(null)
          return
        }
        ctx.drawImage(video, 0, 0, w, h)
        finish(canvas.toDataURL('image/jpeg', 0.82))
      } catch {
        finish(null)
      }
    }

    video.onerror = () => finish(null)
    video.src = url
  })
}

export async function downloadFilteredImage(
  imageSrc: string,
  filterCss: string,
  filename = 'travelmate-post.jpg'
): Promise<void> {
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Image load failed'))
      img.src = imageSrc
    })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || 1080
    canvas.height = img.naturalHeight || 1080
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    if (filterCss && filterCss !== 'none') {
      ctx.filter = filterCss
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const link = document.createElement('a')
    link.download = filename
    link.href = canvas.toDataURL('image/jpeg', 0.9)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } catch {
    // Non-fatal if browser blocks download
  }
}

function formatDurationMs(ms?: unknown): string {
  const num = Number(ms)
  if (!Number.isFinite(num) || num <= 0) return '0:30'
  const totalSec = Math.round(num / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export async function fetchAvailableMusicTracks(
  query = '',
  lang = 'trending',
  country = 'IN'
): Promise<{ tracks: MusicTrackInfo[]; isLive: boolean }> {
  try {
    const endpoint = query.trim()
      ? `/api/music/search?q=${encodeURIComponent(query.trim())}&country=${encodeURIComponent(country)}&limit=20`
      : `/api/music/trending?lang=${encodeURIComponent(lang || 'trending')}&limit=18`
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) return { tracks: CURATED_MUSIC_TRACKS, isLive: false }
    const data = await res.json()
    const rawTracks = Array.isArray(data?.tracks) ? data.tracks : []
    const mapped: MusicTrackInfo[] = rawTracks
      .map((t: any, idx: number) => ({
        id: String(t?.id || `live-${idx}`),
        title: String(t?.title || t?.name || 'Travel Beat').trim(),
        artist: String(t?.artist || t?.primaryArtists || 'Trending Artist').trim(),
        previewUrl:
          typeof t?.streamUrl === 'string'
            ? t.streamUrl
            : typeof t?.previewUrl === 'string'
              ? t.previewUrl
              : typeof t?.url === 'string'
                ? t.url
                : undefined,
        artworkUrl: typeof t?.artworkUrl === 'string' ? t.artworkUrl : undefined,
        durationMs: Number(t?.durationMs) || 30000,
        duration:
          typeof t?.duration === 'string'
            ? t.duration
            : formatDurationMs(t?.durationMs),
        genre: typeof t?.genre === 'string' ? t.genre : undefined,
        album: typeof t?.album === 'string' ? t.album : undefined,
        year: typeof t?.year === 'string' ? t.year : undefined,
        isFullTrack: Boolean(t?.isFullTrack),
        source: String(t?.genre || t?.source || 'Trending'),
      }))
      .filter((t: MusicTrackInfo) => Boolean(t.title))
    return mapped.length > 0
      ? { tracks: mapped, isLive: true }
      : { tracks: CURATED_MUSIC_TRACKS, isLive: false }
  } catch {
    return { tracks: CURATED_MUSIC_TRACKS, isLive: false }
  }
}

export function loadFeedPosts(): CreatedPost[] {
  try {
    const raw = localStorage.getItem(POSTS_STORAGE_KEY)
    if (!raw) return SEED_POSTS
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return SEED_POSTS
    return parsed
  } catch {
    return SEED_POSTS
  }
}

function saveFeedPosts(posts: CreatedPost[]): void {
  try {
    localStorage.setItem(POSTS_STORAGE_KEY, JSON.stringify(posts))
  } catch {
    // Trim older user images if quota exceeded
    const trimmed = posts.slice(0, 12)
    try {
      localStorage.setItem(POSTS_STORAGE_KEY, JSON.stringify(trimmed))
    } catch {}
  }
  window.dispatchEvent(new Event('travelmate_feed_updated'))
}

export function createFeedPost(
  input: Omit<CreatedPost, 'id' | 'likesCount' | 'comments' | 'createdAt' | 'isUserCreated'>
): CreatedPost {
  const existing = loadFeedPosts()
  const created: CreatedPost = {
    ...input,
    id: `post-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    likesCount: 0,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date().toISOString(),
    isUserCreated: true,
  }
  saveFeedPosts([created, ...existing])
  if (created.audience !== 'Private') {
    const slides: MediaSlide[] =
      created.mediaSlides && created.mediaSlides.length > 0
        ? created.mediaSlides
        : (created.photos || []).map((url) => ({ type: 'image' as const, url }))
    void publishSharedFeedItem({
      id: created.id,
      itemType: 'post',
      postKind: created.kind,
      audience: created.audience,
      authorName: created.authorName,
      authorHandle: created.authorHandle,
      authorAvatar: created.authorAvatar,
      title: created.blogTitle,
      location: created.location,
      caption: created.caption,
      hashtags: created.hashtags,
      taggedHandles: created.taggedPeople,
      mediaSlides: slides,
      music: created.music,
      allowComments: created.allowComments,
    })
  }
  return created
}

export function togglePostLike(postId: string): CreatedPost[] {
  const next = loadFeedPosts().map((p) => {
    if (p.id !== postId) return p
    const liked = !p.likedByMe
    return {
      ...p,
      likedByMe: liked,
      likesCount: Math.max(0, p.likesCount + (liked ? 1 : -1)),
    }
  })
  saveFeedPosts(next)
  return next
}

export function likePostById(postId: string): CreatedPost[] {
  const current = loadFeedPosts()
  const target = current.find((p) => p.id === postId)
  if (!target || target.likedByMe) return current
  const next = current.map((p) =>
    p.id === postId ? { ...p, likedByMe: true, likesCount: p.likesCount + 1 } : p
  )
  saveFeedPosts(next)
  return next
}

export function togglePostBookmark(postId: string): CreatedPost[] {
  const next = loadFeedPosts().map((p) => (p.id === postId ? { ...p, bookmarked: !p.bookmarked } : p))
  saveFeedPosts(next)
  return next
}

export function addPostComment(
  postId: string,
  authorName: string,
  authorHandle: string,
  text: string,
  options?: {
    authorUid?: string
    authorAvatar?: string
    replyToHandle?: string
  }
): CreatedPost[] {
  const clean = text.trim()
  if (!clean) return loadFeedPosts()
  const next = loadFeedPosts().map((p) => {
    if (p.id !== postId) return p
    const comment: FeedComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      authorUid: options?.authorUid,
      authorName,
      authorHandle,
      authorAvatar: options?.authorAvatar,
      text: clean,
      replyToHandle: options?.replyToHandle,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    }
    return { ...p, comments: [...(p.comments || []), comment] }
  })
  saveFeedPosts(next)
  return next
}

export function togglePostCommentLike(postId: string, commentId: string): CreatedPost[] {
  const next = loadFeedPosts().map((p) => {
    if (p.id !== postId) return p
    return {
      ...p,
      comments: (p.comments || []).map((c) => {
        if (c.id !== commentId) return c
        const liked = !c.likedByMe
        return {
          ...c,
          likedByMe: liked,
          likesCount: Math.max(0, (c.likesCount || 0) + (liked ? 1 : -1)),
        }
      }),
    }
  })
  saveFeedPosts(next)
  return next
}

export function deletePostComment(postId: string, commentId: string): CreatedPost[] {
  const next = loadFeedPosts().map((p) => {
    if (p.id !== postId) return p
    return {
      ...p,
      comments: (p.comments || []).filter((c) => c.id !== commentId),
    }
  })
  saveFeedPosts(next)
  return next
}

export function togglePostAllowComments(postId: string): CreatedPost[] {
  const next = loadFeedPosts().map((p) =>
    p.id === postId ? { ...p, allowComments: !p.allowComments } : p
  )
  saveFeedPosts(next)
  return next
}

export function deleteFeedPost(postId: string): CreatedPost[] {
  const next = loadFeedPosts().filter((p) => p.id !== postId)
  saveFeedPosts(next)
  return next
}

export function loadReels(): CreatedReel[] {
  try {
    const raw = localStorage.getItem(REELS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return []
    const realReels = parsed.filter((item: CreatedReel) => !isFakeSeedReel(item))
    if (realReels.length !== parsed.length) {
      try {
        localStorage.setItem(REELS_STORAGE_KEY, JSON.stringify(realReels))
      } catch {}
    }
    return realReels
  } catch {
    return []
  }
}

function saveReels(reels: CreatedReel[]): void {
  try {
    localStorage.setItem(REELS_STORAGE_KEY, JSON.stringify(reels))
  } catch {
    const trimmed = reels.slice(0, 12)
    try {
      localStorage.setItem(REELS_STORAGE_KEY, JSON.stringify(trimmed))
    } catch {}
  }
  window.dispatchEvent(new Event('travelmate_reels_updated'))
}

export function createReel(
  input: Omit<CreatedReel, 'id' | 'likesCount' | 'comments' | 'createdAt' | 'isUserCreated'>
): CreatedReel {
  const existing = loadReels()
  const created: CreatedReel = {
    ...input,
    id: `reel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    likesCount: 0,
    likedByMe: false,
    bookmarked: false,
    followed: false,
    comments: [],
    createdAt: new Date().toISOString(),
    isUserCreated: true,
  }
  saveReels([created, ...existing])
  if (created.audience !== 'Private') {
    const orderedSlides = created.coverFrame
      ? [created.coverFrame, ...(created.frames || []).filter((f) => f !== created.coverFrame)]
      : created.frames || []
    void publishSharedFeedItem({
      id: created.id,
      itemType: 'reel',
      audience: created.audience,
      authorName: created.authorName,
      authorHandle: created.authorHandle,
      authorAvatar: created.authorAvatar,
      title: created.title || '',
      location: created.location || '',
      caption: created.caption,
      hashtags: created.hashtags,
      taggedHandles: created.taggedPeople,
      mediaSlides: orderedSlides.map((url) => ({ type: 'image' as const, url })),
      music: created.music,
      allowComments: created.allowComments,
    })
  }
  return created
}

export function toggleReelLike(reelId: string): CreatedReel[] {
  const next = loadReels().map((r) => {
    if (r.id !== reelId) return r
    const liked = !r.likedByMe
    return {
      ...r,
      likedByMe: liked,
      likesCount: Math.max(0, r.likesCount + (liked ? 1 : -1)),
    }
  })
  saveReels(next)
  return next
}

export function toggleReelBookmark(reelId: string): CreatedReel[] {
  const next = loadReels().map((r) => (r.id === reelId ? { ...r, bookmarked: !r.bookmarked } : r))
  saveReels(next)
  return next
}

export function toggleReelFollow(reelId: string, forcedFollowed?: boolean): CreatedReel[] {
  const all = loadReels()
  const target = all.find((r) => r.id === reelId)
  if (!target) return all
  const targetHandle = target.authorHandle.replace(/^@/, '').toLowerCase()
  const nextFollowed = typeof forcedFollowed === 'boolean' ? forcedFollowed : !target.followed
  const next = all.map((r) => {
    const sameCreator =
      r.id === reelId ||
      r.authorId === target.authorId ||
      r.authorHandle.replace(/^@/, '').toLowerCase() === targetHandle
    return sameCreator ? { ...r, followed: nextFollowed } : r
  })
  saveReels(next)
  return next
}

export function addReelComment(
  reelId: string,
  authorName: string,
  authorHandle: string,
  text: string,
  options?: {
    authorUid?: string
    authorAvatar?: string
    replyToHandle?: string
  }
): CreatedReel[] {
  const clean = text.trim()
  if (!clean) return loadReels()
  const next = loadReels().map((r) => {
    if (r.id !== reelId) return r
    const comment: FeedComment = {
      id: `rcmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      authorUid: options?.authorUid,
      authorName,
      authorHandle,
      authorAvatar: options?.authorAvatar,
      text: clean,
      replyToHandle: options?.replyToHandle,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    }
    return { ...r, comments: [...(r.comments || []), comment] }
  })
  saveReels(next)
  return next
}

export function toggleReelCommentLike(reelId: string, commentId: string): CreatedReel[] {
  const next = loadReels().map((r) => {
    if (r.id !== reelId) return r
    return {
      ...r,
      comments: (r.comments || []).map((c) => {
        if (c.id !== commentId) return c
        const liked = !c.likedByMe
        return {
          ...c,
          likedByMe: liked,
          likesCount: Math.max(0, (c.likesCount || 0) + (liked ? 1 : -1)),
        }
      }),
    }
  })
  saveReels(next)
  return next
}

export function deleteReelComment(reelId: string, commentId: string): CreatedReel[] {
  const next = loadReels().map((r) => {
    if (r.id !== reelId) return r
    return {
      ...r,
      comments: (r.comments || []).filter((c) => c.id !== commentId),
    }
  })
  saveReels(next)
  return next
}

export function toggleReelAllowComments(reelId: string): CreatedReel[] {
  const next = loadReels().map((r) =>
    r.id === reelId ? { ...r, allowComments: !r.allowComments } : r
  )
  saveReels(next)
  return next
}

export function deleteReel(reelId: string): CreatedReel[] {
  const next = loadReels().filter((r) => r.id !== reelId)
  saveReels(next)
  void deleteSharedFeedItem(reelId)
  return next
}

export interface CreateTripInput {
  title: string
  origin: string
  destination: string
  country?: string
  mode: 'Car' | 'Train' | 'Flight' | 'Bus'
  daysCount: number
  budgetInr: number
  status: 'Planning' | 'Upcoming' | 'Ongoing' | 'Completed'
  coverImage?: string
  notes?: string
  highlights: Array<{ day: number; title: string; activity: string }>
}

export async function saveTripFromCreate(input: CreateTripInput): Promise<any> {
  const tripId = `trip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const cleanOrigin = input.origin.trim() || 'Pune'
  const cleanDest = input.destination.trim()
  const cleanTitle = input.title.trim() || cleanDest
  const estKm = Math.max(
    40,
    getAccurateTripDistanceKm({
      origin: cleanOrigin,
      destination: cleanDest,
      mode: input.mode,
      daysCount: Math.max(1, input.daysCount),
    }) || 320
  )
  const inferredCountry = (input.country || '').trim() || inferCountryFromTrip({ destination: cleanDest, title: cleanTitle })
  const isCompleted = input.status === 'Completed'

  const itinerary = input.highlights.map((h, idx) => ({
    day: idx + 1,
    title: h.title.trim() || `Day ${idx + 1} in ${cleanDest}`,
    activities: [h.activity.trim() || `Explore ${cleanDest}`],
  }))

  const resolvedCover =
    input.coverImage && !input.coverImage.startsWith('data:')
      ? input.coverImage
      : input.coverImage || resolveTripCoverImage({ title: cleanTitle, destination: cleanDest, country: inferredCountry })

  const newTrip: any = {
    id: tripId,
    title: cleanTitle,
    name: cleanDest,
    origin: cleanOrigin,
    destination: cleanDest,
    country: inferredCountry,
    route: `${cleanOrigin} → ${cleanDest}`,
    routeSummary: `${cleanOrigin} → ${cleanDest}`,
    mode: input.mode,
    status: input.status,
    daysCount: Math.max(1, input.daysCount),
    duration_days: Math.max(1, input.daysCount),
    totalBudget: Math.max(0, input.budgetInr),
    totalBudgetInr: Math.max(0, input.budgetInr),
    totalCost: Math.max(0, input.budgetInr),
    total_distance_km: estKm,
    description:
      input.notes?.trim() ||
      `${cleanOrigin} → ${cleanDest} • ${estKm.toLocaleString('en-IN')} km • ${Math.max(1, input.daysCount)} days via ${input.mode}`,
    coverImage: resolvedCover,
    cover_url: resolvedCover,
    image: resolvedCover,
    itinerary: itinerary.length > 0 ? itinerary : [{ day: 1, title: `Arrive in ${cleanDest}`, activities: [`Explore ${cleanDest}`] }],
    savedAt: new Date().toISOString(),
    ...(isCompleted ? { completedAt: new Date().toISOString() } : {}),
  }

  addAcceptedTripToStorage(newTrip)

  // Persist to Firestore when user is verified and signed in
  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(tripId)
  ) {
    const tripPath = `users/${fbUser.uid}/trips/${tripId}`
    try {
      await waitForUserSync(fbUser.uid)
      const safeCoverUrl =
        resolvedCover && !resolvedCover.startsWith('data:') && resolvedCover.length <= BLUEPRINT_LIMITS.urlMax
          ? resolvedCover
          : ''
      await setDoc(doc(db, 'users', fbUser.uid, 'trips', tripId), {
        id: tripId,
        ownerId: fbUser.uid,
        title: cleanTitle.slice(0, BLUEPRINT_LIMITS.tripTitleMax),
        destination: cleanDest.slice(0, BLUEPRINT_LIMITS.destinationMax),
        country: inferredCountry.slice(0, BLUEPRINT_LIMITS.countryMax),
        status: input.status,
        totalDistanceKm: Math.min(100000, Math.max(0, Math.round(estKm))),
        durationDays: Math.min(365, Math.max(0, Math.round(input.daysCount))),
        coverUrl: safeCoverUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } catch (error) {
      if (!isOfflineError(error)) {
        try {
          handleFirestoreError(error, OperationType.CREATE, tripPath)
        } catch {
          // Local storage persistence already succeeded
        }
      }
    }
  }

  return newTrip
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime())
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

export function formatInstagramShortTime(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime())
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d`
  const weeks = Math.floor(days / 7)
  return `${weeks}w`
}

export type StoryTextStyle = 'classic' | 'modern' | 'neon' | 'typewriter' | 'strong'
export type StoryCanvasBg = 'photo' | 'sunset' | 'ocean' | 'aurora' | 'midnight' | 'obsidian'

export const STORY_CANVAS_GRADIENTS: Record<StoryCanvasBg, { label: string; css: string }> = {
  photo: { label: 'Photo', css: '#121212' },
  sunset: {
    label: 'Sunset',
    css: 'linear-gradient(155deg, #FF512F 0%, #DD2476 52%, #833AB4 100%)',
  },
  ocean: {
    label: 'Ocean',
    css: 'linear-gradient(155deg, #00C6FF 0%, #0072FF 55%, #1D2671 100%)',
  },
  aurora: {
    label: 'Aurora',
    css: 'linear-gradient(155deg, #11998E 0%, #38EF7D 48%, #0072FF 100%)',
  },
  midnight: {
    label: 'Dusk',
    css: 'linear-gradient(155deg, #41295A 0%, #2F0743 55%, #120C18 100%)',
  },
  obsidian: {
    label: 'Mono',
    css: 'linear-gradient(155deg, #2C3E50 0%, #111827 65%, #000000 100%)',
  },
}

export interface StoryStickerPosition {
  xPct: number
  yPct: number
}

export interface StoryTextSticker {
  id: string
  text: string
  fontStyle: StoryTextStyle
  color: string
  bgMode: 'none' | 'solid' | 'translucent'
  align: 'left' | 'center' | 'right'
  xPct: number
  yPct: number
  scale?: number
}

export interface StoryMentionTag {
  id: string
  uid?: string
  handle: string
  name: string
  avatarUrl?: string
  xPct: number
  yPct: number
}

export interface StoryPollData {
  id: string
  question: string
  optionA: string
  optionB: string
  votesA: number
  votesB: number
  xPct: number
  yPct: number
  myVote?: 'A' | 'B'
}

export const PHOTO_STORY_DURATION_MS = 20000
export const VIDEO_STORY_DURATION_MS = 30000

export interface StoryVisitorEntry {
  visitorUid: string
  visitorName: string
  visitorUsername: string
  visitorAvatarUrl?: string
  visitedAt: string
}

export function getStorySlideDurationMs(
  slide?: Pick<TravelStorySlide, 'mediaType' | 'durationMs'> | null
): number {
  const isVideo = slide?.mediaType === 'video'
  if (isVideo) {
    return VIDEO_STORY_DURATION_MS
  }
  const raw = Number(slide?.durationMs)
  if (Number.isFinite(raw) && raw > 0) {
    return Math.min(300000, Math.max(PHOTO_STORY_DURATION_MS, Math.round(raw)))
  }
  return PHOTO_STORY_DURATION_MS
}

export interface TravelStorySlide {
  id: string
  groupId: string
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  image: string
  mediaType?: 'image' | 'video'
  videoIdbKey?: string
  videoUrl?: string
  durationMs?: number
  canvasBg?: StoryCanvasBg
  caption?: string
  location?: string
  locationPos?: StoryStickerPosition
  filter: FilterPreset
  stickerOverlay?: string
  stickerPos?: StoryStickerPosition
  music?: MusicTrackInfo
  musicPos?: StoryStickerPosition
  musicStyle?: 'card' | 'pill' | 'minimal'
  textStickers?: StoryTextSticker[]
  taggedFriends?: StoryMentionTag[]
  poll?: StoryPollData
  timeWeatherBadge?: { text: string; xPct: number; yPct: number }
  doodleDataUrl?: string
  audience?: 'Public' | 'Friends' | 'Private'
  allowedFriendUids?: string[]
  category?: ReelCategory
  tripId?: string
  createdAt: string
  expiresAt?: string
  likesCount: number
  likedByMe?: boolean
  replies?: FeedComment[]
  isUserCreated?: boolean
}

export interface TravelStoryGroup {
  groupId: string
  label: string
  avatar: string
  authorHandle: string
  category: ReelCategory
  tripId?: string
  isUserGroup?: boolean
  slides: TravelStorySlide[]
  hasUnseen: boolean
}

const USER_STORIES_KEY = 'travelmate_user_stories_v1'
const STORY_STATE_KEY = 'travelmate_story_interactions_v1'

interface StoryInteractionState {
  seenIds: string[]
  likedIds: string[]
  repliesBySlide: Record<string, FeedComment[]>
  pollVotes?: Record<string, 'A' | 'B'>
  visitorsBySlide?: Record<string, StoryVisitorEntry[]>
}

const SEED_STORY_DEFS: Array<{
  groupId: string
  label: string
  avatar: string
  authorName: string
  authorHandle: string
  category: ReelCategory
  tripId?: string
  slides: Array<{
    id: string
    image: string
    caption: string
    location: string
    locationPos?: StoryStickerPosition
    filter: FilterPreset
    stickerOverlay?: string
    music?: MusicTrackInfo
    musicPos?: StoryStickerPosition
    musicStyle?: 'card' | 'pill' | 'minimal'
    taggedFriends?: StoryMentionTag[]
    textStickers?: StoryTextSticker[]
    poll?: StoryPollData
    audience?: 'Public' | 'Friends'
    likesCount: number
    hoursAgo: number
  }>
}> = [
  {
    groupId: 'story-ladakh',
    label: 'priya_wanders',
    avatar: DESTINATION_COVERS.ladakh,
    authorName: 'Priya Kapoor',
    authorHandle: '@priya_wanders',
    category: 'Mountains',
    tripId: 'ladakh',
    slides: [
      {
        id: 'seed-story-ladakh-1',
        image: DESTINATION_COVERS.ladakh,
        caption: 'Morning reflection across Pangong Tso at 14,270 ft — still air before the wind picks up.',
        location: 'Pangong Tso, Ladakh',
        locationPos: { xPct: 50, yPct: 73 },
        filter: 'cool',
        music: CURATED_MUSIC_TRACKS[0],
        musicPos: { xPct: 50, yPct: 24 },
        musicStyle: 'card',
        audience: 'Friends',
        likesCount: 342,
        hoursAgo: 2,
      },
      {
        id: 'seed-story-ladakh-2',
        image: DESTINATION_COVERS.defaultMountain,
        caption: 'Crossing Chang La pass with hot kahwa and clear Himalayan skies.',
        location: 'Chang La Pass, Ladakh',
        locationPos: { xPct: 50, yPct: 70 },
        filter: 'vivid',
        music: CURATED_MUSIC_TRACKS[1],
        poll: {
          id: 'poll-ladakh-2',
          question: 'Chai stop at 17,590 ft or keep riding?',
          optionA: 'Hot Kahwa ☕',
          optionB: 'Full Throttle 🏍️',
          votesA: 64,
          votesB: 28,
          xPct: 50,
          yPct: 50,
        },
        likesCount: 289,
        hoursAgo: 1,
      },
      {
        id: 'seed-story-ladakh-3',
        image: DESTINATION_COVERS.swiss,
        caption: 'High ridge camp view overlooking snow-dusted peaks before sunset.',
        location: 'Nubra Ridge, Ladakh',
        filter: 'golden',
        stickerOverlay: '🌅 Golden Hour',
        music: CURATED_MUSIC_TRACKS[0],
        likesCount: 248,
        hoursAgo: 1,
      },
    ],
  },
  {
    groupId: 'story-kedarnath',
    label: 'vikram.trails',
    avatar: DESTINATION_COVERS.kedarnath,
    authorName: 'Vikram Nair',
    authorHandle: '@vikram.trails',
    category: 'Temples',
    tripId: 'kedarnath',
    slides: [
      {
        id: 'seed-story-kedarnath-1',
        image: DESTINATION_COVERS.kedarnath,
        caption: 'First golden rays hitting the Garhwal peaks behind Kedarnath Temple.',
        location: 'Kedarnath, Uttarakhand',
        filter: 'warm',
        stickerOverlay: '🛕 Sacred Trail',
        music: CURATED_MUSIC_TRACKS[0],
        likesCount: 618,
        hoursAgo: 3,
      },
      {
        id: 'seed-story-kedarnath-2',
        image: DESTINATION_COVERS.defaultMountain,
        caption: 'Morning trail ascent from Gaurikund through pine mist and waterfalls.',
        location: 'Gaurikund Trail, Uttarakhand',
        filter: 'original',
        stickerOverlay: '✨ Pure Magic',
        music: CURATED_MUSIC_TRACKS[1],
        likesCount: 412,
        hoursAgo: 2,
      },
    ],
  },
  {
    groupId: 'story-goa',
    label: 'sunsets_south',
    avatar: DESTINATION_COVERS.goa,
    authorName: 'Rohan Desai',
    authorHandle: '@sunsets_south',
    category: 'Beaches',
    tripId: 'goa',
    slides: [
      {
        id: 'seed-story-goa-1',
        image: DESTINATION_COVERS.goa,
        caption: 'Low-tide golden walk along Palolem Cove after a warm coastal shower.',
        location: 'Palolem Beach, Goa',
        filter: 'golden',
        stickerOverlay: '🌊 Ocean Breeze',
        music: CURATED_MUSIC_TRACKS[3],
        likesCount: 410,
        hoursAgo: 4,
      },
      {
        id: 'seed-story-goa-2',
        image: DESTINATION_COVERS.amalfi,
        caption: 'Cliffside espresso overlooking emerald waters before sunset.',
        location: 'Cabo de Rama, South Goa',
        filter: 'vivid',
        stickerOverlay: '🌅 Golden Hour',
        music: CURATED_MUSIC_TRACKS[3],
        likesCount: 274,
        hoursAgo: 3,
      },
    ],
  },
  {
    groupId: 'story-swiss',
    label: 'alpine_frames',
    avatar: DESTINATION_COVERS.swiss,
    authorName: 'Clara & Noah',
    authorHandle: '@alpine_frames',
    category: 'Adventure',
    tripId: 'swiss',
    slides: [
      {
        id: 'seed-story-swiss-1',
        image: DESTINATION_COVERS.swiss,
        caption: '72 waterfalls cascading down Lauterbrunnen Valley after alpine rain.',
        location: 'Lauterbrunnen, Switzerland',
        filter: 'cool',
        stickerOverlay: '✨ Pure Magic',
        music: CURATED_MUSIC_TRACKS[4],
        likesCount: 519,
        hoursAgo: 5,
      },
      {
        id: 'seed-story-swiss-2',
        image: DESTINATION_COVERS.defaultMountain,
        caption: 'Panoramic ridge train gliding right past Jungfrau glaciers.',
        location: 'Grindelwald, Switzerland',
        filter: 'original',
        stickerOverlay: '🏔️ Summit Bound',
        music: CURATED_MUSIC_TRACKS[4],
        likesCount: 394,
        hoursAgo: 4,
      },
    ],
  },
  {
    groupId: 'story-tokyo',
    label: 'kenji.sato',
    avatar: DESTINATION_COVERS.tokyo,
    authorName: 'Kenji Sato',
    authorHandle: '@tokyo_after_dark',
    category: 'City Life',
    tripId: 'tokyo',
    slides: [
      {
        id: 'seed-story-tokyo-1',
        image: DESTINATION_COVERS.tokyo,
        caption: 'Neon reflections in Shinjuku alleys right as autumn rain clears.',
        location: 'Shinjuku, Tokyo',
        filter: 'vivid',
        stickerOverlay: '✈️ Passport Ready',
        music: CURATED_MUSIC_TRACKS[2],
        likesCount: 487,
        hoursAgo: 6,
      },
      {
        id: 'seed-story-tokyo-2',
        image: DESTINATION_COVERS.dubai,
        caption: 'Skyline observation deck twilight view over the city horizon.',
        location: 'Shibuya Sky, Tokyo',
        filter: 'cool',
        stickerOverlay: '🧭 Wanderlust',
        music: CURATED_MUSIC_TRACKS[2],
        likesCount: 360,
        hoursAgo: 5,
      },
    ],
  },
  {
    groupId: 'story-dubai',
    label: 'zara.desert',
    avatar: DESTINATION_COVERS.dubai,
    authorName: 'Zara Al Mansoor',
    authorHandle: '@desert_horizon',
    category: 'City Life',
    tripId: 'dubai',
    slides: [
      {
        id: 'seed-story-dubai-1',
        image: DESTINATION_COVERS.dubai,
        caption: 'Marina twilight lights reflecting across the Arabian waterfront.',
        location: 'Dubai Marina, UAE',
        filter: 'golden',
        stickerOverlay: '✈️ Passport Ready',
        music: CURATED_MUSIC_TRACKS[5],
        likesCount: 530,
        hoursAgo: 7,
      },
      {
        id: 'seed-story-dubai-2',
        image: DESTINATION_COVERS.amalfi,
        caption: 'Morning yacht cruise past the Palm crescent.',
        location: 'Palm Jumeirah, Dubai',
        filter: 'vivid',
        stickerOverlay: '🌅 Golden Hour',
        music: CURATED_MUSIC_TRACKS[5],
        likesCount: 318,
        hoursAgo: 6,
      },
    ],
  },
]

function getScopedStoryStateKey(explicitUid?: string): string {
  const activeUid =
    (explicitUid && explicitUid !== 'guest' ? explicitUid : auth.currentUser?.uid) || 'guest'
  return activeUid !== 'guest' ? `${STORY_STATE_KEY}_${activeUid}` : STORY_STATE_KEY
}

function loadStoryInteractionState(explicitUid?: string): StoryInteractionState {
  try {
    const raw = localStorage.getItem(getScopedStoryStateKey(explicitUid))
    if (!raw) {
      return { seenIds: [], likedIds: [], repliesBySlide: {}, pollVotes: {}, visitorsBySlide: {} }
    }
    const parsed = JSON.parse(raw)
    return {
      seenIds: Array.isArray(parsed?.seenIds) ? parsed.seenIds : [],
      likedIds: Array.isArray(parsed?.likedIds) ? parsed.likedIds : [],
      repliesBySlide:
        parsed?.repliesBySlide && typeof parsed.repliesBySlide === 'object'
          ? parsed.repliesBySlide
          : {},
      pollVotes:
        parsed?.pollVotes && typeof parsed.pollVotes === 'object'
          ? parsed.pollVotes
          : {},
      visitorsBySlide:
        parsed?.visitorsBySlide && typeof parsed.visitorsBySlide === 'object'
          ? parsed.visitorsBySlide
          : {},
    }
  } catch {
    return { seenIds: [], likedIds: [], repliesBySlide: {}, pollVotes: {}, visitorsBySlide: {} }
  }
}

function saveStoryInteractionState(state: StoryInteractionState, explicitUid?: string): void {
  try {
    localStorage.setItem(getScopedStoryStateKey(explicitUid), JSON.stringify(state))
  } catch {}
  window.dispatchEvent(new Event('travelmate_stories_updated'))
}

function loadUserStoriesRaw(): TravelStorySlide[] {
  try {
    const raw = localStorage.getItem(USER_STORIES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const now = Date.now()
    return parsed.filter((s: TravelStorySlide) => !s.expiresAt || new Date(s.expiresAt).getTime() > now)
  } catch {
    return []
  }
}

function saveUserStoriesRaw(slides: TravelStorySlide[]): void {
  try {
    localStorage.setItem(USER_STORIES_KEY, JSON.stringify(slides))
  } catch {
    try {
      localStorage.setItem(USER_STORIES_KEY, JSON.stringify(slides.slice(0, 6)))
    } catch {}
  }
  window.dispatchEvent(new Event('travelmate_stories_updated'))
}

let cachedRemoteStorySlides: TravelStorySlide[] = []
let cachedRemoteStoriesOwnerUid = ''

export function clearRemoteStoriesCache(): void {
  cachedRemoteStorySlides = []
  cachedRemoteStoriesOwnerUid = ''
}

export function loadStoryGroups(
  viewer?: {
    uid?: string
    name?: string
    handle?: string
    avatar?: string
  },
  remoteSlidesOverride?: TravelStorySlide[]
): TravelStoryGroup[] {
  const activeUid =
    (viewer?.uid && viewer.uid !== 'guest' ? viewer.uid : auth.currentUser?.uid) || 'guest'
  const interactions = loadStoryInteractionState(activeUid)
  const seenSet = new Set(interactions.seenIds)
  const likedSet = new Set(interactions.likedIds)
  const pollVotes = interactions.pollVotes || {}

  const belongsToViewer = (s: TravelStorySlide) => {
    if (activeUid !== 'guest') {
      return s.authorId === activeUid
    }
    return !s.authorId || s.authorId === 'guest' || s.authorId === 'local-user'
  }

  const remotePool =
    remoteSlidesOverride ??
    (cachedRemoteStoriesOwnerUid === activeUid ? cachedRemoteStorySlides : [])

  const decorateUserSlide = (s: TravelStorySlide): TravelStorySlide => {
    const extraReplies = interactions.repliesBySlide[s.id] || []
    const liked = likedSet.has(s.id)
    const myVote = pollVotes[s.id]
    return {
      ...s,
      likedByMe: liked,
      likesCount: (s.likesCount || 0) + (liked ? 1 : 0),
      replies: [...(s.replies || []), ...extraReplies],
      poll: s.poll
        ? {
            ...s.poll,
            votesA: s.poll.votesA + (myVote === 'A' ? 1 : 0),
            votesB: s.poll.votesB + (myVote === 'B' ? 1 : 0),
            myVote,
          }
        : undefined,
      isUserCreated: true,
    }
  }

  const localUserSlides = loadUserStoriesRaw().filter(belongsToViewer)
  const userSlidesMap = new Map<string, TravelStorySlide>()
  for (const s of localUserSlides) userSlidesMap.set(s.id, decorateUserSlide(s))
  for (const s of remotePool) {
    if (belongsToViewer(s) && !userSlidesMap.has(s.id)) {
      userSlidesMap.set(s.id, decorateUserSlide(s))
    }
  }
  const userSlides = Array.from(userSlidesMap.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  )

  const groups: TravelStoryGroup[] = []

  if (userSlides.length > 0) {
    groups.push({
      groupId: 'story-you',
      label: 'Your story',
      avatar: viewer?.avatar || userSlides[userSlides.length - 1].image,
      authorHandle: viewer?.handle || userSlides[0].authorHandle || '@traveler',
      category: userSlides[0].category || 'Adventure',
      isUserGroup: true,
      slides: userSlides,
      hasUnseen: userSlides.some((s) => !seenSet.has(s.id)),
    })
  }

  // Group authentic remote TravelMate stories by author UID
  const remoteByAuthor = new Map<string, TravelStorySlide[]>()
  for (const s of remotePool) {
    if (belongsToViewer(s)) continue
    if (!s.authorId || s.authorId === 'guest') continue
    if (s.audience === 'Private') continue
    const list = remoteByAuthor.get(s.authorId) || []
    list.push(decorateUserSlide({ ...s, groupId: `user-${s.authorId}`, isUserCreated: false }))
    remoteByAuthor.set(s.authorId, list)
  }

  const remoteGroups: TravelStoryGroup[] = []
  for (const [authorId, authorSlides] of remoteByAuthor.entries()) {
    authorSlides.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    )
    const latest = authorSlides[authorSlides.length - 1]
    remoteGroups.push({
      groupId: `user-${authorId}`,
      label: latest.authorName || latest.authorHandle || 'Traveler',
      avatar: latest.authorAvatar || latest.image,
      authorHandle: latest.authorHandle || '@traveler',
      category: latest.category || 'Adventure',
      isUserGroup: false,
      slides: authorSlides,
      hasUnseen: authorSlides.some((s) => !seenSet.has(s.id)),
    })
  }

  const seededGroups: TravelStoryGroup[] = []
  for (const def of SEED_STORY_DEFS) {
    const slides: TravelStorySlide[] = def.slides.map((s) => {
      const liked = likedSet.has(s.id)
      const replies = interactions.repliesBySlide[s.id] || []
      const myVote = pollVotes[s.id]
      return {
        id: s.id,
        groupId: def.groupId,
        authorId: def.groupId,
        authorName: def.authorName,
        authorHandle: def.authorHandle,
        authorAvatar: def.avatar,
        image: s.image,
        caption: s.caption,
        location: s.location,
        locationPos: s.locationPos,
        filter: s.filter,
        stickerOverlay: s.stickerOverlay,
        music: s.music,
        musicPos: s.musicPos,
        musicStyle: s.musicStyle,
        taggedFriends: s.taggedFriends,
        textStickers: s.textStickers,
        poll: s.poll
          ? {
              ...s.poll,
              votesA: s.poll.votesA + (myVote === 'A' ? 1 : 0),
              votesB: s.poll.votesB + (myVote === 'B' ? 1 : 0),
              myVote,
            }
          : undefined,
        audience: s.audience,
        category: def.category,
        tripId: def.tripId,
        createdAt: new Date(Date.now() - s.hoursAgo * 3600_000).toISOString(),
        likesCount: s.likesCount + (liked ? 1 : 0),
        likedByMe: liked,
        replies,
        isUserCreated: false,
      }
    })
    seededGroups.push({
      groupId: def.groupId,
      label: def.label,
      avatar: def.avatar,
      authorHandle: def.authorHandle,
      category: def.category,
      tripId: def.tripId,
      isUserGroup: false,
      slides,
      hasUnseen: slides.some((s) => !seenSet.has(s.id)),
    })
  }

  // Real synced TravelMate stories appear first (unseen before seen)
  remoteGroups.sort((a, b) => Number(b.hasUnseen) - Number(a.hasUnseen))
  seededGroups.sort((a, b) => Number(b.hasUnseen) - Number(a.hasUnseen))
  groups.push(...remoteGroups, ...seededGroups)

  return groups
}

export interface CreateStorySlideInput {
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  image: string
  mediaType?: 'image' | 'video'
  videoIdbKey?: string
  videoUrl?: string
  durationMs?: number
  canvasBg?: StoryCanvasBg
  caption?: string
  location?: string
  locationPos?: StoryStickerPosition
  filter?: FilterPreset
  stickerOverlay?: string
  stickerPos?: StoryStickerPosition
  music?: MusicTrackInfo
  musicPos?: StoryStickerPosition
  musicStyle?: 'card' | 'pill' | 'minimal'
  textStickers?: StoryTextSticker[]
  taggedFriends?: StoryMentionTag[]
  poll?: Omit<StoryPollData, 'myVote'>
  timeWeatherBadge?: { text: string; xPct: number; yPct: number }
  doodleDataUrl?: string
  audience?: 'Public' | 'Friends'
  category?: ReelCategory
  tripId?: string
}

function sanitizeRuleUsername(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, BLUEPRINT_LIMITS.usernameMax)
  return cleaned.length >= 2 ? cleaned : 'traveler'
}

function sanitizeSafeRemoteUrl(raw?: string): string {
  const val = String(raw || '').trim()
  if (!val || val.startsWith('data:') || val.startsWith('blob:')) return ''
  if (val.length > BLUEPRINT_LIMITS.urlMax) return ''
  if (val.startsWith('https://') || val.startsWith('http://')) return val
  return ''
}

const inFlightStoryMetaSync = new Map<string, Promise<void>>()
const syncedStoryMetaIds = new Set<string>()

function readLocalFriendUidsForStory(ownerUid: string): string[] {
  const unique = new Set<string>()
  const keys = [
    `travelmate_friends_list_v2_${ownerUid}`,
    `travelmate_friends_v1_${ownerUid}`,
  ]
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) continue
      for (const f of parsed) {
        const uid = String(f?.uid || '').trim()
        if (
          uid &&
          uid !== ownerUid &&
          uid.length <= BLUEPRINT_LIMITS.idMax &&
          BLUEPRINT_LIMITS.idPattern.test(uid)
        ) {
          unique.add(uid)
          if (unique.size >= 25) return Array.from(unique)
        }
      }
    } catch {
      // ignore malformed local cache
    }
  }
  return Array.from(unique)
}

export async function syncStoryMetaToFirestore(slide: TravelStorySlide): Promise<void> {
  const initialUser = auth.currentUser
  if (
    !initialUser ||
    !isFirebaseAccountEligibleForFirestore(initialUser) ||
    !slide?.id ||
    slide.id.length > BLUEPRINT_LIMITS.idMax ||
    !BLUEPRINT_LIMITS.idPattern.test(slide.id) ||
    initialUser.uid.length > BLUEPRINT_LIMITS.idMax ||
    !BLUEPRINT_LIMITS.idPattern.test(initialUser.uid)
  ) {
    return
  }
  if (slide.authorId && slide.authorId !== initialUser.uid && slide.authorId !== 'guest') {
    return
  }
  const cacheKey = `${initialUser.uid}:${slide.id}`
  if (syncedStoryMetaIds.has(cacheKey)) {
    return
  }
  const existingPromise = inFlightStoryMetaSync.get(cacheKey)
  if (existingPromise) {
    return existingPromise
  }

  const syncTask = (async () => {
    const ready = await waitForFirestoreSubscriptionReady(initialUser.uid)
    const fbUser = auth.currentUser
    if (!ready || !fbUser || fbUser.uid !== initialUser.uid || !isFirebaseAccountEligibleForFirestore(fbUser)) {
      return
    }
    const storyRef = doc(db, 'stories', slide.id)
    const storyPath = `stories/${slide.id}`
    try {
      const snap = await getDoc(storyRef)
      if (snap.exists()) {
        syncedStoryMetaIds.add(cacheKey)
        return
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        try {
          handleFirestoreError(error, OperationType.GET, storyPath)
        } catch {
          // Non-fatal: story remains locally available
        }
      }
      return
    }

    const safeOwnerName =
      String(slide.authorName || fbUser.displayName || 'Traveler')
        .trim()
        .slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
    const safeOwnerUsername = sanitizeRuleUsername(
      slide.authorHandle || fbUser.email?.split('@')[0] || 'traveler'
    )
    const ownerAvatarUrl = sanitizeSafeRemoteUrl(slide.authorAvatar)
    const mediaUrl = sanitizeSafeRemoteUrl(
      slide.mediaType === 'video' ? slide.videoUrl : slide.image
    )
    let mediaData = ''
    if (!mediaUrl && String(slide.image || '').startsWith('data:image/')) {
      mediaData = await compressImageDataUrlForFirestore(slide.image, 240000)
    }
    const location = String(slide.location || '').trim().slice(0, 120)
    const caption = String(slide.caption || '').trim().slice(0, 280)
    const taggedHandles = Array.from(
      new Set(
        (slide.taggedFriends || [])
          .map((t) => {
            const clean = String(t?.handle || '').trim().replace(/^@+/, '')
            return clean ? `@${clean}`.slice(0, 48) : ''
          })
          .filter(Boolean)
      )
    ).slice(0, 15)
    const audience: 'Public' | 'Friends' | 'Private' =
      slide.audience === 'Private'
        ? 'Private'
        : slide.audience === 'Friends'
          ? 'Friends'
          : 'Public'
    const allowedFriendUids =
      audience === 'Friends' ? await collectFollowingAndFriendUids(fbUser.uid) : []
    const payload: Record<string, unknown> = {
      id: slide.id,
      ownerUid: fbUser.uid,
      ownerName: safeOwnerName,
      ownerUsername: safeOwnerUsername,
      audience,
      allowedFriendUids,
      mediaType: slide.mediaType === 'video' ? 'video' : 'image',
      durationMs: getStorySlideDurationMs(slide),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    if (ownerAvatarUrl) payload.ownerAvatarUrl = ownerAvatarUrl
    if (mediaUrl) payload.mediaUrl = mediaUrl
    if (mediaData) payload.mediaData = mediaData
    if (caption) payload.caption = caption
    if (taggedHandles.length > 0) payload.taggedHandles = taggedHandles
    if (location) payload.location = location

    try {
      await setDoc(storyRef, payload)
      syncedStoryMetaIds.add(cacheKey)
    } catch (error) {
      if (isOfflineError(error)) return
      const errCode = String((error as any)?.code || '').toLowerCase()
      if (errCode === 'permission-denied') {
        try {
          const checkSnap = await getDoc(storyRef)
          if (checkSnap.exists() && checkSnap.data()?.ownerUid === fbUser.uid) {
            syncedStoryMetaIds.add(cacheKey)
            return
          }
        } catch {
          // Fall through to structured error log
        }
      }
      try {
        handleFirestoreError(error, OperationType.CREATE, storyPath)
      } catch {
        // Non-fatal: story remains locally available
      }
    }
  })()

  inFlightStoryMetaSync.set(cacheKey, syncTask)
  try {
    await syncTask
  } finally {
    inFlightStoryMetaSync.delete(cacheKey)
  }
}

export async function refreshStoryAudienceCircles(ownerUid?: string): Promise<void> {
  const fbUser = auth.currentUser
  const cleanOwner = String(ownerUid || fbUser?.uid || '').trim()
  if (!fbUser || fbUser.uid !== cleanOwner || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return
  }
  const ready = await waitForFirestoreSubscriptionReady(cleanOwner)
  if (!ready) return
  try {
    const circleUids = await collectFollowingAndFriendUids(cleanOwner)
    const snap = await getDocs(
      query(
        collection(db, 'stories'),
        where('ownerUid', '==', cleanOwner),
        limit(20)
      )
    )
    const updates = snap.docs
      .filter((d) => d.data()?.audience === 'Friends')
      .map((d) => {
        const existing = Array.isArray(d.data()?.allowedFriendUids)
          ? d.data().allowedFriendUids.map(String)
          : []
        const mergedSet = new Set([...existing, ...circleUids])
        const nextAllowed = Array.from(mergedSet)
          .filter((u) => u && u !== cleanOwner && BLUEPRINT_LIMITS.idPattern.test(u))
          .slice(0, 100)
        if (
          nextAllowed.length === existing.length &&
          nextAllowed.every((u, idx) => u === existing[idx])
        ) {
          return Promise.resolve()
        }
        return updateDoc(doc(db, 'stories', d.id), {
          allowedFriendUids: nextAllowed,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      })
    await Promise.all(updates)
  } catch {
    // Best effort audience sync
  }
}

function storyTimestampToIso(val: unknown): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString()
    } catch {}
  }
  if (typeof val === 'string' && val) return val
  return new Date().toISOString()
}

export async function fetchSharedStoriesFromFirestore(
  viewerUid?: string
): Promise<TravelStorySlide[]> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    return []
  }

  const ready = await waitForFirestoreSubscriptionReady(viewerUid)
  if (!ready) {
    return cachedRemoteStoriesOwnerUid === viewerUid ? cachedRemoteStorySlides : []
  }

  const cutoffMs = Date.now() - 24 * 3600_000
  const merged = new Map<string, TravelStorySlide>()

  const mapStoryDoc = (docId: string, d: Record<string, any>): TravelStorySlide | null => {
    const ownerUid = String(d.ownerUid || '').trim()
    if (!ownerUid) return null
    const createdIso = storyTimestampToIso(d.createdAt)
    const createdMs = new Date(createdIso).getTime()
    if (Number.isFinite(createdMs) && createdMs < cutoffMs) return null
    const mediaUrl = typeof d.mediaUrl === 'string' ? d.mediaUrl : ''
    const mediaData =
      typeof d.mediaData === 'string' && d.mediaData.startsWith('data:image/')
        ? d.mediaData
        : ''
    const ownerAvatar =
      typeof d.ownerAvatarUrl === 'string' && d.ownerAvatarUrl ? d.ownerAvatarUrl : undefined
    const image = mediaData || (d.mediaType === 'video' ? ownerAvatar || DESTINATION_COVERS.defaultMountain : mediaUrl || ownerAvatar || DESTINATION_COVERS.defaultMountain)
    const ownerUsername = String(d.ownerUsername || 'traveler').replace(/^@+/, '')
    const taggedHandles: string[] = Array.isArray(d.taggedHandles)
      ? d.taggedHandles.map(String).filter(Boolean)
      : []
    const taggedFriends: StoryMentionTag[] | undefined =
      taggedHandles.length > 0
        ? taggedHandles.map((handle, idx) => ({
            id: `rtag-${docId}-${idx}`,
            handle: handle.startsWith('@') ? handle : `@${handle}`,
            name: handle.replace(/^@+/, ''),
            xPct: 35 + ((idx * 14) % 36),
            yPct: 56 + ((idx * 9) % 20),
          }))
        : undefined
    return {
      id: String(d.id || docId),
      groupId: ownerUid === viewerUid ? 'story-you' : `user-${ownerUid}`,
      authorId: ownerUid,
      authorName: String(d.ownerName || 'Traveler'),
      authorHandle: `@${ownerUsername}`,
      authorAvatar: ownerAvatar,
      image,
      mediaType: d.mediaType === 'video' ? 'video' : 'image',
      videoUrl: d.mediaType === 'video' && mediaUrl ? mediaUrl : undefined,
      durationMs: getStorySlideDurationMs({
        mediaType: d.mediaType === 'video' ? 'video' : 'image',
        durationMs: typeof d.durationMs === 'number' ? d.durationMs : undefined,
      }),
      caption: typeof d.caption === 'string' && d.caption ? d.caption : undefined,
      location: typeof d.location === 'string' && d.location ? d.location : undefined,
      locationPos: typeof d.location === 'string' && d.location ? { xPct: 50, yPct: 72 } : undefined,
      filter: 'original',
      taggedFriends,
      audience:
        d.audience === 'Private'
          ? 'Private'
          : d.audience === 'Friends'
            ? 'Friends'
            : 'Public',
      allowedFriendUids: Array.isArray(d.allowedFriendUids)
        ? d.allowedFriendUids.map(String)
        : [],
      createdAt: createdIso,
      expiresAt: new Date(
        (Number.isFinite(createdMs) ? createdMs : Date.now()) + 24 * 3600_000
      ).toISOString(),
      likesCount: 0,
      replies: [],
      isUserCreated: ownerUid === viewerUid,
    }
  }

  const runSafeQuery = async (q: ReturnType<typeof query>) => {
    try {
      let snap
      try {
        snap = await getDocs(q)
      } catch (firstErr) {
        const code = String((firstErr as any)?.code || '').toLowerCase()
        if (code === 'permission-denied') {
          try {
            await fbUser.getIdTokenResult(true)
          } catch {}
          snap = await getDocs(q)
        } else {
          throw firstErr
        }
      }
      snap.docs.forEach((docSnap) => {
        const mapped = mapStoryDoc(docSnap.id, docSnap.data() as Record<string, any>)
        if (mapped) merged.set(mapped.id, mapped)
      })
    } catch (err) {
      if (!isOfflineError(err)) {
        console.warn('Unable to query stories slice:', err)
      }
    }
  }

  await Promise.all([
    runSafeQuery(query(collection(db, 'stories'), where('audience', '==', 'Public'), limit(50))),
    runSafeQuery(
      query(
        collection(db, 'stories'),
        where('allowedFriendUids', 'array-contains', viewerUid),
        limit(50)
      )
    ),
    runSafeQuery(query(collection(db, 'stories'), where('ownerUid', '==', viewerUid), limit(50))),
  ])

  const next = Array.from(merged.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  )
  cachedRemoteStoriesOwnerUid = viewerUid
  cachedRemoteStorySlides = next
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('travelmate_stories_updated'))
  }
  return next
}

export async function recordStoryVisit(
  slide: TravelStorySlide,
  visitor: { uid?: string; name?: string; handle?: string; avatarUrl?: string }
): Promise<void> {
  const visitorUid = String(visitor.uid || '').trim()
  if (!slide?.id || !visitorUid || visitorUid === 'guest') return
  if (visitorUid === slide.authorId) return
  if (visitorUid.startsWith('seed_') || visitorUid.startsWith('pf_')) return

  const visitorName =
    String(visitor.name || 'Traveler').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const visitorUsername = sanitizeRuleUsername(visitor.handle)
  const visitorAvatarUrl = sanitizeSafeRemoteUrl(visitor.avatarUrl)

  // Local record (so owner on same device/session sees it immediately)
  const state = loadStoryInteractionState(slide.authorId)
  const existing = state.visitorsBySlide?.[slide.id] || []
  const nowIso = new Date().toISOString()
  const filtered = existing.filter((v) => v.visitorUid !== visitorUid)
  const nextEntry: StoryVisitorEntry = {
    visitorUid,
    visitorName,
    visitorUsername,
    visitorAvatarUrl: visitorAvatarUrl || undefined,
    visitedAt: nowIso,
  }
  saveStoryInteractionState(
    {
      ...state,
      visitorsBySlide: {
        ...(state.visitorsBySlide || {}),
        [slide.id]: [nextEntry, ...filtered].slice(0, 100),
      },
    },
    slide.authorId
  )

  // Cross-user Firestore record
  const fbUser = auth.currentUser
  if (
    !fbUser ||
    fbUser.uid !== visitorUid ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(slide.id) ||
    !BLUEPRINT_LIMITS.idPattern.test(visitorUid)
  ) {
    return
  }
  try {
    const ready = await waitForFirestoreSubscriptionReady(fbUser.uid)
    if (!ready) return
    const storySnap = await getDoc(doc(db, 'stories', slide.id))
    if (!storySnap.exists()) return
    const storyData = storySnap.data()
    if (storyData?.ownerUid === visitorUid) return
    const visitorRef = doc(db, 'stories', slide.id, 'visitors', visitorUid)
    const existingVisitor = await getDoc(visitorRef)
    if (existingVisitor.exists()) {
      const updatePayload: Record<string, unknown> = {
        visitorName,
        visitorUsername,
        updatedAt: serverTimestamp(),
      }
      if (visitorAvatarUrl) updatePayload.visitorAvatarUrl = visitorAvatarUrl
      await setDoc(visitorRef, updatePayload, { merge: true })
    } else {
      const createPayload: Record<string, unknown> = {
        storyId: slide.id,
        visitorUid,
        visitorName,
        visitorUsername,
        visitedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      if (visitorAvatarUrl) createPayload.visitorAvatarUrl = visitorAvatarUrl
      await setDoc(visitorRef, createPayload)
    }
  } catch {
    // Non-fatal if viewer is offline or story metadata is not shared
  }
}

export async function fetchStoryVisitors(
  slide: TravelStorySlide,
  ownerUid?: string
): Promise<StoryVisitorEntry[]> {
  if (!slide?.id) return []
  const byUid = new Map<string, StoryVisitorEntry>()
  const addEntry = (entry: StoryVisitorEntry) => {
    const uid = String(entry.visitorUid || '').trim()
    if (!uid || uid === ownerUid || uid === slide.authorId) return
    if (uid.startsWith('seed_') || uid.startsWith('pf_')) return
    const prev = byUid.get(uid)
    if (!prev || new Date(entry.visitedAt).getTime() >= new Date(prev.visitedAt).getTime()) {
      byUid.set(uid, entry)
    }
  }

  // Merge any locally recorded visits for this slide
  const localState = loadStoryInteractionState(ownerUid || slide.authorId)
  for (const v of localState.visitorsBySlide?.[slide.id] || []) {
    addEntry(v)
  }

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(slide.id) &&
    (!ownerUid || ownerUid === fbUser.uid)
  ) {
    try {
      const ready = await waitForFirestoreSubscriptionReady(fbUser.uid)
      if (ready) {
        await syncStoryMetaToFirestore(slide)
        const q = query(
          collection(db, 'stories', slide.id, 'visitors'),
          orderBy('visitedAt', 'desc'),
          limit(50)
        )
        const snap = await getDocs(q)
        for (const docSnap of snap.docs) {
          const d = docSnap.data()
          const ts = d?.visitedAt?.toDate ? d.visitedAt.toDate().toISOString() : String(d?.visitedAt || new Date().toISOString())
          addEntry({
            visitorUid: String(d?.visitorUid || docSnap.id),
            visitorName: String(d?.visitorName || 'Traveler'),
            visitorUsername: String(d?.visitorUsername || 'traveler'),
            visitorAvatarUrl:
              typeof d?.visitorAvatarUrl === 'string' && d.visitorAvatarUrl.trim()
                ? d.visitorAvatarUrl.trim()
                : undefined,
            visitedAt: ts,
          })
        }
      }
    } catch {
      // Fall back silently to locally recorded visitors
    }
  }

  return Array.from(byUid.values()).sort(
    (a, b) => new Date(b.visitedAt).getTime() - new Date(a.visitedAt).getTime()
  )
}

export function createUserStory(input: CreateStorySlideInput): TravelStorySlide {
  const created = createUserStoryBatch([input])
  return created[0]
}

export function createUserStoryBatch(
  inputs: CreateStorySlideInput[]
): TravelStorySlide[] {
  const now = Date.now()
  const newSlides: TravelStorySlide[] = inputs.map((input, idx) => {
    const mediaType = input.mediaType === 'video' ? 'video' : 'image'
    const durationMs = getStorySlideDurationMs({ mediaType, durationMs: input.durationMs })
    return {
      id: `user-story-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      groupId: 'story-you',
      authorId: input.authorId,
      authorName: input.authorName,
      authorHandle: input.authorHandle,
      authorAvatar: input.authorAvatar,
      image: input.image,
      mediaType,
      videoIdbKey: input.videoIdbKey,
      videoUrl: input.videoUrl,
      durationMs,
      canvasBg: input.canvasBg || 'photo',
      caption: input.caption?.trim() || undefined,
      location: input.location?.trim() || undefined,
      locationPos: input.locationPos,
      filter: input.filter || 'original',
      stickerOverlay: input.stickerOverlay || undefined,
      stickerPos: input.stickerPos,
      music: input.music,
      musicPos: input.musicPos,
      musicStyle: input.musicStyle,
      textStickers: input.textStickers && input.textStickers.length > 0 ? input.textStickers : undefined,
      taggedFriends: input.taggedFriends && input.taggedFriends.length > 0 ? input.taggedFriends : undefined,
      poll: input.poll,
      timeWeatherBadge: input.timeWeatherBadge,
      doodleDataUrl: input.doodleDataUrl,
      audience: input.audience || 'Public',
      category: input.category || 'Adventure',
      tripId: input.tripId,
      createdAt: new Date(now + idx).toISOString(),
      expiresAt: new Date(now + 24 * 3600_000).toISOString(),
      likesCount: 0,
      replies: [],
      isUserCreated: true,
    }
  })
  const existing = loadUserStoriesRaw()
  saveUserStoriesRaw([...existing, ...newSlides])
  for (const slide of newSlides) {
    void syncStoryMetaToFirestore(slide)
  }
  return newSlides
}

export function deleteUserStory(slideId: string): void {
  const next = loadUserStoriesRaw().filter((s) => s.id !== slideId)
  saveUserStoriesRaw(next)
  const fbUser = auth.currentUser
  if (fbUser) {
    syncedStoryMetaIds.delete(`${fbUser.uid}:${slideId}`)
  }
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(slideId)
  ) {
    void deleteDoc(doc(db, 'stories', slideId)).catch(() => {})
  }
}

export function markStorySlidesSeen(slideIds: string[]): void {
  if (slideIds.length === 0) return
  const state = loadStoryInteractionState()
  const merged = new Set(state.seenIds)
  let changed = false
  for (const id of slideIds) {
    if (!merged.has(id)) {
      merged.add(id)
      changed = true
    }
  }
  if (changed) {
    saveStoryInteractionState({ ...state, seenIds: Array.from(merged).slice(-120) })
  }
}

export function toggleStorySlideLike(slideId: string): void {
  const state = loadStoryInteractionState()
  const exists = state.likedIds.includes(slideId)
  const likedIds = exists
    ? state.likedIds.filter((id) => id !== slideId)
    : [...state.likedIds, slideId]
  saveStoryInteractionState({ ...state, likedIds })
}

export function voteOnStoryPoll(slideId: string, choice: 'A' | 'B'): void {
  const state = loadStoryInteractionState()
  saveStoryInteractionState({
    ...state,
    pollVotes: {
      ...(state.pollVotes || {}),
      [slideId]: choice,
    },
  })
}

export function addStoryReply(
  slideId: string,
  authorName: string,
  authorHandle: string,
  text: string
): void {
  const clean = text.trim()
  if (!clean) return
  const state = loadStoryInteractionState()
  const existing = state.repliesBySlide[slideId] || []
  const reply: FeedComment = {
    id: `srep-${Date.now()}`,
    authorName,
    authorHandle,
    text: clean,
    createdAt: new Date().toISOString(),
  }
  saveStoryInteractionState({
    ...state,
    repliesBySlide: {
      ...state.repliesBySlide,
      [slideId]: [...existing, reply],
    },
  })
}

