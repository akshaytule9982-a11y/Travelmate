import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  AtSign,
  BarChart2,
  Check,
  Clock,
  ImagePlus,
  Loader2,
  LocateFixed,
  MapPin,
  Music,
  Palette,
  PenTool,
  Plus,
  SmilePlus,
  Sparkles,
  Star,
  Trash2,
  Type,
  Undo2,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import MusicPickerPanel from '../components/MusicPickerPanel'
import { findTripRegistryMeta } from '../data/tripRegistry'
import { useAuth } from '../hooks/useAuth'
import {
  FILTER_CSS,
  PHOTO_STORY_DURATION_MS,
  STICKER_OPTIONS,
  STORY_CANVAS_GRADIENTS,
  VIDEO_STORY_DURATION_MS,
  compressImageFile,
  createUserStoryBatch,
  extractVideoPosterFrame,
  saveVideoBlobToIdb,
  type CreateStorySlideInput,
  type FilterPreset,
  type MusicTrackInfo,
  type ReelCategory,
  type StoryCanvasBg,
  type StoryMentionTag,
  type StoryPollData,
  type StoryStickerPosition,
  type StoryTextSticker,
  type StoryTextStyle,
} from '../lib/createStore'
import { DESTINATION_COVERS, PROFILE_BANNER_PRESETS } from '../lib/destinationCovers'
import { musicPlayer } from '../lib/musicPlayer'
import { runWithMediaPermission } from '../lib/permissions'
import { loadUserProfile } from '../lib/profile'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import {
  fetchFollowLists,
  isSeedTravelerUid,
  loadLocalFollowState,
  type FollowUserEntry,
} from '../lib/followList'
import {
  fetchFriendsList,
  loadLocalFriendsList,
  type TravelMateFriend,
} from '../lib/sharedFeed'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

interface DraftSlide {
  uid: string
  image: string
  mediaType?: 'image' | 'video'
  videoIdbKey?: string
  videoPreviewUrl?: string
  durationMs?: number
  canvasBg: StoryCanvasBg
  filter: FilterPreset
  category: ReelCategory
  textStickers: StoryTextSticker[]
  taggedFriends: StoryMentionTag[]
  location?: string
  locationPos: StoryStickerPosition
  tripId?: string
  music?: MusicTrackInfo
  musicPos: StoryStickerPosition
  musicStyle: 'card' | 'pill' | 'minimal'
  stickerOverlay?: string
  stickerPos: StoryStickerPosition
  poll?: Omit<StoryPollData, 'myVote'>
  timeWeatherBadge?: { text: string; xPct: number; yPct: number }
  doodleStrokes: Array<{ color: string; size: number; points: Array<{ x: number; y: number }> }>
  doodleDataUrl?: string
}

type StickerSheetTab =
  | 'menu'
  | 'location'
  | 'mention'
  | 'music'
  | 'poll'
  | 'emoji'
  | 'backdrop'

type DragItemRef =
  | { kind: 'text'; id: string }
  | { kind: 'mention'; id: string }
  | { kind: 'location' }
  | { kind: 'music' }
  | { kind: 'sticker' }
  | { kind: 'poll' }
  | { kind: 'time' }

const TEXT_COLORS = [
  '#FFFFFF',
  '#000000',
  '#FF3040',
  '#FD8D32',
  '#FCAF45',
  '#22C55E',
  '#0095F6',
  '#A855F7',
  '#EC4899',
]

const FONT_STYLES: Array<{ id: StoryTextStyle; label: string; className: string }> = [
  { id: 'modern', label: 'Modern', className: 'font-sans font-bold tracking-tight' },
  { id: 'classic', label: 'Classic', className: 'font-serif font-semibold' },
  { id: 'neon', label: 'Neon', className: 'font-sans font-extrabold tracking-wide' },
  { id: 'typewriter', label: 'Typewriter', className: 'font-mono font-semibold' },
  { id: 'strong', label: 'Strong', className: 'font-sans font-black uppercase tracking-wider' },
]

interface LocationSearchItem {
  id: string
  name: string
  subtitle: string
  lat: number
  lng: number
}

function formatLocationLabel(item: Pick<LocationSearchItem, 'name' | 'subtitle'>): string {
  const name = String(item.name || '').trim()
  const sub = String(item.subtitle || '').trim()
  if (!sub || sub.toLowerCase() === 'map place') return name
  const firstSub = sub.split(',')[0]?.trim() || ''
  return firstSub && firstSub.toLowerCase() !== name.toLowerCase() ? `${name}, ${sub}` : name
}

const QUICK_EMOJI_STICKERS = [
  '❤️',
  '🔥',
  '😍',
  '😂',
  '✨',
  '🙌',
  '🥳',
  '🤩',
  ...STICKER_OPTIONS,
]

function makeDraftSlide(image: string, canvasBg: StoryCanvasBg = 'photo'): DraftSlide {
  return {
    uid: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    image,
    canvasBg,
    filter: 'original',
    category: 'Adventure',
    textStickers: [],
    taggedFriends: [],
    locationPos: { xPct: 50, yPct: 72 },
    musicPos: { xPct: 50, yPct: 24 },
    musicStyle: 'card',
    stickerPos: { xPct: 50, yPct: 38 },
    doodleStrokes: [],
  }
}

export function getTextStickerClasses(fontStyle: StoryTextStyle): string {
  return FONT_STYLES.find((f) => f.id === fontStyle)?.className || 'font-sans font-bold'
}

