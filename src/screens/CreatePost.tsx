import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Check, Loader2, LocateFixed, MapPin, Music, Video, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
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
  type MediaSlide,
  type TravelMateFriend,
} from '../lib/sharedFeed'
import { searchTravelMateAccounts } from '../lib/tripBuddies'
import MusicPickerPanel from '../components/MusicPickerPanel'
import { runWithMediaPermission } from '../lib/permissions'
import { buildVideoFromPhotosAndMusic } from '../lib/photoVideoBuilder'
import {
  FILTER_CSS,
  compressImageFile,
  createFeedPost,
  downloadFilteredImage,
  formatMusicClipLabel,
  saveVideoBlobToIdb,
  type AspectRatioPreset,
  type AudiencePreset,
  type FilterPreset,
  type MusicTrackInfo,
  type TemplatePreset,
} from '../lib/createStore'

interface CreateRouteState {
  initialPhotos?: string[]
  filter?: FilterPreset
  aspectRatio?: AspectRatioPreset
  overlayText?: string
  sticker?: string
  music?: MusicTrackInfo
  template?: TemplatePreset
  location?: string
  caption?: string
  hashtags?: string[]
}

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

export default function CreatePost() {
  const nav = useNavigate()
  const loc = useLocation()
  const { user } = useAuth()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const locationInputRef = useRef<HTMLInputElement | null>(null)
  const createdObjectUrlsRef = useRef<string[]>([])

  const routeState = (loc.state as CreateRouteState | null) || null

  const [authorName, setAuthorName] = useState('Traveler')
  const [authorHandle, setAuthorHandle] = useState('@travelmate')
  const [authorAvatar, setAuthorAvatar] = useState('')

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setAuthorName(profile.full_name || 'Traveler')
      setAuthorHandle(profile.username ? `@${profile.username.replace(/^@/, '')}` : '@traveler')
      setAuthorAvatar(profile.avatar_url || '')
    })
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    return () => {
      for (const u of createdObjectUrlsRef.current) {
        URL.revokeObjectURL(u)
      }
      createdObjectUrlsRef.current = []
    }
  }, [])

  const [photos, setPhotos] = useState<string[]>(
    routeState?.initialPhotos && routeState.initialPhotos.length > 0
      ? routeState.initialPhotos
      : []
  )
  const [mediaKinds, setMediaKinds] = useState<Array<'image' | 'video'>>(
    routeState?.initialPhotos ? routeState.initialPhotos.map(() => 'image') : []
  )
  const [filter] = useState<FilterPreset>(routeState?.filter || 'original')
  const [aspectRatio] = useState<AspectRatioPreset>(routeState?.aspectRatio || '4:5')
  const [overlayText] = useState(routeState?.overlayText || '')
  const [sticker] = useState(routeState?.sticker || '')
  const [template] = useState<TemplatePreset>(routeState?.template || 'none')

  const [caption, setCaption] = useState(routeState?.caption ?? '')
  const [location, setLocation] = useState(routeState?.location ?? '')
  const [locResults, setLocResults] = useState<LocationSearchItem[]>([])
  const [locDropdownOpen, setLocDropdownOpen] = useState(false)
  const [locSearching, setLocSearching] = useState(false)
  const [locGpsLoading, setLocGpsLoading] = useState(false)

  const [hashtags, setHashtags] = useState<string[]>(
    routeState?.hashtags && routeState.hashtags.length > 0 ? routeState.hashtags : []
  )
  const [customTag, setCustomTag] = useState('')

  const viewerUid = user?.uid || user?.id
  const [taggedPeople, setTaggedPeople] = useState<string[]>([])
  const [personInput, setPersonInput] = useState('')
  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>(() =>
    loadLocalFriendsList(viewerUid)
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).following
  )
  const [tagDirectoryAccounts, setTagDirectoryAccounts] = useState<
    Array<{ uid: string; handle: string; name: string; avatarUrl?: string; location?: string }>
  >([])
  const [searchingTags, setSearchingTags] = useState(false)
  const [tagSearchError, setTagSearchError] = useState(false)
  const [tagRetryNonce, setTagRetryNonce] = useState(0)
  const [music, setMusic] = useState<MusicTrackInfo | undefined>(routeState?.music)
  const [linkUrl, setLinkUrl] = useState('')
  const [audience, setAudience] = useState<AudiencePreset>('Public')
  const [allowComments, setAllowComments] = useState(true)
  const [saveToDevice, setSaveToDevice] = useState(true)

  const [openRow, setOpenRow] = useState<null | 'tag' | 'music' | 'link'>(null)
  const [published, setPublished] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Generated photo + music video state
  const [buildingVideo, setBuildingVideo] = useState(false)
  const [buildProgress, setBuildProgress] = useState(0)
  const [generatedVideo, setGeneratedVideo] = useState<{
    objectUrl: string
    blob: Blob
    posterDataUrl: string
    durationSec: number
  } | null>(null)

  // Load real TravelMate friends & following for tagging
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

  // Search authentic TravelMate accounts whenever Tag People is open
  useEffect(() => {
    if (openRow !== 'tag') return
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
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [openRow, personInput, viewerUid, tagRetryNonce])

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
  }, [friendsList, followingList, tagDirectoryAccounts, personInput, viewerUid])

  const toggleTagPerson = (handle: string) => {
    const clean = handle.startsWith('@') ? handle : `@${handle.replace(/^@+/, '')}`
    if (clean === '@') return
    setTaggedPeople((prev) =>
      prev.some((p) => p.toLowerCase() === clean.toLowerCase())
        ? prev.filter((p) => p.toLowerCase() !== clean.toLowerCase())
        : [...prev, clean]
    )
  }

  // Live location search
  useEffect(() => {
    if (!locDropdownOpen) return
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
  }, [location, locDropdownOpen])

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Location unavailable.')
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
          setError('Could not detect location.')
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

  const handleUploadMore = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const remaining = Math.max(0, 10 - photos.length)
    if (remaining === 0) {
      setError('Maximum 10 items allowed.')
      return
    }
    const picked = Array.from(files).slice(0, remaining)
    const nextUrls: string[] = []
    const nextKinds: Array<'image' | 'video'> = []
    for (const f of picked) {
      const isVideo =
        f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|ogv|3gp)$/i.test(f.name)
      if (isVideo) {
        const { saveVideoBlobToIdb: saveVid } = await import('../lib/createStore')
        const key = `post_vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        await saveVid(key, f)
        const objUrl = URL.createObjectURL(f)
        createdObjectUrlsRef.current.push(objUrl)
        nextUrls.push(objUrl)
        nextKinds.push('video')
      } else {
        const compressed = await compressImageFile(f)
        nextUrls.push(compressed)
        nextKinds.push('image')
      }
    }
    setPhotos((prev) => [...prev, ...nextUrls])
    setMediaKinds((prev) => [
      ...prev,
      ...Array(Math.max(0, photos.length - prev.length)).fill('image' as const),
      ...nextKinds,
    ])
    setGeneratedVideo(null)
    setError(null)
  }

  const handleSelectMusic = (nextMusic?: MusicTrackInfo) => {
    setMusic(nextMusic)
    if (!nextMusic) {
      setGeneratedVideo(null)
    }
  }

  const imageOnlyPhotos = photos.filter((_, idx) => (mediaKinds[idx] || 'image') === 'image')

  const handleBuildVideo = async () => {
    if (!music) {
      setError('Select music first.')
      return
    }
    if (imageOnlyPhotos.length === 0) {
      setError('Add at least 1 photo first.')
      return
    }
    setBuildingVideo(true)
    setBuildProgress(0)
    setError(null)
    try {
      const built = await buildVideoFromPhotosAndMusic({
        photos: imageOnlyPhotos,
        music,
        filterCss: FILTER_CSS[filter]?.css || 'none',
        aspectRatio,
        onProgress: setBuildProgress,
      })
      createdObjectUrlsRef.current.push(built.objectUrl)
      setGeneratedVideo({
        objectUrl: built.objectUrl,
        blob: built.blob,
        posterDataUrl: built.posterDataUrl,
        durationSec: built.durationSec,
      })
      setOpenRow(null)
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Could not create video.')
    } finally {
      setBuildingVideo(false)
    }
  }

  const handleShare = async () => {
    if (published) return
    if (photos.length === 0 && !generatedVideo) {
      setError('Add at least 1 photo.')
      return
    }
    if (!caption.trim() && !location.trim()) {
      setError('Add a caption or location.')
      return
    }
    setError(null)
    setPublished(true)

    let videoIdbKey: string | undefined
    let postPhotos = photos
    let mediaSlides: MediaSlide[] = photos.map((url, idx) => ({
      type: mediaKinds[idx] || ('image' as const),
      url,
    }))

    if (generatedVideo) {
      videoIdbKey = `post_music_vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      await saveVideoBlobToIdb(videoIdbKey, generatedVideo.blob)
      postPhotos = [generatedVideo.posterDataUrl]
      mediaSlides = [
        {
          type: 'video' as const,
          url: generatedVideo.objectUrl,
          poster: generatedVideo.posterDataUrl,
        },
      ]
    }

    const created = createFeedPost({
      kind: 'photo',
      authorId: user?.uid || user?.id || 'guest',
      authorName,
      authorHandle,
      authorAvatar,
      location: location.trim(),
      caption: caption.trim(),
      hashtags,
      photos: postPhotos,
      mediaSlides,
      videoIdbKey,
      filter,
      aspectRatio,
      template,
      textOverlay: overlayText.trim()
        ? { text: overlayText.trim(), color: '#FFFFFF', position: 'bottom' }
        : undefined,
      stickerOverlay: sticker || undefined,
      taggedPeople,
      music,
      linkUrl: linkUrl.trim() || undefined,
      audience,
      allowComments,
    })

    if (saveToDevice && !generatedVideo && photos[0]) {
      await downloadFilteredImage(
        photos[0],
        FILTER_CSS[filter].css,
        `travelmate-${created.id}.jpg`
      )
    }

    setTimeout(() => nav('/home'), 600)
  }

  const remainingSlots = Math.max(0, 10 - photos.length)

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-[#1A1D29] dark:text-white pb-24">
      <div className="p-4 flex justify-between items-center border-b border-[#E6EAF2] dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900 z-20">
        <button type="button" onClick={() => nav('/create')} className="text-sm cursor-pointer">
          ← Back
        </button>
        <h1 className="font-semibold">Create Post</h1>
        <button
          type="button"
          disabled={published || buildingVideo}
          onClick={() => void handleShare()}
          className="px-5 py-2 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          {published ? 'Sharing...' : 'Share'}
        </button>
      </div>

      <div className="p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm">Photos &amp; Videos ({photos.length})</h3>
          {(filter !== 'original' || sticker || overlayText) && (
            <span className="text-[11px] text-[#0072FF] font-medium">
              {[
                filter !== 'original' ? FILTER_CSS[filter].label : '',
                sticker ? sticker : '',
                overlayText ? `"${overlayText}"` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadMore(e.target.files)
            e.target.value = ''
          }}
        />

        {/* Generated Video Preview */}
        {generatedVideo && (
          <div className="mt-3 relative rounded-2xl overflow-hidden bg-black border border-[#E6EAF2] dark:border-slate-800">
            <video
              src={generatedVideo.objectUrl}
              poster={generatedVideo.posterDataUrl}
              controls
              playsInline
              loop
              className="w-full max-h-96 object-contain bg-black"
            />
            <button
              type="button"
              onClick={() => setGeneratedVideo(null)}
              aria-label="Use photos instead"
              className="absolute top-2.5 right-2.5 px-3 py-1.5 rounded-full bg-black/70 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Remove video</span>
            </button>
          </div>
        )}

        <div className="mt-3 grid grid-cols-3 gap-2">
          {photos.map((src, idx) => (
            <div
              key={`${idx}-${src.slice(0, 20)}`}
              className="h-28 rounded-xl bg-cover bg-center relative overflow-hidden bg-slate-900"
              style={
                mediaKinds[idx] === 'video'
                  ? undefined
                  : {
                      backgroundImage: `url('${src}')`,
                      filter: FILTER_CSS[filter].css,
                    }
              }
            >
              {mediaKinds[idx] === 'video' && (
                <video
                  src={src}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              )}
              <button
                type="button"
                onClick={() => {
                  setPhotos((prev) => prev.filter((_, i) => i !== idx))
                  setMediaKinds((prev) => prev.filter((_, i) => i !== idx))
                  setGeneratedVideo(null)
                }}
                aria-label={`Remove media ${idx + 1}`}
                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white text-[11px] flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>
          ))}
          {remainingSlots > 0 && (
            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(
                  () => fileInputRef.current?.click(),
                  'Allow TravelMate to access your photos and videos to attach them to your post.'
                )
              }
              className="h-28 rounded-xl border-2 border-dashed border-[#E6EAF2] dark:border-slate-700 flex flex-col items-center justify-center text-[#8B93A5] hover:border-[#0072FF] cursor-pointer"
            >
              <span className="text-xl">+</span>
              <span className="text-[11px]">Add</span>
            </button>
          )}
        </div>

        {/* Location: Real-time GPS + live search + custom input */}
        <div className="mt-6 relative">
          <label className="text-xs font-semibold text-[#8B93A5]">LOCATION</label>
          <div className="mt-2 px-3 py-2.5 rounded-full bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 flex items-center gap-2 focus-within:border-[#0072FF]">
            <MapPin className="w-4 h-4 text-[#0072FF] shrink-0" />
            <input
              ref={locationInputRef}
              value={location}
              onFocus={() => setLocDropdownOpen(true)}
              onChange={(e) => {
                setLocation(e.target.value)
                setLocDropdownOpen(true)
              }}
              placeholder="Add location"
              className="bg-transparent outline-none flex-1 text-sm min-w-0"
            />
            {location && (
              <button
                type="button"
                onClick={() => {
                  setLocation('')
                  setLocResults([])
                }}
                aria-label="Clear location"
                className="w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer shrink-0"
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
              className="w-8 h-8 rounded-full bg-[#0072FF]/10 hover:bg-[#0072FF]/20 text-[#0072FF] flex items-center justify-center cursor-pointer disabled:opacity-60 shrink-0"
            >
              {locGpsLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LocateFixed className="w-4 h-4" />
              )}
            </button>
          </div>

          {locDropdownOpen && (locSearching || locResults.length > 0 || location.trim().length > 0) && (
            <div className="mt-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 shadow-lg overflow-hidden max-h-56 overflow-y-auto z-30">
              {location.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setLocDropdownOpen(false)}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#0072FF] hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{location.trim()}</span>
                </button>
              )}
              {locSearching && (
                <div className="px-3.5 py-3 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0072FF]" />
                </div>
              )}
              {!locSearching &&
                locResults.map((item) => {
                  const formatted = formatLocationLabel(item)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setLocation(formatted)
                        setLocDropdownOpen(false)
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          {item.name}
                        </div>
                        {item.subtitle && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </button>
                  )
                })}
            </div>
          )}
        </div>

        <div className="mt-4">
          <label className="text-xs font-semibold text-[#8B93A5]">
            CAPTION ({caption.length}/2200)
          </label>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, 2200))}
            placeholder="Write a caption"
            className="mt-2 w-full p-4 rounded-[1.2rem] bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 text-sm h-24 outline-none focus:border-[#0072FF]"
          />
        </div>

        <div className="mt-3 flex gap-2 flex-wrap items-center">
          {hashtags.map((custom) => (
            <button
              key={custom}
              type="button"
              onClick={() => setHashtags((prev) => prev.filter((x) => x !== custom))}
              className="px-3 py-1.5 rounded-full bg-[#0072FF] text-white text-xs cursor-pointer"
            >
              {custom} ✕
            </button>
          ))}
          <input
            value={customTag}
            onChange={(e) => setCustomTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const clean = customTag.trim().replace(/^#+/, '').replace(/\s+/g, '')
                if (clean && !hashtags.includes(`#${clean}`)) {
                  setHashtags([...hashtags, `#${clean}`])
                }
                setCustomTag('')
              }
            }}
            placeholder="+ #tag"
            className="px-3 py-1.5 rounded-full bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 text-xs outline-none w-24"
          />
        </div>

        {/* Selected Music -> Use Video Option */}
        {music && imageOnlyPhotos.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-2 p-3 rounded-2xl bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <Music className="w-4 h-4 text-[#0072FF] shrink-0" />
              <span className="text-xs font-semibold truncate">{music.title}</span>
            </div>
            <button
              type="button"
              disabled={buildingVideo}
              onClick={() => void handleBuildVideo()}
              className="px-3.5 py-2 rounded-full bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {buildingVideo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{buildProgress}%</span>
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5" />
                  <span>{generatedVideo ? 'Rebuild Video' : 'Use Video'}</span>
                </>
              )}
            </button>
          </div>
        )}

        <div className="mt-6 space-y-1">
          {/* 1. Tag People */}
          <div className="border-b border-[#F8FAFF] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOpenRow((r) => (r === 'tag' ? null : 'tag'))}
              className="w-full flex justify-between py-3 text-left cursor-pointer"
            >
              <span className="text-sm">Tag People</span>
              <span className="text-sm text-[#8B93A5] truncate max-w-[60%]">
                {taggedPeople.length > 0 ? taggedPeople.join(', ') : ''} →
              </span>
            </button>
            {openRow === 'tag' && (
              <div className="pb-3 space-y-2.5">
                {taggedPeople.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {taggedPeople.map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        onClick={() => toggleTagPerson(handle)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0072FF]/10 text-[#0072FF] text-xs font-semibold cursor-pointer hover:bg-[#0072FF]/20"
                      >
                        <span>{handle}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
                <div className="relative">
                  <input
                    value={personInput}
                    onChange={(e) => setPersonInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && tagCandidates.length > 0) {
                        e.preventDefault()
                        toggleTagPerson(tagCandidates[0].handle)
                        setPersonInput('')
                      }
                    }}
                    placeholder="Search TravelMate users"
                    aria-label="Search TravelMate users"
                    className="w-full pl-3 pr-9 py-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 text-xs outline-none focus:border-[#0072FF]"
                  />
                  {searchingTags ? (
                    <Loader2 className="w-4 h-4 text-[#0072FF] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                  ) : personInput ? (
                    <button
                      type="button"
                      onClick={() => setPersonInput('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center justify-center text-[#8B93A5] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1">
                  {tagCandidates.length > 0 ? (
                    tagCandidates.map((cand) => {
                      const already = taggedPeople.some(
                        (p) => p.toLowerCase() === cand.handle.toLowerCase()
                      )
                      return (
                        <button
                          key={cand.uid}
                          type="button"
                          onClick={() => toggleTagPerson(cand.handle)}
                          className="w-full px-2.5 py-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-900 hover:bg-[#EEF4FF] dark:hover:bg-slate-800 flex items-center justify-between gap-2.5 text-xs cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={cand.avatarUrl || DEFAULT_PROFILE_AVATAR}
                              alt={cand.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                              }}
                              className="w-8 h-8 rounded-full object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                            />
                            <div className="text-left min-w-0">
                              <div className="font-semibold text-[#1E2432] dark:text-slate-100 truncate">
                                {cand.handle}
                              </div>
                              <div className="text-[11px] text-[#8B93A5] truncate">
                                {cand.name}
                              </div>
                            </div>
                          </div>
                          {already ? (
                            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                              <Check className="w-3.5 h-3.5" /> Tagged
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#0072FF] shrink-0">
                              + Tag
                            </span>
                          )}
                        </button>
                      )
                    })
                  ) : tagSearchError ? (
                    <div className="py-4 text-center space-y-2">
                      <div className="text-xs text-[#8B93A5]">Couldn&apos;t load TravelMate accounts</div>
                      <button
                        type="button"
                        onClick={() => setTagRetryNonce((n) => n + 1)}
                        className="px-3 py-1 rounded-lg bg-[#0072FF] text-white text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : !searchingTags ? (
                    <div className="py-4 text-center text-xs text-[#8B93A5]">
                      {personInput.trim()
                        ? `No TravelMate accounts found for “${personInput.trim()}”`
                        : 'No other TravelMate accounts found'}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {/* 2. Add Music */}
          <div className="border-b border-[#F8FAFF] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOpenRow((r) => (r === 'music' ? null : 'music'))}
              className="w-full flex justify-between py-3 text-left cursor-pointer"
            >
              <span className="text-sm">Add Music</span>
              <span className="text-sm text-[#8B93A5]">
                {music
                  ? `${music.title}${formatMusicClipLabel(music) ? ` (${formatMusicClipLabel(music)})` : ''}`
                  : 'None'}{' '}
                →
              </span>
            </button>
            {openRow === 'music' && (
              <div className="pb-3 space-y-2.5">
                <MusicPickerPanel selected={music} onSelect={handleSelectMusic} />
                {music && imageOnlyPhotos.length > 0 && (
                  <button
                    type="button"
                    disabled={buildingVideo}
                    onClick={() => void handleBuildVideo()}
                    className="w-full py-2.5 rounded-xl bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {buildingVideo ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{buildProgress}%</span>
                      </>
                    ) : (
                      <>
                        <Video className="w-3.5 h-3.5" />
                        <span>{generatedVideo ? 'Rebuild Video' : 'Use Video'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. Add Location */}
          <button
            type="button"
            onClick={() => {
              locationInputRef.current?.focus()
              setLocDropdownOpen(true)
            }}
            className="w-full flex justify-between py-3 border-b border-[#F8FAFF] dark:border-slate-800 text-left cursor-pointer"
          >
            <span className="text-sm">Add Location</span>
            <span className="text-sm text-[#8B93A5] truncate max-w-[180px]">{location} →</span>
          </button>

          {/* 4. Add Links */}
          <div className="border-b border-[#F8FAFF] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOpenRow((r) => (r === 'link' ? null : 'link'))}
              className="w-full flex justify-between py-3 text-left cursor-pointer"
            >
              <span className="text-sm">Add Links</span>
              <span className="text-sm text-[#8B93A5] truncate max-w-[160px]">
                {linkUrl ? linkUrl : ''} →
              </span>
            </button>
            {openRow === 'link' && (
              <div className="pb-3">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://"
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 text-xs outline-none"
                />
              </div>
            )}
          </div>

          {/* 5. Audience */}
          <button
            type="button"
            onClick={() =>
              setAudience((curr) =>
                curr === 'Public' ? 'Friends' : curr === 'Friends' || curr === 'Followers' ? 'Private' : 'Public'
              )
            }
            className="w-full flex justify-between py-3 border-b border-[#F8FAFF] dark:border-slate-800 text-left cursor-pointer"
          >
            <span className="text-sm">Audience</span>
            <span className="text-sm text-[#8B93A5]">
              {audience === 'Followers' ? 'Friends' : audience} →
            </span>
          </button>

          {/* 6. Allow Comments */}
          <button
            type="button"
            onClick={() => setAllowComments((v) => !v)}
            className="w-full flex justify-between py-3 border-b border-[#F8FAFF] dark:border-slate-800 text-left cursor-pointer"
          >
            <span className="text-sm">Allow Comments</span>
            <span className="text-sm text-[#8B93A5]">{allowComments ? 'On' : 'Off'} →</span>
          </button>

          {/* 7. Save to Device */}
          <button
            type="button"
            onClick={() => setSaveToDevice((v) => !v)}
            className="w-full flex justify-between py-3 border-b border-[#F8FAFF] dark:border-slate-800 text-left cursor-pointer"
          >
            <span className="text-sm">Save to Device</span>
            <span className="text-sm text-[#8B93A5]">{saveToDevice ? 'On' : 'Off'} →</span>
          </button>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 text-xs text-center font-medium">
            {error}
          </div>
        )}

        {published && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs text-center font-medium">
            Post published
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleShare()}
          disabled={published || buildingVideo}
          className="mt-6 w-full py-4 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white font-semibold shadow-md hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer"
        >
          {published ? 'Sharing...' : 'Share'}
        </button>
      </div>
    </div>
  )
}
