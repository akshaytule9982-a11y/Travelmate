import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Crosshair,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  MessageCircle,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  Sliders,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import MusicPickerPanel from './MusicPickerPanel'
import {
  FILTER_CSS,
  compressImageFile,
  createReel,
  extractVideoFrameAtTime,
  extractVideoPosterFrame,
  formatMusicClipLabel,
  formatSecToMMSS,
  saveVideoBlobToIdb,
  type AudiencePreset,
  type FilterPreset,
  type MusicTrackInfo,
  type ReelCategory,
} from '../lib/createStore'
import { fetchFollowLists, isSeedTravelerUid, loadLocalFollowState, type FollowUserEntry } from '../lib/followList'
import { musicPlayer } from '../lib/musicPlayer'
import { runWithMediaPermission } from '../lib/permissions'
import { buildVideoFromPhotosAndMusic } from '../lib/photoVideoBuilder'
import { fetchFriendsList, loadLocalFriendsList, type TravelMateFriend } from '../lib/sharedFeed'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

type ComposerStep = 'media' | 'edit' | 'share'
type EditTool = null | 'audio' | 'filter' | 'trim' | 'cover' | 'photos'

interface ReelComposerModalProps {
  open: boolean
  viewerUid?: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  prefillPhotos?: string[]
  prefillLocation?: string
  prefillCaption?: string
  prefillMusic?: MusicTrackInfo
  onClose: () => void
  onPublished: (reelId: string) => void
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]+/g) || []
  const seen = new Set<string>()
  const out: string[] = []
  for (const tag of matches) {
    const key = tag.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(tag)
    }
    if (out.length >= 12) break
  }
  return out
}

function inferCategoryFromCaption(text: string, location: string): ReelCategory {
  const hay = `${text} ${location}`.toLowerCase()
  if (/(temple|ghat|shrine|sacred|kedarnath|badrinath|varanasi)/.test(hay)) return 'Temples'
  if (/(beach|goa|coast|sea|ocean|island|amalfi|bali|maldives)/.test(hay)) return 'Beaches'
  if (/(food|cafe|coffee|street\s*food|meal|dinner|ramen|bakery)/.test(hay)) return 'Food'
  if (/(wildlife|safari|forest|jungle|tiger|bird|nature)/.test(hay)) return 'Wildlife'
  if (/(city|tokyo|dubai|paris|london|night|skyline|street)/.test(hay)) return 'City Life'
  if (/(trek|hike|camp|bike|road\s*trip|raft|climb)/.test(hay)) return 'Adventure'
  return 'Mountains'
}

function formatLocationLabel(item: { name?: string; subtitle?: string }): string {
  const name = String(item.name || '').trim()
  const subtitle = String(item.subtitle || '').trim()
  if (!name) return subtitle
  if (!subtitle || subtitle.toLowerCase().includes(name.toLowerCase())) return name
  const firstSub = subtitle.split(',')[0].trim()
  if (firstSub && firstSub.toLowerCase() !== name.toLowerCase()) {
    return `${name}, ${firstSub}`
  }
  return name
}