export default function CreateStoryPage() {
  const nav = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const returnPath = (location.state as { from?: string } | null)?.from || '/home'
  const initialMode =
    (location.state as { startMode?: 'gallery' | 'editor' } | null)?.startMode || 'gallery'

  const [viewerName, setViewerName] = useState('Traveler')
  const [viewerHandle, setViewerHandle] = useState('@travelmate')
  const [viewerAvatar, setViewerAvatar] = useState<string | undefined>(undefined)

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerName(profile.full_name || 'Traveler')
      setViewerHandle(
        profile.username ? `@${profile.username.replace(/^@/, '')}` : '@traveler'
      )
      setViewerAvatar(profile.avatar_url || undefined)
    })
    return () => {
      active = false
    }
  }, [user])

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const videoInputRef = useRef<HTMLInputElement | null>(null)
  const previewUrlsRef = useRef<string[]>([])
  const canvasStageRef = useRef<HTMLDivElement | null>(null)
  const doodleCanvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        URL.revokeObjectURL(url)
      }
      previewUrlsRef.current = []
    }
  }, [])

  const [step, setStep] = useState<'gallery' | 'editor'>(initialMode)
  const [multiSelectMode, setMultiSelectMode] = useState(false)
  const [gallerySelectedUrls, setGallerySelectedUrls] = useState<string[]>([])
  const [uploadedGalleryUrls, setUploadedGalleryUrls] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)

  const [slides, setSlides] = useState<DraftSlide[]>(() => [
    makeDraftSlide(PROFILE_BANNER_PRESETS[0].url, 'photo'),
  ])
  const [activeSlideIdx, setActiveSlideIdx] = useState(0)

  // Active editor tool overlays
  const [textModalOpen, setTextModalOpen] = useState(false)
  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [draftText, setDraftText] = useState('')
  const [draftFontStyle, setDraftFontStyle] = useState<StoryTextStyle>('modern')
  const [draftColor, setDraftColor] = useState('#FFFFFF')
  const [draftBgMode, setDraftBgMode] = useState<'none' | 'solid' | 'translucent'>('solid')
  const [draftAlign, setDraftAlign] = useState<'left' | 'center' | 'right'>('center')

  const [stickerDrawerOpen, setStickerDrawerOpen] = useState(false)
  const [stickerTab, setStickerTab] = useState<StickerSheetTab>('menu')
  const [locQuery, setLocQuery] = useState('')
  const [locResults, setLocResults] = useState<LocationSearchItem[]>([])
  const [searchingLocations, setSearchingLocations] = useState(false)
  const [locSearchError, setLocSearchError] = useState(false)
  const [locGpsLoading, setLocGpsLoading] = useState(false)
  const [locGpsError, setLocGpsError] = useState<string | null>(null)
  const [mentionQuery, setMentionQuery] = useState('')
  const [pollQ, setPollQ] = useState('Which vibe is better?')
  const [pollA, setPollA] = useState('Mountains 🏔️')
  const [pollB, setPollB] = useState('Coastline 🌊')

  const [drawMode, setDrawMode] = useState(false)
  const [drawColor, setDrawColor] = useState('#FFFFFF')
  const [drawSize, setDrawSize] = useState(6)
  const isDrawingRef = useRef(false)

  const [filterBarOpen, setFilterBarOpen] = useState(false)
  const [filterToast, setFilterToast] = useState<string | null>(null)
  const [musicMuted, setMusicMuted] = useState(false)

  // Dragging sticker state
  const [draggingItem, setDraggingItem] = useState<DragItemRef | null>(null)
  const [overTrash, setOverTrash] = useState(false)

  const safeIdx = Math.max(0, Math.min(activeSlideIdx, slides.length - 1))
  const currentSlide = slides[safeIdx]

  const updateCurrentSlide = (updater: (slide: DraftSlide) => DraftSlide) => {
    setSlides((prev) => prev.map((s, idx) => (idx === safeIdx ? updater(s) : s)))
  }

  const viewerUid = user?.uid || user?.id
  const [directoryAccounts, setDirectoryAccounts] = useState<
    Array<{ uid: string; handle: string; name: string; avatarUrl?: string; location?: string }>
  >([])
  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>(() =>
    loadLocalFriendsList(viewerUid)
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).following
  )
  const [searchingTags, setSearchingTags] = useState(false)
  const [tagSearchError, setTagSearchError] = useState(false)
  const [tagRetryNonce, setTagRetryNonce] = useState(0)

  useEffect(() => {
    setFriendsList(loadLocalFriendsList(viewerUid))
    setFollowingList(loadLocalFollowState(viewerUid).following)
    if (!viewerUid) return
    let active = true
    void Promise.all([
      fetchFriendsList(viewerUid).catch(() => loadLocalFriendsList(viewerUid)),
      fetchFollowLists(viewerUid).catch(() => loadLocalFollowState(viewerUid)),
    ]).then(([friends, follows]) => {
      if (!active) return
      setFriendsList(friends)
      setFollowingList(follows.following)
    })
    return () => {
      active = false
    }
  }, [viewerUid])

  // Query real registered TravelMate accounts whenever Tag drawer is open
  useEffect(() => {
    if (!stickerDrawerOpen || stickerTab !== 'mention') return
    let active = true
    const timer = window.setTimeout(() => {
      setSearchingTags(true)
      setTagSearchError(false)
      searchTravelMateAccounts(mentionQuery.trim(), viewerUid)
        .then((accounts) => {
          if (!active) return
          setDirectoryAccounts(
            accounts
              .filter((a) => a.uid && a.uid !== viewerUid && !isSeedTravelerUid(a.uid))
              .map((a) => ({
                uid: a.uid,
                handle: `@${a.username.replace(/^@+/, '')}`,
                name: a.fullName,
                avatarUrl: a.avatarUrl,
                location: a.location,
              }))
          )
        })
        .catch(() => {
          if (!active) return
          setDirectoryAccounts([])
          setTagSearchError(true)
        })
        .finally(() => {
          if (active) setSearchingTags(false)
        })
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [stickerDrawerOpen, stickerTab, mentionQuery, viewerUid, tagRetryNonce])

  // Query live worldwide locations whenever Location drawer is open
  useEffect(() => {
    if (!stickerDrawerOpen || stickerTab !== 'location') return
    const q = locQuery.trim()
    setLocGpsError(null)
    if (q.length < 2) {
      setLocResults([])
      setSearchingLocations(false)
      setLocSearchError(false)
      return
    }
    const controller = new AbortController()
    let active = true
    setSearchingLocations(true)
    setLocSearchError(false)
    const timer = window.setTimeout(() => {
      fetch(`/api/nav/search?q=${encodeURIComponent(q)}&limit=15&all=1`, {
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) throw new Error('Search failed')
          return res.json()
        })
        .then((data) => {
          if (!active) return
          const items = Array.isArray(data?.items) ? data.items : []
          setLocResults(
            items.filter(
              (it: any) =>
                it &&
                typeof it.name === 'string' &&
                it.name.trim().length > 0 &&
                Number.isFinite(Number(it.lat)) &&
                Number.isFinite(Number(it.lng))
            )
          )
        })
        .catch((err) => {
          if (!active || err?.name === 'AbortError') return
          setLocResults([])
          setLocSearchError(true)
        })
        .finally(() => {
          if (active) setSearchingLocations(false)
        })
    }, 220)
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [stickerDrawerOpen, stickerTab, locQuery])

  // Authentic TravelMate accounts list for @Mention tagging (zero fake/seed accounts)
  const friendCandidates = useMemo(() => {
    const map = new Map<
      string,
      { uid: string; handle: string; name: string; avatarUrl?: string; location?: string }
    >()
    const addCandidate = (cand: {
      uid?: string
      username?: string
      handle?: string
      fullName?: string
      name?: string
      avatarUrl?: string
      location?: string
    }) => {
      const uid = String(cand.uid || '').trim()
      if (!uid || uid === viewerUid || isSeedTravelerUid(uid)) return
      if (map.has(uid)) return
      const rawHandle = String(cand.handle || cand.username || '').replace(/^@+/, '').trim()
      if (!rawHandle) return
      map.set(uid, {
        uid,
        handle: `@${rawHandle}`,
        name: String(cand.name || cand.fullName || rawHandle),
        avatarUrl: cand.avatarUrl || undefined,
        location: cand.location || undefined,
      })
    }

    for (const acc of directoryAccounts) {
      addCandidate(acc)
    }
    for (const f of friendsList) {
      addCandidate({
        uid: f.uid,
        username: f.username,
        fullName: f.fullName,
        avatarUrl: f.avatarUrl,
        location: f.location,
      })
    }
    for (const fol of followingList) {
      if (fol.isPublicFigure) continue
      addCandidate({
        uid: fol.uid,
        username: fol.username,
        fullName: fol.fullName,
        avatarUrl: fol.avatarUrl,
        location: fol.location,
      })
    }

    const q = mentionQuery.trim().toLowerCase().replace(/^@+/, '')
    const collapsed = q.replace(/[^a-z0-9]/g, '')
    const all = Array.from(map.values())
    if (!q) return all
    return all.filter((x) => {
      const hay = `${x.uid} ${x.handle} ${x.name} ${x.location || ''}`.toLowerCase()
      if (hay.includes(q)) return true
      if (collapsed.length >= 2) {
        return hay.replace(/[^a-z0-9]/g, '').includes(collapsed)
      }
      return false
    })
  }, [directoryAccounts, friendsList, followingList, mentionQuery, viewerUid])

  // Auto preview music for the active slide when in editor
  useEffect(() => {
    if (step !== 'editor' || musicMuted || !currentSlide?.music) {
      musicPlayer.stop()
      return
    }
    void musicPlayer.play(currentSlide.music, 0.7)
    return () => {
      musicPlayer.stop()
    }
  }, [step, currentSlide?.uid, currentSlide?.music?.id, musicMuted])

  useEffect(() => {
    return () => {
      musicPlayer.stop()
    }
  }, [])

  // Redraw doodle strokes whenever doodleStrokes or active slide changes
  useEffect(() => {
    const canvas = doodleCanvasRef.current
    if (!canvas || !currentSlide) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const stroke of currentSlide.doodleStrokes) {
      if (stroke.points.length < 2) continue
      ctx.strokeStyle = stroke.color
      ctx.lineWidth = stroke.size
      ctx.beginPath()
      ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height)
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height)
      }
      ctx.stroke()
    }
  }, [currentSlide?.uid, currentSlide?.doodleStrokes, drawMode])

  const syncDoodleDataUrl = () => {
    const canvas = doodleCanvasRef.current
    if (!canvas) return
    const hasStrokes = currentSlide?.doodleStrokes.length > 0
    const url = hasStrokes ? canvas.toDataURL('image/png') : undefined
    updateCurrentSlide((s) => ({ ...s, doodleDataUrl: url }))
  }

  const galleryItems = useMemo(() => {
    const defaults = PROFILE_BANNER_PRESETS.map((p) => ({
      url: p.url,
      label: p.label,
    }))
    const extras = [
      { url: DESTINATION_COVERS.ladakh, label: 'Ladakh Lake' },
      { url: DESTINATION_COVERS.kedarnath, label: 'Kedarnath' },
      { url: DESTINATION_COVERS.goa, label: 'Goa Coast' },
      { url: DESTINATION_COVERS.tokyo, label: 'Tokyo Dusk' },
      { url: DESTINATION_COVERS.swiss, label: 'Swiss Alps' },
      { url: DESTINATION_COVERS.amalfi, label: 'Amalfi' },
      { url: DESTINATION_COVERS.dubai, label: 'Dubai Marina' },
    ]
    const seen = new Set<string>()
    const combined: Array<{ url: string; label: string }> = []
    for (const u of uploadedGalleryUrls) {
      if (!seen.has(u)) {
        seen.add(u)
        combined.push({ url: u, label: 'Uploaded' })
      }
    }
    for (const item of [...defaults, ...extras]) {
      if (!seen.has(item.url)) {
        seen.add(item.url)
        combined.push(item)
      }
    }
    return combined
  }, [uploadedGalleryUrls])

  const handleGalleryUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setUploading(true)
    try {
      const files = Array.from(fileList).slice(0, 6)
      const builtSlides: DraftSlide[] = []
      const newThumbs: string[] = []
      for (const file of files) {
        try {
          const isVideo =
            file.type.startsWith('video/') ||
            /\.(mp4|mov|webm|m4v|mkv|ogv|3gp)$/i.test(file.name)
          if (isVideo) {
            const videoKey = `story-vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
            const [{ posterDataUrl }] = await Promise.all([
              extractVideoPosterFrame(file),
              saveVideoBlobToIdb(videoKey, file),
            ])
            const previewUrl = URL.createObjectURL(file)
            previewUrlsRef.current.push(previewUrl)
            const slide: DraftSlide = {
              ...makeDraftSlide(posterDataUrl, 'photo'),
              mediaType: 'video',
              videoIdbKey: videoKey,
              videoPreviewUrl: previewUrl,
              durationMs: VIDEO_STORY_DURATION_MS,
            }
            builtSlides.push(slide)
            newThumbs.push(posterDataUrl)
          } else {
            const compressed = await compressImageFile(file, 1080, 0.85)
            const slide: DraftSlide = {
              ...makeDraftSlide(compressed, 'photo'),
              mediaType: 'image',
              durationMs: PHOTO_STORY_DURATION_MS,
            }
            builtSlides.push(slide)
            newThumbs.push(compressed)
          }
        } catch {
          // Skip unreadable media item
        }
      }
      if (newThumbs.length > 0) {
        setUploadedGalleryUrls((prev) => [...newThumbs, ...prev])
      }
      if (builtSlides.length === 0) return
      if (step === 'gallery') {
        setSlides(builtSlides)
        setActiveSlideIdx(0)
        setStep('editor')
      } else {
        setSlides((prev) => {
          const merged = [...prev, ...builtSlides].slice(0, 6)
          setActiveSlideIdx(merged.length - 1)
          return merged
        })
      }
    } finally {
      setUploading(false)
    }
  }

  const handleTapGalleryPhoto = (url: string) => {
    if (multiSelectMode) {
      setGallerySelectedUrls((prev) =>
        prev.includes(url)
          ? prev.filter((x) => x !== url)
          : prev.length < 6
            ? [...prev, url]
            : prev
      )
      return
    }
    setSlides([makeDraftSlide(url, 'photo')])
    setActiveSlideIdx(0)
    setStep('editor')
  }

  const handleConfirmMultiGallery = () => {
    if (gallerySelectedUrls.length === 0) return
    setSlides(gallerySelectedUrls.map((url) => makeDraftSlide(url, 'photo')))
    setActiveSlideIdx(0)
    setMultiSelectMode(false)
    setGallerySelectedUrls([])
    setStep('editor')
  }

  const handleStartCreateTextMode = () => {
    setSlides([makeDraftSlide(DESTINATION_COVERS.defaultMountain, 'sunset')])
    setActiveSlideIdx(0)
    setStep('editor')
    setEditingTextId(null)
    setDraftText('')
    setDraftFontStyle('strong')
    setDraftBgMode('none')
    setTextModalOpen(true)
  }

  const openTextEditor = (existing?: StoryTextSticker) => {
    if (existing) {
      setEditingTextId(existing.id)
      setDraftText(existing.text)
      setDraftFontStyle(existing.fontStyle)
      setDraftColor(existing.color)
      setDraftBgMode(existing.bgMode)
      setDraftAlign(existing.align)
    } else {
      setEditingTextId(null)
      setDraftText('')
      setDraftFontStyle('modern')
      setDraftColor('#FFFFFF')
      setDraftBgMode('solid')
      setDraftAlign('center')
    }
    setTextModalOpen(true)
  }

  const commitTextOverlay = () => {
    const clean = draftText.trim()
    setTextModalOpen(false)
    if (!clean) {
      if (editingTextId) {
        updateCurrentSlide((s) => ({
          ...s,
          textStickers: s.textStickers.filter((t) => t.id !== editingTextId),
        }))
      }
      setEditingTextId(null)
      return
    }

    if (editingTextId) {
      updateCurrentSlide((s) => ({
        ...s,
        textStickers: s.textStickers.map((t) =>
          t.id === editingTextId
            ? {
                ...t,
                text: clean,
                fontStyle: draftFontStyle,
                color: draftColor,
                bgMode: draftBgMode,
                align: draftAlign,
              }
            : t
        ),
      }))
    } else {
      const nextItem: StoryTextSticker = {
        id: `txt-${Date.now()}`,
        text: clean,
        fontStyle: draftFontStyle,
        color: draftColor,
        bgMode: draftBgMode,
        align: draftAlign,
        xPct: 50,
        yPct: 44 + (currentSlide.textStickers.length % 3) * 10,
      }
      updateCurrentSlide((s) => ({
        ...s,
        textStickers: [...s.textStickers, nextItem],
      }))
    }
    setEditingTextId(null)
  }

  const addMentionSticker = (cand: {
    uid?: string
    handle: string
    name: string
    avatarUrl?: string
  }) => {
    const cleanHandle = cand.handle.startsWith('@') ? cand.handle : `@${cand.handle}`
    updateCurrentSlide((s) => {
      const existsIdx = s.taggedFriends.findIndex(
        (m) =>
          (cand.uid && m.uid === cand.uid) ||
          m.handle.toLowerCase() === cleanHandle.toLowerCase()
      )
      if (existsIdx >= 0) {
        return {
          ...s,
          taggedFriends: s.taggedFriends.filter((_, idx) => idx !== existsIdx),
        }
      }
      const nextTag: StoryMentionTag = {
        id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        uid: cand.uid,
        handle: cleanHandle,
        name: cand.name || cleanHandle.replace(/^@/, ''),
        avatarUrl: cand.avatarUrl,
        xPct: 35 + ((s.taggedFriends.length * 14) % 36),
        yPct: 56 + ((s.taggedFriends.length * 9) % 20),
      }
      return { ...s, taggedFriends: [...s.taggedFriends, nextTag] }
    })
    setMentionQuery('')
  }

  const applyLocationSticker = (locName: string) => {
    const clean = locName.trim()
    if (!clean) return
    const matched = findTripRegistryMeta(clean)
    updateCurrentSlide((s) => ({
      ...s,
      location: clean,
      locationPos: s.locationPos || { xPct: 50, yPct: 72 },
      tripId: matched?.id,
    }))
    setLocQuery('')
    setLocResults([])
    setLocSearchError(false)
    setLocGpsError(null)
    setStickerDrawerOpen(false)
  }

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocGpsError('Location services are not available on this device.')
      return
    }
    setLocGpsLoading(true)
    setLocGpsError(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords
          const res = await fetch(
            `/api/nav/reverse?lat=${encodeURIComponent(latitude)}&lng=${encodeURIComponent(longitude)}`
          )
          if (!res.ok) throw new Error('Reverse lookup failed')
          const data = await res.json()
          const label = formatLocationLabel({
            name: String(data?.locality || data?.city || data?.name || '').trim(),
            subtitle: String(data?.subtitle || data?.city || '').trim(),
          })
          if (!label) throw new Error('Empty location')
          applyLocationSticker(label)
        } catch {
          setLocGpsError("Couldn't detect your location name. Try searching instead.")
        } finally {
          setLocGpsLoading(false)
        }
      },
      () => {
        setLocGpsLoading(false)
        setLocGpsError('Location permission denied. Search any place instead.')
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    )
  }

  const applyPollSticker = () => {
    const q = pollQ.trim() || 'Your thoughts?'
    const a = pollA.trim() || 'Yes'
    const b = pollB.trim() || 'No'
    updateCurrentSlide((s) => ({
      ...s,
      poll: {
        id: `poll-${Date.now()}`,
        question: q,
        optionA: a,
        optionB: b,
        votesA: 0,
        votesB: 0,
        xPct: 50,
        yPct: 48,
      },
    }))
    setStickerDrawerOpen(false)
  }

  const applyTimeBadge = (mode: 'time' | 'weather') => {
    const label =
      mode === 'time'
        ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '🌤️ 24°C · Clear'
    updateCurrentSlide((s) => ({
      ...s,
      timeWeatherBadge: { text: label, xPct: 50, yPct: 28 },
    }))
    setStickerDrawerOpen(false)
  }

  // Pointer drag helpers for repositioning any sticker on canvas
  const handleStickerPointerDown = (
    item: DragItemRef,
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (drawMode || textModalOpen || stickerDrawerOpen) return
    e.stopPropagation()
    setDraggingItem(item)
    const stage = canvasStageRef.current
    if (!stage) return

    const startX = e.clientX
    const startY = e.clientY
    let moved = false

    const updatePos = (clientX: number, clientY: number) => {
      const rect = stage.getBoundingClientRect()
      const xPct = Math.max(10, Math.min(90, ((clientX - rect.left) / rect.width) * 100))
      const yPct = Math.max(12, Math.min(88, ((clientY - rect.top) / rect.height) * 100))
      const nearTrash = yPct > 79 && xPct > 35 && xPct < 65
      setOverTrash(nearTrash)

      updateCurrentSlide((s) => {
        if (item.kind === 'text') {
          return {
            ...s,
            textStickers: s.textStickers.map((t) =>
              t.id === item.id ? { ...t, xPct, yPct } : t
            ),
          }
        }
        if (item.kind === 'mention') {
          return {
            ...s,
            taggedFriends: s.taggedFriends.map((m) =>
              m.id === item.id ? { ...m, xPct, yPct } : m
            ),
          }
        }
        if (item.kind === 'location') return { ...s, locationPos: { xPct, yPct } }
        if (item.kind === 'music') return { ...s, musicPos: { xPct, yPct } }
        if (item.kind === 'sticker') return { ...s, stickerPos: { xPct, yPct } }
        if (item.kind === 'poll' && s.poll) return { ...s, poll: { ...s.poll, xPct, yPct } }
        if (item.kind === 'time' && s.timeWeatherBadge)
          return { ...s, timeWeatherBadge: { ...s.timeWeatherBadge, xPct, yPct } }
        return s
      })
    }

    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4) {
        moved = true
      }
      updatePos(ev.clientX, ev.clientY)
    }

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      const rect = stage.getBoundingClientRect()
      const xPct = ((ev.clientX - rect.left) / rect.width) * 100
      const yPct = ((ev.clientY - rect.top) / rect.height) * 100
      const droppedInTrash = moved && yPct > 79 && xPct > 35 && xPct < 65

      setDraggingItem(null)
      setOverTrash(false)

      if (droppedInTrash) {
        updateCurrentSlide((s) => {
          if (item.kind === 'text') {
            return { ...s, textStickers: s.textStickers.filter((t) => t.id !== item.id) }
          }
          if (item.kind === 'mention') {
            return {
              ...s,
              taggedFriends: s.taggedFriends.filter((m) => m.id !== item.id),
            }
          }
          if (item.kind === 'location') return { ...s, location: undefined }
          if (item.kind === 'music') return { ...s, music: undefined }
          if (item.kind === 'sticker') return { ...s, stickerOverlay: undefined }
          if (item.kind === 'poll') return { ...s, poll: undefined }
          if (item.kind === 'time') return { ...s, timeWeatherBadge: undefined }
          return s
        })
        return
      }

      // If it was a quick tap (no drag) on editable stickers, open quick editor
      if (!moved) {
        if (item.kind === 'text') {
          const found = currentSlide.textStickers.find((t) => t.id === item.id)
          if (found) openTextEditor(found)
        } else if (item.kind === 'music') {
          updateCurrentSlide((s) => ({
            ...s,
            musicStyle:
              s.musicStyle === 'card'
                ? 'pill'
                : s.musicStyle === 'pill'
                  ? 'minimal'
                  : 'card',
          }))
        } else if (item.kind === 'location') {
          setStickerTab('location')
          setStickerDrawerOpen(true)
        } else if (item.kind === 'mention') {
          setStickerTab('mention')
          setStickerDrawerOpen(true)
        } else if (item.kind === 'poll') {
          setStickerTab('poll')
          setStickerDrawerOpen(true)
        }
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Drawing canvas handlers
  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const canvas = doodleCanvasRef.current
    if (!canvas) return { x: 0.5, y: 0.5 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    }
  }

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode) return
    e.stopPropagation()
    isDrawingRef.current = true
    const pt = getNormalizedPoint(e.clientX, e.clientY)
    updateCurrentSlide((s) => ({
      ...s,
      doodleStrokes: [
        ...s.doodleStrokes,
        { color: drawColor, size: drawSize, points: [pt] },
      ],
    }))
  }

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawMode || !isDrawingRef.current) return
    e.stopPropagation()
    const pt = getNormalizedPoint(e.clientX, e.clientY)
    updateCurrentSlide((s) => {
      const last = s.doodleStrokes[s.doodleStrokes.length - 1]
      if (!last) return s
      const updated = { ...last, points: [...last.points, pt] }
      return {
        ...s,
        doodleStrokes: [...s.doodleStrokes.slice(0, -1), updated],
      }
    })
  }

  const handleDrawPointerUp = () => {
    if (!isDrawingRef.current) return
    isDrawingRef.current = false
    window.setTimeout(syncDoodleDataUrl, 0)
  }

  const cycleFilter = (key: FilterPreset) => {
    updateCurrentSlide((s) => ({ ...s, filter: key }))
    setFilterToast(FILTER_CSS[key].label)
    window.setTimeout(() => setFilterToast(null), 1200)
  }

  const handlePublish = (audience: 'Public' | 'Friends') => {
    musicPlayer.stop()
    const inputs: CreateStorySlideInput[] = slides.map((s) => ({
      authorId: user?.uid || user?.id || 'guest',
      authorName: viewerName,
      authorHandle: viewerHandle,
      authorAvatar: viewerAvatar,
      image: s.image,
      mediaType: s.mediaType || 'image',
      videoIdbKey: s.videoIdbKey,
      durationMs:
        s.mediaType === 'video'
          ? VIDEO_STORY_DURATION_MS
          : Math.max(PHOTO_STORY_DURATION_MS, s.durationMs || 0),
      canvasBg: s.canvasBg,
      location: s.location,
      locationPos: s.locationPos,
      filter: s.filter,
      stickerOverlay: s.stickerOverlay,
      stickerPos: s.stickerPos,
      music: s.music,
      musicPos: s.musicPos,
      musicStyle: s.musicStyle,
      textStickers: s.textStickers,
      taggedFriends: s.taggedFriends,
      poll: s.poll,
      timeWeatherBadge: s.timeWeatherBadge,
      doodleDataUrl: s.doodleDataUrl,
      audience,
      category: s.category,
      tripId: s.tripId,
    }))
    createUserStoryBatch(inputs)
    nav('/stories/story-you', { replace: true, state: { from: returnPath } })
  }

  return (
    <div className="fixed inset-0 z-[1055] bg-[#121212] text-white flex flex-col select-none overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleGalleryUpload(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleGalleryUpload(e.target.files)
          e.target.value = ''
        }}
      />

      {step === 'gallery' ? (
        /* ==================== STEP 1: INSTAGRAM "ADD TO STORY" GALLERY SCREEN ==================== */
        <div className="flex-1 flex flex-col max-w-2xl w-full mx-auto h-full">
          <header className="px-4 h-14 flex items-center justify-between border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => nav(returnPath)}
              aria-label="Close"
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            <h1 className="text-base font-bold tracking-tight">Add to story</h1>
            <button
              type="button"
              onClick={() => {
                if (multiSelectMode && gallerySelectedUrls.length > 0) {
                  handleConfirmMultiGallery()
                } else {
                  setMultiSelectMode((m) => !m)
                  setGallerySelectedUrls([])
                }
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                multiSelectMode && gallerySelectedUrls.length > 0
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {multiSelectMode
                ? gallerySelectedUrls.length > 0
                  ? `Next (${gallerySelectedUrls.length})`
                  : 'Done'
                : 'Select'}
            </button>
          </header>

          {/* Quick Mode Tiles */}
          <div className="px-3 py-3 grid grid-cols-4 gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(
                  () => fileInputRef.current?.click(),
                  'Allow TravelMate to access your media to create a story.'
                )
              }
              disabled={uploading}
              className="h-20 rounded-2xl bg-[#262626] hover:bg-[#323232] border border-white/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#0095F6]" />
              ) : (
                <Upload className="w-5 h-5 text-white" />
              )}
              <span className="text-xs font-semibold">Gallery</span>
            </button>

            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(
                  () => videoInputRef.current?.click(),
                  'Allow TravelMate to access your videos to create a story.'
                )
              }
              disabled={uploading}
              className="h-20 rounded-2xl bg-[#262626] hover:bg-[#323232] border border-white/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#0095F6]" />
              ) : (
                <Video className="w-5 h-5 text-white" />
              )}
              <span className="text-xs font-semibold">Video</span>
            </button>

            <button
              type="button"
              onClick={handleStartCreateTextMode}
              className="h-20 rounded-2xl bg-gradient-to-br from-[#FF512F] via-[#DD2476] to-[#833AB4] hover:brightness-110 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              <span className="text-lg font-extrabold leading-none">Aa</span>
              <span className="text-xs font-semibold">Create</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSlides([makeDraftSlide(PROFILE_BANNER_PRESETS[0].url, 'photo')])
                setActiveSlideIdx(0)
                setStep('editor')
                setStickerTab('music')
                setStickerDrawerOpen(true)
              }}
              className="h-20 rounded-2xl bg-[#262626] hover:bg-[#323232] border border-white/10 flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              <Music className="w-5 h-5 text-[#E1306C]" />
              <span className="text-xs font-semibold">Music</span>
            </button>
          </div>

          {/* 3-Column 3:4 Photo Grid */}
          <div className="flex-1 overflow-y-auto px-3 pb-6 grid grid-cols-3 gap-1.5 content-start">
            {galleryItems.map((item) => {
              const selIdx = gallerySelectedUrls.indexOf(item.url)
              const isSelected = selIdx >= 0
              return (
                <button
                  key={item.url}
                  type="button"
                  onClick={() => handleTapGalleryPhoto(item.url)}
                  className={`relative aspect-[3/4] rounded-lg overflow-hidden bg-slate-900 cursor-pointer group ${
                    isSelected ? 'ring-2 ring-[#0095F6]' : ''
                  }`}
                >
                  <img
                    src={item.url}
                    alt={item.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2 py-1.5 text-left">
                    <span className="text-[11px] font-medium text-white/90 truncate block">
                      {item.label}
                    </span>
                  </div>
                  {multiSelectMode && (
                    <span
                      className={`absolute top-2 right-2 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center border-2 border-white ${
                        isSelected
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-black/40 text-transparent'
                      }`}
                    >
                      {isSelected ? selIdx + 1 : ''}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        /* ==================== STEP 2: FULL-SCREEN INSTAGRAM STORY CANVAS STUDIO ==================== */
        <div className="flex-1 flex flex-col items-center justify-between p-0 sm:py-3 sm:px-4 overflow-hidden">
          <div className="flex-1 w-full flex items-center justify-center overflow-hidden">
            <div
              ref={canvasStageRef}
              className="relative w-full h-full sm:h-[min(83vh,780px)] sm:w-auto sm:aspect-[9/16] sm:rounded-[16px] overflow-hidden bg-black shadow-[0_18px_56px_rgba(0,0,0,0.75)] flex flex-col justify-between"
            >
              {/* Background: Gradient Canvas or Photo */}
              {currentSlide.canvasBg !== 'photo' ? (
                <div
                  className="absolute inset-0"
                  style={{ background: STORY_CANVAS_GRADIENTS[currentSlide.canvasBg].css }}
                />
              ) : currentSlide.mediaType === 'video' && currentSlide.videoPreviewUrl ? (
                <video
                  src={currentSlide.videoPreviewUrl}
                  poster={currentSlide.image}
                  autoPlay
                  playsInline
                  loop
                  muted={musicMuted}
                  onTimeUpdate={(e) => {
                    if (e.currentTarget.currentTime >= VIDEO_STORY_DURATION_MS / 1000) {
                      e.currentTarget.currentTime = 0
                    }
                  }}
                  style={{
                    filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none',
                  }}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <img
                  src={currentSlide.image}
                  alt="Story canvas"
                  referrerPolicy="no-referrer"
                  style={{
                    filter: FILTER_CSS[currentSlide.filter || 'original']?.css || 'none',
                  }}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
              )}

              {/* Subtle Top Vignette for Toolbar */}
              <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 to-transparent pointer-events-none" />

              {/* Drawing Canvas Layer */}
              <canvas
                ref={doodleCanvasRef}
                width={540}
                height={960}
                onPointerDown={handleDrawPointerDown}
                onPointerMove={handleDrawPointerMove}
                onPointerUp={handleDrawPointerUp}
                onPointerCancel={handleDrawPointerUp}
                className={`absolute inset-0 w-full h-full ${
                  drawMode ? 'z-30 cursor-crosshair touch-none' : 'z-[5] pointer-events-none'
                }`}
              />

              {/* ================= PLACED INTERACTIVE DRAGGABLE STICKERS ================= */}
              {/* 1. Music Card Sticker */}
              {currentSlide.music && (
                <div
                  onPointerDown={(e) => handleStickerPointerDown({ kind: 'music' }, e)}
                  style={{
                    left: `${currentSlide.musicPos.xPct}%`,
                    top: `${currentSlide.musicPos.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing touch-none"
                >
                  {currentSlide.musicStyle === 'card' ? (
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/95 text-[#262626] shadow-xl max-w-[235px]">
                      <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#833AB4] via-[#E1306C] to-[#FCAF45] text-white flex items-center justify-center shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 pr-1">
                        <div className="text-xs font-bold truncate">
                          {currentSlide.music.title}
                        </div>
                        <div className="text-[10.5px] text-slate-500 truncate">
                          {currentSlide.music.artist}
                        </div>
                      </div>
                    </div>
                  ) : currentSlide.musicStyle === 'pill' ? (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md text-white text-xs font-semibold shadow-lg border border-white/15">
                      <Music className="w-3.5 h-3.5 text-[#E1306C]" />
                      <span className="truncate max-w-[190px]">{currentSlide.music.title}</span>
                    </div>
                  ) : (
                    <div className="px-2.5 py-1 rounded-md bg-white/20 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1.5">
                      <Music className="w-3 h-3" />
                      <span>{currentSlide.music.title}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 2. @Mention Friend Tag Stickers */}
              {currentSlide.taggedFriends.map((tag) => (
                <div
                  key={tag.id}
                  onPointerDown={(e) =>
                    handleStickerPointerDown({ kind: 'mention', id: tag.id }, e)
                  }
                  style={{ left: `${tag.xPct}%`, top: `${tag.yPct}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing touch-none"
                >
                  <div className="px-3 py-1.5 rounded-lg bg-white text-transparent bg-clip-text shadow-xl relative">
                    <div className="absolute inset-0 rounded-lg bg-white shadow-lg" />
                    <span className="relative z-10 text-[13px] font-extrabold tracking-tight bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] bg-clip-text text-transparent">
                      {tag.handle}
                    </span>
                  </div>
                </div>
              ))}

              {/* 3. Location Sticker */}
              {currentSlide.location && (
                <div
                  onPointerDown={(e) => handleStickerPointerDown({ kind: 'location' }, e)}
                  style={{
                    left: `${currentSlide.locationPos.xPct}%`,
                    top: `${currentSlide.locationPos.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing touch-none"
                >
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-[#262626] text-xs font-bold shadow-xl">
                    <MapPin className="w-3.5 h-3.5 text-[#E1306C] shrink-0" />
                    <span className="uppercase tracking-[0.02em] whitespace-nowrap max-w-[220px] truncate">
                      {currentSlide.location}
                    </span>
                  </div>
                </div>
              )}

              {/* 4. Interactive Poll Sticker */}
              {currentSlide.poll && (
                <div
                  onPointerDown={(e) => handleStickerPointerDown({ kind: 'poll' }, e)}
                  style={{
                    left: `${currentSlide.poll.xPct}%`,
                    top: `${currentSlide.poll.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-[215px] rounded-2xl overflow-hidden bg-white text-[#262626] shadow-2xl cursor-grab active:cursor-grabbing touch-none"
                >
                  <div className="bg-[#1E1E1E] text-white px-3 py-2 text-xs font-bold text-center">
                    {currentSlide.poll.question}
                  </div>
                  <div className="p-2 space-y-1.5 text-xs font-semibold">
                    <div className="px-3 py-1.5 rounded-lg bg-slate-100 text-center truncate">
                      {currentSlide.poll.optionA}
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-slate-100 text-center truncate">
                      {currentSlide.poll.optionB}
                    </div>
                  </div>
                </div>
              )}

              {/* 5. Time / Weather Badge */}
              {currentSlide.timeWeatherBadge && (
                <div
                  onPointerDown={(e) => handleStickerPointerDown({ kind: 'time' }, e)}
                  style={{
                    left: `${currentSlide.timeWeatherBadge.xPct}%`,
                    top: `${currentSlide.timeWeatherBadge.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 px-3 py-1 rounded-lg bg-black/55 backdrop-blur-md text-white text-xs font-bold shadow-lg cursor-grab active:cursor-grabbing touch-none"
                >
                  {currentSlide.timeWeatherBadge.text}
                </div>
              )}

              {/* 6. Mood / Emoji Sticker */}
              {currentSlide.stickerOverlay && (
                <div
                  onPointerDown={(e) => handleStickerPointerDown({ kind: 'sticker' }, e)}
                  style={{
                    left: `${currentSlide.stickerPos.xPct}%`,
                    top: `${currentSlide.stickerPos.yPct}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 px-3 py-1.5 rounded-xl bg-black/55 backdrop-blur-xs text-white text-sm font-bold shadow-lg cursor-grab active:cursor-grabbing touch-none whitespace-nowrap"
                >
                  {currentSlide.stickerOverlay}
                </div>
              )}

              {/* 7. Text Overlays (Draggable & Tappable to Re-Edit) */}
              {currentSlide.textStickers.map((t) => {
                const bgClass =
                  t.bgMode === 'solid'
                    ? t.color === '#FFFFFF'
                      ? 'bg-white text-black'
                      : 'bg-black/85'
                    : t.bgMode === 'translucent'
                      ? 'bg-black/45 backdrop-blur-xs'
                      : ''
                return (
                  <div
                    key={t.id}
                    onPointerDown={(e) =>
                      handleStickerPointerDown({ kind: 'text', id: t.id }, e)
                    }
                    style={{
                      left: `${t.xPct}%`,
                      top: `${t.yPct}%`,
                      color:
                        t.bgMode === 'solid' && t.color === '#FFFFFF'
                          ? '#111111'
                          : t.color,
                      textShadow:
                        t.fontStyle === 'neon'
                          ? `0 0 12px ${t.color}, 0 0 24px ${t.color}`
                          : t.bgMode === 'none'
                            ? '0 2px 10px rgba(0,0,0,0.85)'
                            : 'none',
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 z-25 max-w-[82%] px-3 py-1.5 rounded-xl text-[20px] leading-snug cursor-grab active:cursor-grabbing touch-none whitespace-pre-wrap break-words ${getTextStickerClasses(
                      t.fontStyle
                    )} ${bgClass} ${
                      t.align === 'left'
                        ? 'text-left'
                        : t.align === 'right'
                          ? 'text-right'
                          : 'text-center'
                    }`}
                  >
                    {t.text}
                  </div>
                )
              })}

              {/* Filter Toast Overlay */}
              {filterToast && (
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-1.5 rounded-full bg-black/65 backdrop-blur-md text-white text-xs font-bold pointer-events-none">
                  {filterToast}
                </div>
              )}

              {/* Drag-to-Delete Trash Zone */}
              {draggingItem && (
                <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex flex-col items-center gap-1">
                  <div
                    className={`w-12 h-12 rounded-full border-2 flex items-center justify-center transition-all ${
                      overTrash
                        ? 'bg-rose-600 border-white scale-125 text-white'
                        : 'bg-black/60 border-white/60 text-white'
                    }`}
                  >
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-semibold text-white/80">
                    Drag here to remove
                  </span>
                </div>
              )}

              {/* ================= TOP STUDIO TOOLBAR ================= */}
              {!textModalOpen && !drawMode && (
                <div className="relative z-30 px-3 pt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('gallery')}
                    aria-label="Back to gallery"
                    className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    {currentSlide.music && (
                      <button
                        type="button"
                        onClick={() => setMusicMuted((m) => !m)}
                        aria-label={musicMuted ? 'Unmute story song' : 'Mute story song'}
                        className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                      >
                        {musicMuted ? (
                          <VolumeX className="w-[18px] h-[18px]" />
                        ) : (
                          <Volume2 className="w-[18px] h-[18px]" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openTextEditor()}
                      aria-label="Add text"
                      title="Add Text (Aa)"
                      className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer font-extrabold text-[15px]"
                    >
                      Aa
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStickerTab('menu')
                        setStickerDrawerOpen(true)
                      }}
                      aria-label="Stickers, Location, Tag Friends, Music, Poll"
                      title="Stickers (Location, @Tag, Music, Poll)"
                      className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                    >
                      <SmilePlus className="w-[19px] h-[19px]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStickerTab('music')
                        setStickerDrawerOpen(true)
                      }}
                      aria-label="Add music"
                      title="Music"
                      className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                    >
                      <Music className="w-[18px] h-[18px]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDrawMode(true)}
                      aria-label="Draw"
                      title="Draw / Doodle"
                      className="w-10 h-10 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center cursor-pointer"
                    >
                      <PenTool className="w-[18px] h-[18px]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setFilterBarOpen((v) => !v)}
                      aria-label="Filters"
                      title="Color Filters"
                      className={`w-10 h-10 rounded-full backdrop-blur-xs flex items-center justify-center cursor-pointer ${
                        filterBarOpen
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-black/45 hover:bg-black/65 text-white'
                      }`}
                    >
                      <Sparkles className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                </div>
              )}

              {/* Draw Tool Active Header & Swatches */}
              {drawMode && (
                <div className="relative z-40 px-3 pt-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        updateCurrentSlide((s) => ({
                          ...s,
                          doodleStrokes: s.doodleStrokes.slice(0, -1),
                        }))
                        window.setTimeout(syncDoodleDataUrl, 0)
                      }}
                      className="px-3 py-1.5 rounded-full bg-black/60 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCurrentSlide((s) => ({
                          ...s,
                          doodleStrokes: [],
                          doodleDataUrl: undefined,
                        }))
                      }}
                      className="px-3 py-1.5 rounded-full bg-black/60 text-xs font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      syncDoodleDataUrl()
                      setDrawMode(false)
                    }}
                    className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}

              {/* Filter Carousel Strip or Draw Swatches at Bottom of Canvas */}
              {drawMode ? (
                <div className="relative z-40 px-4 pb-4 space-y-2.5">
                  <div className="flex items-center justify-center gap-3">
                    {[4, 8, 14].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setDrawSize(sz)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center border cursor-pointer ${
                          drawSize === sz ? 'border-white bg-white/25' : 'border-white/30 bg-black/40'
                        }`}
                      >
                        <span
                          className="rounded-full bg-white"
                          style={{ width: sz + 4, height: sz + 4 }}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
                    {TEXT_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setDrawColor(col)}
                        className={`w-7 h-7 rounded-full border-2 shrink-0 cursor-pointer ${
                          drawColor === col ? 'border-white scale-115' : 'border-white/50'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="relative z-20 px-3 pb-3 space-y-2 mt-auto">
                  {filterBarOpen && (
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                      {(Object.keys(FILTER_CSS) as FilterPreset[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => cycleFilter(key)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer ${
                            currentSlide.filter === key
                              ? 'bg-white text-black'
                              : 'bg-black/60 backdrop-blur-xs text-white border border-white/20'
                          }`}
                        >
                          {FILTER_CSS[key].label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Quick Bottom Bar inside Canvas: Multi-Slide Strip + Photo/Tag Shortcuts */}
                  {!draggingItem && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {slides.map((sl, idx) => (
                          <div key={sl.uid} className="relative shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveSlideIdx(idx)}
                              className={`w-9 h-12 rounded-md overflow-hidden border-2 cursor-pointer ${
                                idx === safeIdx
                                  ? 'border-white'
                                  : 'border-white/30 opacity-75'
                              }`}
                            >
                              {sl.canvasBg !== 'photo' ? (
                                <div
                                  className="w-full h-full"
                                  style={{ background: STORY_CANVAS_GRADIENTS[sl.canvasBg].css }}
                                />
                              ) : (
                                <img
                                  src={sl.image}
                                  alt={`Slide ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </button>
                            {slides.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSlides((prev) => {
                                    const next = prev.filter((_, i) => i !== idx)
                                    setActiveSlideIdx((c) => Math.max(0, Math.min(c, next.length - 1)))
                                    return next
                                  })
                                }}
                                aria-label="Remove slide"
                                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center text-[10px] cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                        {slides.length < 6 && (
                            <button
                              type="button"
                              onClick={() =>
                                runWithMediaPermission(
                                  () => fileInputRef.current?.click(),
                                  'Allow TravelMate to access your media to add another story slide.'
                                )
                              }
                              aria-label="Add photo or video slide"
                              className="w-9 h-12 rounded-md border border-dashed border-white/50 bg-black/40 hover:bg-black/60 flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setStickerTab('mention')
                            setStickerDrawerOpen(true)
                          }}
                          className="px-2.5 py-1.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-[11px] font-semibold flex items-center gap-1 cursor-pointer border border-white/15"
                        >
                          <AtSign className="w-3.5 h-3.5 text-[#FCAF45]" />
                          <span>Tag</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStickerTab('location')
                            setStickerDrawerOpen(true)
                          }}
                          className="px-2.5 py-1.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-[11px] font-semibold flex items-center gap-1 cursor-pointer border border-white/15"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#E1306C]" />
                          <span>Place</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ================= TEXT COMPOSER OVERLAY (Aa) ================= */}
              {textModalOpen && (
                <div
                  onClick={commitTextOverlay}
                  className="absolute inset-0 z-40 bg-black/70 backdrop-blur-xs flex flex-col justify-between p-4"
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftAlign((a) =>
                            a === 'center' ? 'left' : a === 'left' ? 'right' : 'center'
                          )
                        }
                        className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center cursor-pointer"
                      >
                        {draftAlign === 'left' ? (
                          <AlignLeft className="w-4 h-4" />
                        ) : draftAlign === 'right' ? (
                          <AlignRight className="w-4 h-4" />
                        ) : (
                          <AlignCenter className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDraftBgMode((m) =>
                            m === 'none' ? 'solid' : m === 'solid' ? 'translucent' : 'none'
                          )
                        }
                        className="px-3 h-9 rounded-full bg-white/15 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Type className="w-3.5 h-3.5" />
                        <span className="capitalize">{draftBgMode}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={commitTextOverlay}
                      className="px-4 h-9 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>

                  {/* Centered Editable Input */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex-1 flex items-center justify-center"
                  >
                    <textarea
                      autoFocus
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Type something..."
                      rows={3}
                      style={{
                        color:
                          draftBgMode === 'solid' && draftColor === '#FFFFFF'
                            ? '#111111'
                            : draftColor,
                        textShadow:
                          draftFontStyle === 'neon'
                            ? `0 0 14px ${draftColor}`
                            : 'none',
                      }}
                      className={`w-full max-w-[90%] px-4 py-2 rounded-xl text-2xl outline-none resize-none ${getTextStickerClasses(
                        draftFontStyle
                      )} ${
                        draftBgMode === 'solid'
                          ? draftColor === '#FFFFFF'
                            ? 'bg-white'
                            : 'bg-black/85'
                          : draftBgMode === 'translucent'
                            ? 'bg-black/45'
                            : 'bg-transparent'
                      } ${
                        draftAlign === 'left'
                          ? 'text-left'
                          : draftAlign === 'right'
                            ? 'text-right'
                            : 'text-center'
                      }`}
                    />
                  </div>

                  {/* Font Style Pills + Color Swatches */}
                  <div onClick={(e) => e.stopPropagation()} className="space-y-3">
                    <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar">
                      {FONT_STYLES.map((fs) => (
                        <button
                          key={fs.id}
                          type="button"
                          onClick={() => setDraftFontStyle(fs.id)}
                          className={`px-3 py-1 rounded-full text-xs shrink-0 cursor-pointer ${
                            draftFontStyle === fs.id
                              ? 'bg-white text-black font-bold'
                              : 'bg-white/15 text-white'
                          }`}
                        >
                          {fs.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
                      {TEXT_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setDraftColor(col)}
                          className={`w-7 h-7 rounded-full border-2 shrink-0 cursor-pointer ${
                            draftColor === col ? 'border-white scale-115' : 'border-white/40'
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ================= INSTAGRAM STICKER DRAWER SHEET ================= */}
              {stickerDrawerOpen && (
                <div
                  onClick={() => setStickerDrawerOpen(false)}
                  className="absolute inset-0 z-40 bg-black/55 backdrop-blur-md flex flex-col justify-end"
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="bg-[#1C1C1E]/95 border-t border-white/15 rounded-t-3xl max-h-[82%] flex flex-col overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {stickerTab !== 'menu' && (
                          <button
                            type="button"
                            onClick={() => setStickerTab('menu')}
                            className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                        )}
                        <span className="text-sm font-bold capitalize">
                          {stickerTab === 'menu'
                            ? 'Stickers'
                            : stickerTab === 'mention'
                              ? 'Tag Friends'
                              : stickerTab}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {stickerTab === 'mention' && currentSlide.taggedFriends.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setStickerDrawerOpen(false)}
                            className="px-3 h-8 rounded-full bg-[#0095F6] text-white text-xs font-bold cursor-pointer"
                          >
                            Done
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setStickerDrawerOpen(false)}
                          className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="p-4 overflow-y-auto space-y-4">
                      {stickerTab === 'menu' && (
                        <>
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setLocQuery('')
                                setLocResults([])
                                setLocSearchError(false)
                                setLocGpsError(null)
                                setStickerTab('location')
                              }}
                              className="p-3 rounded-xl bg-white text-[#262626] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-95"
                            >
                              <MapPin className="w-4 h-4 text-[#E1306C]" />
                              <span>LOCATION</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setStickerTab('mention')}
                              className="p-3 rounded-xl bg-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-95"
                            >
                              <AtSign className="w-4 h-4 text-[#F77737]" />
                              <span className="bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] bg-clip-text text-transparent">
                                MENTION
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setStickerTab('music')}
                              className="p-3 rounded-xl bg-gradient-to-r from-[#833AB4] to-[#E1306C] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Music className="w-4 h-4" />
                              <span>MUSIC</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setStickerTab('poll')}
                              className="p-3 rounded-xl bg-[#2C2C2E] border border-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <BarChart2 className="w-4 h-4 text-[#0095F6]" />
                              <span>POLL</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => applyTimeBadge('time')}
                              className="p-2.5 rounded-xl bg-[#2C2C2E] border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Clock className="w-4 h-4 text-sky-400" />
                              <span>TIME STAMP</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setStickerTab('backdrop')}
                              className="p-2.5 rounded-xl bg-[#2C2C2E] border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Palette className="w-4 h-4 text-amber-400" />
                              <span>CANVAS COLOR</span>
                            </button>
                          </div>

                          <div>
                            <div className="text-[11px] font-semibold text-white/60 mb-2">
                              Travel &amp; Mood Stickers
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {QUICK_EMOJI_STICKERS.map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => {
                                    updateCurrentSlide((s) => ({
                                      ...s,
                                      stickerOverlay: st,
                                      stickerPos: s.stickerPos || { xPct: 50, yPct: 38 },
                                    }))
                                    setStickerDrawerOpen(false)
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </div>
                        </>
                      )}

                      {stickerTab === 'location' && (
                        <div className="space-y-3">
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <input
                                value={locQuery}
                                onChange={(e) => setLocQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    if (locResults.length > 0) {
                                      applyLocationSticker(formatLocationLabel(locResults[0]))
                                    } else {
                                      applyLocationSticker(locQuery)
                                    }
                                  }
                                }}
                                placeholder="Search location"
                                aria-label="Search location"
                                className="w-full h-10 pl-3 pr-9 rounded-xl bg-white/10 border border-white/15 text-xs text-white outline-none focus:border-[#0095F6]"
                              />
                              {searchingLocations ? (
                                <Loader2 className="w-4 h-4 text-[#0095F6] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                              ) : locQuery ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLocQuery('')
                                    setLocResults([])
                                    setLocSearchError(false)
                                  }}
                                  aria-label="Clear location search"
                                  className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => applyLocationSticker(locQuery)}
                              disabled={!locQuery.trim()}
                              className="px-4 h-10 rounded-xl bg-[#0095F6] disabled:opacity-40 text-xs font-bold cursor-pointer disabled:cursor-default"
                            >
                              Add
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={handleUseCurrentLocation}
                            disabled={locGpsLoading}
                            className="w-full px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-left text-xs font-semibold flex items-center gap-2.5 text-sky-300 cursor-pointer disabled:opacity-60"
                          >
                            {locGpsLoading ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <LocateFixed className="w-4 h-4 shrink-0" />
                            )}
                            <span>
                              {locGpsLoading ? 'Detecting current location…' : 'Use current location'}
                            </span>
                          </button>

                          {locGpsError && (
                            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/25 text-[11px] text-rose-200">
                              {locGpsError}
                            </div>
                          )}

                          <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
                            {locResults.length > 0 ? (
                              locResults.map((item) => {
                                const label = formatLocationLabel(item)
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => applyLocationSticker(label)}
                                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/15 text-left text-xs flex items-start gap-2.5 cursor-pointer"
                                  >
                                    <MapPin className="w-4 h-4 text-[#E1306C] shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                      <div className="font-semibold text-white truncate">
                                        {item.name}
                                      </div>
                                      {item.subtitle && item.subtitle !== 'Map Place' && (
                                        <div className="text-[11px] text-white/60 truncate">
                                          {item.subtitle}
                                        </div>
                                      )}
                                    </div>
                                  </button>
                                )
                              })
                            ) : locSearchError ? (
                              <div className="py-6 text-center text-xs text-white/60">
                                Couldn&apos;t load locations. Check your connection or tap Add.
                              </div>
                            ) : locQuery.trim().length >= 2 && !searchingLocations ? (
                              <div className="py-6 text-center text-xs text-white/60">
                                No locations found for “{locQuery.trim()}”
                              </div>
                            ) : !searchingLocations ? (
                              <div className="py-6 text-center text-xs text-white/60">
                                Type a city, place, or landmark to search
                              </div>
                            ) : null}
                          </div>
                        </div>
                      )}

                      {stickerTab === 'mention' && (
                        <div className="space-y-3">
                          {currentSlide.taggedFriends.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {currentSlide.taggedFriends.map((tag) => (
                                <button
                                  key={tag.id}
                                  type="button"
                                  onClick={() =>
                                    updateCurrentSlide((s) => ({
                                      ...s,
                                      taggedFriends: s.taggedFriends.filter((m) => m.id !== tag.id),
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[#262626] text-[11px] font-bold cursor-pointer hover:bg-white/90"
                                >
                                  <span>{tag.handle}</span>
                                  <X className="w-3 h-3" />
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="relative">
                            <input
                              value={mentionQuery}
                              onChange={(e) => setMentionQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && friendCandidates.length > 0) {
                                  addMentionSticker(friendCandidates[0])
                                }
                              }}
                              placeholder="Search TravelMate users"
                              aria-label="Search TravelMate users"
                              className="w-full h-10 pl-3 pr-9 rounded-xl bg-white/10 border border-white/15 text-xs text-white outline-none focus:border-[#0095F6]"
                            />
                            {searchingTags ? (
                              <Loader2 className="w-4 h-4 text-[#0095F6] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                            ) : mentionQuery ? (
                              <button
                                type="button"
                                onClick={() => setMentionQuery('')}
                                aria-label="Clear search"
                                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                          </div>
                          <div className="space-y-1.5">
                            {friendCandidates.length > 0 ? (
                              friendCandidates.map((cand) => {
                                const already = currentSlide.taggedFriends.some(
                                  (m) =>
                                    (cand.uid && m.uid === cand.uid) ||
                                    m.handle.toLowerCase() === cand.handle.toLowerCase()
                                )
                                return (
                                  <button
                                    key={cand.uid}
                                    type="button"
                                    onClick={() => addMentionSticker(cand)}
                                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/15 flex items-center justify-between gap-3 text-xs cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <img
                                        src={cand.avatarUrl || DEFAULT_PROFILE_AVATAR}
                                        alt={cand.name}
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                                        }}
                                        className="w-9 h-9 rounded-full object-cover bg-white/10 shrink-0"
                                      />
                                      <div className="text-left min-w-0">
                                        <div className="font-bold text-white truncate">
                                          {cand.handle}
                                        </div>
                                        <div className="text-[11px] text-white/60 truncate">
                                          {cand.name}
                                        </div>
                                      </div>
                                    </div>
                                    {already ? (
                                      <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1 shrink-0">
                                        <Check className="w-3.5 h-3.5" /> Tagged
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-semibold text-[#0095F6] shrink-0">
                                        + Tag
                                      </span>
                                    )}
                                  </button>
                                )
                              })
                            ) : tagSearchError ? (
                              <div className="py-6 text-center space-y-2">
                                <div className="text-xs text-white/60">
                                  Couldn&apos;t load TravelMate accounts
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setTagRetryNonce((n) => n + 1)}
                                  className="px-3 py-1.5 rounded-lg bg-[#0095F6] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Retry
                                </button>
                              </div>
                            ) : !searchingTags ? (
                              <div className="py-6 text-center text-xs text-white/60">
                                {mentionQuery.trim()
                                  ? `No TravelMate accounts found for “${mentionQuery.trim()}”`
                                  : 'No other TravelMate accounts found'}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      )}

                      {stickerTab === 'music' && (
                        <div className="space-y-3">
                          {currentSlide.music && (
                            <div className="flex items-center justify-between gap-2 pb-1">
                              <span className="text-[11px] text-white/70">
                                Sticker style:
                              </span>
                              <div className="flex gap-1.5">
                                {(['card', 'pill', 'minimal'] as const).map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() =>
                                      updateCurrentSlide((s) => ({ ...s, musicStyle: st }))
                                    }
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize cursor-pointer ${
                                      currentSlide.musicStyle === st
                                        ? 'bg-white text-black'
                                        : 'bg-white/10 text-white'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <MusicPickerPanel
                            selected={currentSlide.music}
                            onSelect={(track) => {
                              updateCurrentSlide((s) => ({
                                ...s,
                                music: track,
                                musicPos: s.musicPos || { xPct: 50, yPct: 24 },
                              }))
                              if (track) setMusicMuted(false)
                            }}
                            defaultClipSec={15}
                          />
                        </div>
                      )}

                      {stickerTab === 'poll' && (
                        <div className="space-y-3">
                          <input
                            value={pollQ}
                            onChange={(e) => setPollQ(e.target.value)}
                            placeholder="Ask a question..."
                            maxLength={80}
                            className="w-full h-10 px-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={pollA}
                              onChange={(e) => setPollA(e.target.value)}
                              placeholder="Option 1"
                              maxLength={28}
                              className="h-10 px-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white outline-none"
                            />
                            <input
                              value={pollB}
                              onChange={(e) => setPollB(e.target.value)}
                              placeholder="Option 2"
                              maxLength={28}
                              className="h-10 px-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={applyPollSticker}
                            className="w-full h-10 rounded-xl bg-[#0095F6] text-white text-xs font-bold cursor-pointer"
                          >
                            Add Poll to Story
                          </button>
                        </div>
                      )}

                      {stickerTab === 'backdrop' && (
                        <div className="grid grid-cols-3 gap-2">
                          {(Object.keys(STORY_CANVAS_GRADIENTS) as StoryCanvasBg[]).map(
                            (bgKey) => (
                              <button
                                key={bgKey}
                                type="button"
                                onClick={() => {
                                  updateCurrentSlide((s) => ({ ...s, canvasBg: bgKey }))
                                  setStickerDrawerOpen(false)
                                }}
                                className={`h-16 rounded-xl border-2 flex items-center justify-center text-xs font-bold cursor-pointer ${
                                  currentSlide.canvasBg === bgKey
                                    ? 'border-white'
                                    : 'border-white/20'
                                }`}
                                style={{ background: STORY_CANVAS_GRADIENTS[bgKey].css }}
                              >
                                {STORY_CANVAS_GRADIENTS[bgKey].label}
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ================= INSTAGRAM BOTTOM SHARE BAR ================= */}
          {!drawMode && !textModalOpen && (
            <footer className="w-full max-w-md px-3 py-3 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handlePublish('Public')}
                className="flex-1 h-11 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <img
                  src={viewerAvatar || DESTINATION_COVERS.defaultMountain}
                  alt="You"
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover border border-white/40 shrink-0"
                />
                <span className="truncate">Your story</span>
              </button>

              <button
                type="button"
                onClick={() => handlePublish('Friends')}
                className="flex-1 h-11 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <span className="w-6 h-6 rounded-full bg-[#1ED760] text-white flex items-center justify-center shrink-0">
                  <Star className="w-3.5 h-3.5 fill-white" />
                </span>
                <span className="truncate">Close Friends</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  runWithMediaPermission(
                    () => fileInputRef.current?.click(),
                    'Allow TravelMate to access your media to add to your story.'
                  )
                }
                aria-label="Add photo or video"
                title="Add Photo or Video"
                className="w-11 h-11 rounded-full bg-[#0095F6] hover:brightness-110 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-md"
              >
                <ImagePlus className="w-5 h-5" />
              </button>
            </footer>
          )}
        </div>
      )}
    </div>
  )
}