export function ReelComposerModal({
  open,
  viewerUid,
  authorName,
  authorHandle,
  authorAvatar,
  prefillPhotos,
  prefillLocation,
  prefillCaption,
  prefillMusic,
  onClose,
  onPublished,
}: ReelComposerModalProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const previewVideoRef = useRef<HTMLVideoElement | null>(null)

  const [step, setStep] = useState<ComposerStep>('media')
  const [activeTool, setActiveTool] = useState<EditTool>(null)

  // Media state (NO fake defaults!)
  const [mediaType, setMediaType] = useState<'video' | 'photo-reel'>('video')
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null)
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [frames, setFrames] = useState<string[]>([])
  const [coverFrame, setCoverFrame] = useState<string>('')
  const [durationSec, setDurationSec] = useState<number>(15)
  const [trimStartSec, setTrimStartSec] = useState<number>(0)
  const [trimEndSec, setTrimEndSec] = useState<number>(15)
  const [coverTimeSec, setCoverTimeSec] = useState<number>(0)
  const [capturingCover, setCapturingCover] = useState(false)
  const [previewFrameIdx, setPreviewFrameIdx] = useState(0)

  // Edit state
  const [filter, setFilter] = useState<FilterPreset>('original')
  const [music, setMusic] = useState<MusicTrackInfo | undefined>(undefined)
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(true)
  const [buildingVideo, setBuildingVideo] = useState(false)
  const [buildProgress, setBuildProgress] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  // Share sheet state (Instagram-style, zero title/theme!)
  const [caption, setCaption] = useState('')
  const [location, setLocation] = useState('')
  const [locDropdownOpen, setLocDropdownOpen] = useState(false)
  const [locResults, setLocResults] = useState<
    Array<{ name: string; subtitle?: string; lat: number; lng: number }>
  >([])
  const [locSearching, setLocSearching] = useState(false)
  const [locGpsLoading, setLocGpsLoading] = useState(false)

  const [taggedPeople, setTaggedPeople] = useState<string[]>([])
  const [openShareRow, setOpenShareRow] = useState<null | 'tag' | 'music' | 'location'>(null)
  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>([])
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>([])
  const [personInput, setPersonInput] = useState('')
  const [tagDirectoryAccounts, setTagDirectoryAccounts] = useState<
    Array<{ uid: string; handle: string; name: string; avatarUrl?: string; location?: string }>
  >([])
  const [searchingTags, setSearchingTags] = useState(false)
  const [tagSearchError, setTagSearchError] = useState(false)
  const [tagRetryNonce, setTagRetryNonce] = useState(0)

  const [audience, setAudience] = useState<AudiencePreset>('Public')
  const [allowComments, setAllowComments] = useState(true)
  const [publishing, setPublishing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadingMedia, setLoadingMedia] = useState(false)

  // Reset / apply prefill whenever modal opens
  useEffect(() => {
    if (!open) {
      musicPlayer.stop()
      return
    }
    setError(null)
    setPublishing(false)
    setActiveTool(null)
    setOpenShareRow(null)
    setFilter('original')
    setIsPlaying(true)
    setIsMuted(true)
    setAudience('Public')
    setAllowComments(true)
    setTaggedPeople([])
    setPersonInput('')
    setLocation(prefillLocation || '')
    setCaption(prefillCaption || '')
    setMusic(prefillMusic)
    setCoverFrame('')
    setCoverTimeSec(0)
    setPreviewFrameIdx(0)
    setVideoBlob(null)
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })

    if (prefillPhotos && prefillPhotos.length > 0) {
      setMediaType('photo-reel')
      setFrames(prefillPhotos)
      setCoverFrame(prefillPhotos[0])
      const dur = Math.max(8, Math.min(30, prefillPhotos.length * 4))
      setDurationSec(dur)
      setTrimStartSec(0)
      setTrimEndSec(dur)
      setStep('edit')
    } else {
      setMediaType('video')
      setFrames([])
      setDurationSec(15)
      setTrimStartSec(0)
      setTrimEndSec(15)
      setStep('media')
    }
  }, [open, prefillPhotos, prefillLocation, prefillCaption, prefillMusic])

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl)
    }
  }, [videoUrl])

  // Load real TravelMate friends & following for tagging
  useEffect(() => {
    if (!open) return
    setFriendsList(loadLocalFriendsList(viewerUid))
    setFollowingList(loadLocalFollowState(viewerUid).following)
    if (!viewerUid || viewerUid === 'guest') return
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
  }, [open, viewerUid])

  // Search authentic TravelMate accounts whenever Tag People is open
  useEffect(() => {
    if (!open || openShareRow !== 'tag') return
    let active = true
    const timer = window.setTimeout(() => {
      setSearchingTags(true)
      setTagSearchError(false)
      searchTravelMateAccounts(personInput.trim(), viewerUid)
        .then((accounts) => {
          if (!active) return
          setTagDirectoryAccounts(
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
          setTagDirectoryAccounts([])
          setTagSearchError(true)
        })
        .finally(() => {
          if (active) setSearchingTags(false)
        })
    }, 200)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [open, openShareRow, personInput, viewerUid, tagRetryNonce])

  const tagCandidates = useMemo(() => {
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
      if (!uid || uid === viewerUid || isSeedTravelerUid(uid) || map.has(uid)) return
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

    for (const f of friendsList) addCandidate(f)
    for (const fol of followingList) {
      if (fol.isPublicFigure) continue
      addCandidate(fol)
    }
    for (const acc of tagDirectoryAccounts) addCandidate(acc)

    const q = personInput.trim().toLowerCase().replace(/^@+/, '')
    const all = Array.from(map.values())
    if (!q) return all
    return all.filter((x) =>
      `${x.uid} ${x.handle} ${x.name} ${x.location || ''}`.toLowerCase().includes(q)
    )
  }, [friendsList, followingList, tagDirectoryAccounts, personInput, viewerUid])

  // Live location autocomplete
  useEffect(() => {
    if (!open || !locDropdownOpen) return
    const q = location.trim()
    if (q.length < 2) {
      setLocResults([])
      setLocSearching(false)
      return
    }
    const controller = new AbortController()
    let active = true
    setLocSearching(true)
    const timer = window.setTimeout(() => {
      fetch(`/api/nav/search?q=${encodeURIComponent(q)}&limit=12&all=1`, {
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
        })
        .finally(() => {
          if (active) setLocSearching(false)
        })
    }, 220)
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, location, locDropdownOpen])

  // Photo reel preview cycling
  useEffect(() => {
    if (!open || step !== 'edit' || mediaType !== 'photo-reel' || frames.length <= 1 || !isPlaying) {
      return
    }
    const timer = window.setInterval(() => {
      setPreviewFrameIdx((prev) => (prev + 1) % frames.length)
    }, 2400)
    return () => window.clearInterval(timer)
  }, [open, step, mediaType, frames.length, isPlaying])

  // Sync HTML5 video play/pause/mute and trim bounds
  useEffect(() => {
    const v = previewVideoRef.current
    if (!v || !open || step !== 'edit') return
    v.muted = isMuted
    if (isPlaying) {
      void v.play().catch(() => {})
    } else {
      v.pause()
    }
  }, [open, step, isPlaying, isMuted, videoUrl])

  // Sync selected soundtrack playback with preview mute/play
  useEffect(() => {
    if (!open || step !== 'edit' || !music || isMuted || !isPlaying) {
      musicPlayer.stop()
      return
    }
    void musicPlayer.play(music)
    return () => musicPlayer.stop()
  }, [open, step, music, isMuted, isPlaying])

  if (!open) return null

  const hasMedia = mediaType === 'video' ? Boolean(videoBlob || videoUrl) : frames.length > 0
  const parsedHashtags = extractHashtags(caption)

  const handleVideoFile = async (file: File | undefined) => {
    if (!file) return
    setLoadingMedia(true)
    setError(null)
    try {
      if (videoUrl) URL.revokeObjectURL(videoUrl)
      const nextUrl = URL.createObjectURL(file)
      setVideoUrl(nextUrl)
      setVideoBlob(file)
      setMediaType('video')
      const { posterDataUrl, durationSec: dur } = await extractVideoPosterFrame(file, 90)
      const safeDur = Math.max(1, Math.min(90, dur))
      setFrames([posterDataUrl])
      setCoverFrame(posterDataUrl)
      setDurationSec(safeDur)
      setTrimStartSec(0)
      setTrimEndSec(safeDur)
      setCoverTimeSec(Math.min(0.5, safeDur / 3))
      setStep('edit')
      setActiveTool(null)
    } catch {
      setError('Could not load video file.')
    } finally {
      setLoadingMedia(false)
    }
  }

  const handlePhotoFiles = async (files: FileList | File[] | null, append = false) => {
    if (!files || files.length === 0) return
    setLoadingMedia(true)
    setError(null)
    try {
      const existing = append && mediaType === 'photo-reel' ? frames : []
      const remaining = Math.max(0, 10 - existing.length)
      if (remaining === 0) {
        setError('Maximum 10 photos allowed.')
        return
      }
      const picked = Array.from(files).slice(0, remaining)
      const encoded = await Promise.all(picked.map((f) => compressImageFile(f, 1080, 0.82)))
      const nextFrames = [...existing, ...encoded]
      setMediaType('photo-reel')
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl)
        setVideoUrl(null)
      }
      setVideoBlob(null)
      setFrames(nextFrames)
      if (!coverFrame || !append) setCoverFrame(nextFrames[0])
      const dur = Math.max(6, Math.min(30, nextFrames.length * 4))
      setDurationSec(dur)
      setTrimStartSec(0)
      setTrimEndSec(dur)
      setPreviewFrameIdx(0)
      setStep('edit')
      if (!append) setActiveTool(null)
    } catch {
      setError('Could not load selected photos.')
    } finally {
      setLoadingMedia(false)
    }
  }

  const handleDropFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const first = files[0]
    const isVid = first.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|ogv|3gp)$/i.test(first.name)
    if (isVid) {
      void handleVideoFile(first)
    } else {
      void handlePhotoFiles(files, false)
    }
  }

  const handleCaptureCoverFrame = async () => {
    if (!videoBlob) return
    setCapturingCover(true)
    try {
      const frame = await extractVideoFrameAtTime(videoBlob, coverTimeSec)
      if (frame) {
        setCoverFrame(frame)
        setFrames((prev) => (prev.length > 0 ? [frame, ...prev.slice(1)] : [frame]))
      } else {
        setError('Could not capture frame.')
      }
    } finally {
      setCapturingCover(false)
    }
  }

  const handleCustomCoverUpload = async (file: File | undefined) => {
    if (!file) return
    try {
      const encoded = await compressImageFile(file, 960, 0.82)
      setCoverFrame(encoded)
    } catch {
      setError('Could not load cover image.')
    }
  }

  const handleBuildPhotoReelVideo = async () => {
    if (!music) {
      setError('Select audio first.')
      return
    }
    if (frames.length === 0) {
      setError('Add at least 1 photo first.')
      return
    }
    setBuildingVideo(true)
    setBuildProgress(0)
    setError(null)
    try {
      const built = await buildVideoFromPhotosAndMusic({
        photos: frames,
        music,
        filterCss: FILTER_CSS[filter]?.css || 'none',
        aspectRatio: '4:5',
        onProgress: setBuildProgress,
      })
      if (videoUrl) URL.revokeObjectURL(videoUrl)
      setVideoUrl(built.objectUrl)
      setVideoBlob(built.blob)
      setMediaType('video')
      if (!coverFrame) setCoverFrame(built.posterDataUrl)
      setDurationSec(built.durationSec)
      setTrimStartSec(0)
      setTrimEndSec(built.durationSec)
      setActiveTool(null)
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Could not create video.')
    } finally {
      setBuildingVideo(false)
    }
  }

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Location unavailable on this device.')
      return
    }
    setLocGpsLoading(true)
    setError(null)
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
          setLocation(label)
          setLocDropdownOpen(false)
        } catch {
          setError('Could not detect current location.')
        } finally {
          setLocGpsLoading(false)
        }
      },
      () => {
        setError('Location permission denied.')
        setLocGpsLoading(false)
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const toggleTagPerson = (handle: string) => {
    const clean = handle.startsWith('@') ? handle : `@${handle.replace(/^@+/, '')}`
    if (clean === '@') return
    setTaggedPeople((prev) =>
      prev.some((p) => p.toLowerCase() === clean.toLowerCase())
        ? prev.filter((p) => p.toLowerCase() !== clean.toLowerCase())
        : [...prev, clean]
    )
  }

  const handleShare = async () => {
    if (!hasMedia) {
      setError('Select a video or photos first.')
      return
    }
    setPublishing(true)
    setError(null)
    try {
      let videoIdbKey: string | undefined
      if (mediaType === 'video' && videoBlob) {
        videoIdbKey = `reel_vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        await saveVideoBlobToIdb(videoIdbKey, videoBlob)
      }

      const finalCover = coverFrame || frames[0] || ''
      const finalFrames =
        finalCover
          ? [finalCover, ...frames.filter((f) => f !== finalCover)]
          : frames

      const trimmedDuration = Math.max(1, trimEndSec - trimStartSec)
      const created = createReel({
        authorId: viewerUid || 'guest',
        authorName,
        authorHandle,
        authorAvatar,
        title: '',
        caption: caption.trim(),
        location: location.trim(),
        category: inferCategoryFromCaption(caption, location),
        hashtags: parsedHashtags,
        taggedPeople: taggedPeople.length > 0 ? taggedPeople : undefined,
        mediaType,
        videoIdbKey,
        coverFrame: finalCover || undefined,
        frames: finalFrames,
        filter,
        durationSec: trimmedDuration,
        trimStartSec,
        trimEndSec,
        music,
        audience,
        allowComments,
      })

      musicPlayer.stop()
      onPublished(created.id)
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Failed to post reel. Try again.')
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1060] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!publishing) {
          musicPlayer.stop()
          onClose()
        }
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-[460px] h-[100dvh] sm:h-[88vh] sm:max-h-[780px] sm:rounded-3xl overflow-hidden flex flex-col shadow-2xl ${
          step === 'share'
            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
            : 'bg-[#090A0D] text-white'
        }`}
      >
        {/* Top Navigation Bar */}
        <header
          className={`h-14 px-3 flex items-center justify-between border-b shrink-0 ${
            step === 'share'
              ? 'border-slate-100 dark:border-slate-800'
              : 'border-white/10'
          }`}
        >
          <button
            type="button"
            disabled={publishing}
            onClick={() => {
              if (step === 'share') setStep('edit')
              else if (step === 'edit') setStep('media')
              else {
                musicPlayer.stop()
                onClose()
              }
            }}
            aria-label={step === 'media' ? 'Close' : 'Back'}
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
              step === 'share'
                ? 'hover:bg-slate-100 dark:hover:bg-slate-800'
                : 'hover:bg-white/10'
            }`}
          >
            {step === 'media' ? <X className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
          </button>

          <h2 className="text-[15px] font-bold tracking-tight">
            {step === 'media' ? 'New reel' : step === 'edit' ? 'Edit reel' : 'New reel'}
          </h2>

          {step === 'edit' ? (
            <button
              type="button"
              onClick={() => {
                setActiveTool(null)
                musicPlayer.stop()
                setStep('share')
              }}
              className="px-3.5 h-9 rounded-full bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
            >
              Next
            </button>
          ) : step === 'share' ? (
            <button
              type="button"
              disabled={publishing || !hasMedia}
              onClick={() => void handleShare()}
              className="px-4 h-9 rounded-full bg-[#0072FF] text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {publishing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{publishing ? 'Sharing' : 'Share'}</span>
            </button>
          ) : (
            <div className="w-10" />
          )}
        </header>

        {/* Hidden File Inputs */}
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            void handleVideoFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handlePhotoFiles(e.target.files, step === 'edit' && mediaType === 'photo-reel')
            e.target.value = ''
          }}
        />
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleCustomCoverUpload(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        {/* Error Strip */}
        {error && (
          <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-rose-500 text-xs font-medium flex items-center justify-between gap-2 shrink-0">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* STEP 1: MEDIA PICKER (zero default/fake media) */}
        {step === 'media' && (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setIsDragging(false)
              handleDropFiles(e.dataTransfer.files)
            }}
            className="flex-1 flex flex-col items-center justify-center p-6"
          >
            <div
              className={`w-full max-w-[300px] aspect-[9/14] rounded-3xl border-2 border-dashed flex flex-col items-center justify-center gap-5 p-6 text-center transition-colors ${
                isDragging
                  ? 'border-[#00C6FF] bg-[#0072FF]/10'
                  : 'border-white/20 bg-white/[0.03]'
              }`}
            >
              {loadingMedia ? (
                <Loader2 className="w-8 h-8 animate-spin text-[#00C6FF]" />
              ) : (
                <>
                  <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center">
                    <Film className="w-8 h-8 text-white" />
                  </div>
                  <div className="space-y-3 w-full">
                    <button
                      type="button"
                      onClick={() =>
                        runWithMediaPermission(
                          () => videoInputRef.current?.click(),
                          'Allow TravelMate to access your videos to create a reel.'
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl bg-[#0072FF] hover:bg-[#0062db] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Select video</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runWithMediaPermission(
                          () => photoInputRef.current?.click(),
                          'Allow TravelMate to access your photos to create a reel.'
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4" />
                      <span>Select photos</span>
                    </button>
                  </div>
                  <div className="text-[11px] text-white/50">
                    Videos up to 90s · Up to 10 photos
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: 9:16 EDIT & PREVIEW */}
        {step === 'edit' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Live 9:16 Stage */}
            <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden min-h-0">
              <div
                onClick={() => setIsPlaying((p) => !p)}
                className="relative h-full w-full max-w-[380px] bg-black overflow-hidden cursor-pointer"
              >
                {mediaType === 'video' && videoUrl ? (
                  <video
                    ref={previewVideoRef}
                    src={videoUrl}
                    playsInline
                    loop
                    muted={isMuted}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget
                      if (trimEndSec > trimStartSec && v.currentTime >= trimEndSec) {
                        v.currentTime = trimStartSec
                      }
                    }}
                    style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                    className="w-full h-full object-cover"
                  />
                ) : frames.length > 0 ? (
                  <img
                    src={frames[previewFrameIdx % frames.length]}
                    alt="Reel preview"
                    style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                    className="w-full h-full object-cover transition-opacity duration-300"
                  />
                ) : null}

                {/* Subtle play/mute controls on preview */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setIsMuted((m) => !m)
                  }}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/50 backdrop-blur-xs text-white flex items-center justify-center cursor-pointer"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                {!isPlaying && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-14 h-14 rounded-full bg-black/55 flex items-center justify-center">
                      <Play className="w-6 h-6 fill-current ml-0.5 text-white" />
                    </div>
                  </div>
                )}

                {music && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setActiveTool('audio')
                    }}
                    className="absolute top-3 left-3 max-w-[70%] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Music className="w-3 h-3 text-[#00C6FF] shrink-0" />
                    <span className="truncate">{music.title}</span>
                  </button>
                )}

                {/* Minimal Instagram bottom indicator */}
                <div className="absolute bottom-3 left-3 flex items-center gap-2 pointer-events-none">
                  <span className="px-2 py-0.5 rounded-md bg-black/55 text-[10px] font-semibold text-white/90 tabular-nums">
                    {formatSecToMMSS(Math.max(1, trimEndSec - trimStartSec))}
                  </span>
                  {filter !== 'original' && (
                    <span className="px-2 py-0.5 rounded-md bg-black/55 text-[10px] font-semibold text-white/90">
                      {FILTER_CSS[filter]?.label}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Active Tool Tray */}
            {activeTool && (
              <div className="bg-[#14161D] border-t border-white/10 p-3.5 max-h-[260px] overflow-y-auto shrink-0 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold capitalize">{activeTool}</span>
                  <button
                    type="button"
                    onClick={() => setActiveTool(null)}
                    className="text-xs font-semibold text-[#38BDF8] cursor-pointer"
                  >
                    Done
                  </button>
                </div>

                {activeTool === 'audio' && (
                  <div className="space-y-3">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-2 text-slate-900 dark:text-slate-100">
                      <MusicPickerPanel
                        selected={music}
                        onSelect={setMusic}
                        defaultClipSec={Math.max(10, Math.min(60, trimEndSec - trimStartSec))}
                      />
                    </div>
                    {mediaType === 'photo-reel' && music && frames.length > 0 && (
                      <button
                        type="button"
                        disabled={buildingVideo}
                        onClick={() => void handleBuildPhotoReelVideo()}
                        className="w-full min-h-[42px] rounded-xl bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {buildingVideo ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Building video {Math.round(buildProgress)}%</span>
                          </>
                        ) : (
                          <>
                            <Film className="w-4 h-4" />
                            <span>Use Video</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {activeTool === 'filter' && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {(Object.keys(FILTER_CSS) as FilterPreset[]).map((f) => {
                      const active = filter === f
                      const previewImg = coverFrame || frames[0]
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setFilter(f)}
                          className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <div
                            className={`w-14 h-16 rounded-xl overflow-hidden border-2 bg-slate-800 ${
                              active ? 'border-[#00C6FF]' : 'border-transparent'
                            }`}
                          >
                            {previewImg ? (
                              <img
                                src={previewImg}
                                alt={FILTER_CSS[f].label}
                                style={{ filter: FILTER_CSS[f].css }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-slate-700" />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              active ? 'text-[#38BDF8]' : 'text-white/75'
                            }`}
                          >
                            {FILTER_CSS[f].label}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}

                {activeTool === 'trim' && mediaType === 'video' && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between text-white/75 tabular-nums">
                      <span>Start {formatSecToMMSS(trimStartSec)}</span>
                      <span className="text-[#38BDF8] font-semibold">
                        Length {formatSecToMMSS(Math.max(1, trimEndSec - trimStartSec))}
                      </span>
                      <span>End {formatSecToMMSS(trimEndSec)}</span>
                    </div>
                    <div className="space-y-2">
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, trimEndSec - 1)}
                        value={trimStartSec}
                        onChange={(e) => {
                          const next = Number(e.target.value)
                          setTrimStartSec(next)
                          if (previewVideoRef.current) previewVideoRef.current.currentTime = next
                        }}
                        className="w-full accent-[#0072FF]"
                      />
                      <input
                        type="range"
                        min={Math.min(durationSec, trimStartSec + 1)}
                        max={Math.max(2, durationSec)}
                        value={trimEndSec}
                        onChange={(e) => setTrimEndSec(Number(e.target.value))}
                        className="w-full accent-[#0072FF]"
                      />
                    </div>
                  </div>
                )}

                {activeTool === 'cover' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-20 rounded-xl overflow-hidden bg-slate-800 border border-white/20 shrink-0">
                        {(coverFrame || frames[0]) && (
                          <img
                            src={coverFrame || frames[0]}
                            alt="Cover"
                            style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="flex-1 space-y-2">
                        {mediaType === 'video' && videoBlob && (
                          <>
                            <input
                              type="range"
                              min={0}
                              max={Math.max(1, durationSec)}
                              step={0.5}
                              value={coverTimeSec}
                              onChange={(e) => {
                                const t = Number(e.target.value)
                                setCoverTimeSec(t)
                                if (previewVideoRef.current) previewVideoRef.current.currentTime = t
                              }}
                              className="w-full accent-[#0072FF]"
                            />
                            <button
                              type="button"
                              disabled={capturingCover}
                              onClick={() => void handleCaptureCoverFrame()}
                              className="min-h-[34px] px-3 rounded-lg bg-white/15 text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5"
                            >
                              {capturingCover && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>Use frame ({formatSecToMMSS(coverTimeSec)})</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => coverInputRef.current?.click()}
                          className="min-h-[34px] px-3 rounded-lg bg-white/10 text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5 ml-1"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Add from gallery</span>
                        </button>
                      </div>
                    </div>

                    {mediaType === 'photo-reel' && frames.length > 1 && (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {frames.map((src, idx) => {
                          const selected = (coverFrame || frames[0]) === src
                          return (
                            <button
                              key={`${idx}-${src.slice(0, 18)}`}
                              type="button"
                              onClick={() => setCoverFrame(src)}
                              className={`w-12 h-16 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                selected ? 'border-[#00C6FF]' : 'border-transparent'
                              }`}
                            >
                              <img src={src} alt="" className="w-full h-full object-cover" />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTool === 'photos' && mediaType === 'photo-reel' && (
                  <div className="flex gap-2 overflow-x-auto pb-1 items-center">
                    {frames.map((src, idx) => (
                      <div
                        key={`${idx}-${src.slice(0, 18)}`}
                        className="relative w-14 h-20 rounded-xl overflow-hidden shrink-0 border border-white/15"
                      >
                        <img
                          src={src}
                          alt=""
                          style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                          className="w-full h-full object-cover"
                        />
                        {frames.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = frames.filter((_, i) => i !== idx)
                              setFrames(next)
                              if (coverFrame === src) setCoverFrame(next[0] || '')
                              setPreviewFrameIdx(0)
                            }}
                            aria-label="Remove photo"
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    {frames.length < 10 && (
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="w-14 h-20 rounded-xl border border-dashed border-white/30 flex items-center justify-center text-white/75 shrink-0 cursor-pointer"
                        aria-label="Add photos"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Bottom Tool Bar (Instagram-style icons) */}
            <div className="h-[68px] bg-[#0B0C10] border-t border-white/10 px-2 flex items-center justify-around shrink-0">
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'audio' ? null : 'audio'))}
                className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer min-w-[54px] ${
                  activeTool === 'audio' ? 'text-[#38BDF8]' : 'text-white/75'
                }`}
              >
                <Music className="w-5 h-5" />
                <span>Audio</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'filter' ? null : 'filter'))}
                className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer min-w-[54px] ${
                  activeTool === 'filter' ? 'text-[#38BDF8]' : 'text-white/75'
                }`}
              >
                <Sliders className="w-5 h-5" />
                <span>Filter</span>
              </button>

              {mediaType === 'video' ? (
                <button
                  type="button"
                  onClick={() => setActiveTool((t) => (t === 'trim' ? null : 'trim'))}
                  className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer min-w-[54px] ${
                    activeTool === 'trim' ? 'text-[#38BDF8]' : 'text-white/75'
                  }`}
                >
                  <Scissors className="w-5 h-5" />
                  <span>Trim</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTool((t) => (t === 'photos' ? null : 'photos'))}
                  className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer min-w-[54px] ${
                    activeTool === 'photos' ? 'text-[#38BDF8]' : 'text-white/75'
                  }`}
                >
                  <Layers className="w-5 h-5" />
                  <span>Photos</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'cover' ? null : 'cover'))}
                className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer min-w-[54px] ${
                  activeTool === 'cover' ? 'text-[#38BDF8]' : 'text-white/75'
                }`}
              >
                <ImageIcon className="w-5 h-5" />
                <span>Cover</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="flex flex-col items-center gap-1 text-[10px] font-semibold text-white/75 cursor-pointer min-w-[54px]"
              >
                {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: INSTAGRAM SHARE DETAILS SHEET (No Title / No Theme / All Real Data) */}
        {step === 'share' && (
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {/* Cover + Caption Row */}
            <div className="p-4 flex gap-3.5 items-start">
              <button
                type="button"
                onClick={() => {
                  setStep('edit')
                  setActiveTool('cover')
                }}
                className="relative w-[76px] h-[112px] rounded-xl overflow-hidden bg-slate-900 shrink-0 cursor-pointer group"
              >
                {(coverFrame || frames[0]) && (
                  <img
                    src={coverFrame || frames[0]}
                    alt="Reel cover"
                    style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 bg-black/65 py-1 text-[10px] font-semibold text-white text-center">
                  Edit cover
                </div>
              </button>

              <div className="flex-1 min-w-0">
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={5}
                  maxLength={2200}
                  placeholder="Write a caption..."
                  className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-slate-400"
                />
                {parsedHashtags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {parsedHashtags.map((tag) => (
                      <span key={tag} className="text-xs font-medium text-[#0072FF]">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Tag People Row (Real TravelMate accounts) */}
            <div className="px-4 py-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setOpenShareRow((r) => (r === 'tag' ? null : 'tag'))}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer min-h-[32px]"
              >
                <span className="flex items-center gap-3 text-sm font-medium">
                  <UserPlus className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  <span>Tag people</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-slate-500 truncate max-w-[50%]">
                  <span className="truncate">
                    {taggedPeople.length > 0 ? taggedPeople.join(', ') : ''}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </span>
              </button>

              {taggedPeople.length > 0 && openShareRow !== 'tag' && (
                <div className="flex flex-wrap gap-1.5 pl-8">
                  {taggedPeople.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => toggleTagPerson(h)}
                      className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0072FF] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{h}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}

              {openShareRow === 'tag' && (
                <div className="space-y-2.5 pt-1 pl-8">
                  {taggedPeople.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {taggedPeople.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => toggleTagPerson(h)}
                          className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0072FF] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{h}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    value={personInput}
                    onChange={(e) => setPersonInput(e.target.value)}
                    placeholder="Search TravelMate username..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
                  />
                  {searchingTags ? (
                    <div className="py-2 flex items-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Searching...</span>
                    </div>
                  ) : tagCandidates.length > 0 ? (
                    <div className="max-h-44 overflow-y-auto space-y-1">
                      {tagCandidates.map((cand) => {
                        const already = taggedPeople.some(
                          (t) => t.toLowerCase() === cand.handle.toLowerCase()
                        )
                        return (
                          <button
                            key={cand.uid}
                            type="button"
                            onClick={() => toggleTagPerson(cand.handle)}
                            className="w-full p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            {cand.avatarUrl ? (
                              <img
                                src={cand.avatarUrl}
                                alt={cand.name}
                                className="w-8 h-8 rounded-full object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-[#0072FF] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {cand.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-semibold truncate">{cand.name}</div>
                              <div className="text-[11px] text-slate-400 truncate">{cand.handle}</div>
                            </div>
                            <span
                              className={`text-xs font-semibold px-2 py-1 rounded-lg ${
                                already
                                  ? 'bg-[#0072FF] text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {already ? 'Tagged' : 'Tag'}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ) : tagSearchError ? (
                    <button
                      type="button"
                      onClick={() => setTagRetryNonce((v) => v + 1)}
                      className="text-xs text-rose-500 font-semibold cursor-pointer"
                    >
                      Retry search
                    </button>
                  ) : (
                    <div className="text-xs text-slate-400">No TravelMate users found</div>
                  )}
                </div>
              )}
            </div>

            {/* Add Location Row (Real-time GPS + custom search) */}
            <div className="px-4 py-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setOpenShareRow((r) => (r === 'location' ? null : 'location'))}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer min-h-[32px]"
              >
                <span className="flex items-center gap-3 text-sm font-medium">
                  <MapPin className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  <span>Add location</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-slate-500 truncate max-w-[55%]">
                  <span className="truncate">{location}</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </span>
              </button>

              {openShareRow === 'location' && (
                <div className="space-y-2 pt-1 pl-8">
                  <div className="flex items-center gap-2">
                    <input
                      value={location}
                      onFocus={() => setLocDropdownOpen(true)}
                      onChange={(e) => {
                        setLocation(e.target.value)
                        setLocDropdownOpen(true)
                      }}
                      placeholder="Search or enter location..."
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
                    />
                    {location && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocation('')
                          setLocResults([])
                        }}
                        aria-label="Clear location"
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={locGpsLoading}
                      onClick={handleUseCurrentLocation}
                      aria-label="Use current location"
                      title="Use current location"
                      className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[#0072FF] flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      {locGpsLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {locSearching && (
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Searching...</span>
                    </div>
                  )}

                  {locDropdownOpen && locResults.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                      {locResults.map((it, idx) => {
                        const label = formatLocationLabel(it)
                        return (
                          <button
                            key={`${label}-${idx}`}
                            type="button"
                            onClick={() => {
                              setLocation(label)
                              setLocDropdownOpen(false)
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <div className="text-xs font-semibold truncate">{it.name}</div>
                            {it.subtitle && (
                              <div className="text-[11px] text-slate-400 truncate">{it.subtitle}</div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Add Audio Row */}
            <div className="px-4 py-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setOpenShareRow((r) => (r === 'music' ? null : 'music'))}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer min-h-[32px]"
              >
                <span className="flex items-center gap-3 text-sm font-medium">
                  <Music className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  <span>Add audio</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-slate-500 truncate max-w-[55%]">
                  <span className="truncate">
                    {music
                      ? `${music.title}${formatMusicClipLabel(music) ? ` · ${formatMusicClipLabel(music)}` : ''}`
                      : ''}
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </span>
              </button>
              {openShareRow === 'music' && (
                <div className="pt-1">
                  <MusicPickerPanel
                    selected={music}
                    onSelect={setMusic}
                    defaultClipSec={Math.max(10, Math.min(60, trimEndSec - trimStartSec))}
                  />
                </div>
              )}
            </div>

            {/* Audience Row */}
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Audience</span>
              <div className="flex gap-1.5">
                {(['Public', 'Friends', 'Private'] as AudiencePreset[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAudience(a)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                      audience === a
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>

            {/* Allow Comments Toggle */}
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="flex items-center gap-3 text-sm font-medium">
                <MessageCircle className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                <span>Allow comments</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={allowComments}
                onClick={() => setAllowComments((v) => !v)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer flex items-center ${
                  allowComments ? 'bg-[#0072FF] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs flex items-center justify-center">
                  {allowComments && <Check className="w-3 h-3 text-[#0072FF]" />}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
