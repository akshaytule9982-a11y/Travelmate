import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Trash2, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { loadUserProfile } from '../lib/profile'
import { DESTINATION_COVERS, PROFILE_BANNER_PRESETS } from '../lib/destinationCovers'
import MusicPickerPanel from '../components/MusicPickerPanel'
import { ReelComposerModal } from '../components/ReelComposerModal'
import { runWithMediaPermission } from '../lib/permissions'
import {
  FILTER_CSS,
  STICKER_OPTIONS,
  compressImageFile,
  createFeedPost,
  type AspectRatioPreset,
  type AudiencePreset,
  type BlogSection,
  type FilterPreset,
  type MusicTrackInfo,
  type TemplatePreset,
} from '../lib/createStore'

type ActiveModal = null | 'reel' | 'blog'
type ActiveTool = null | 'Filters' | 'Crop' | 'Text' | 'Stickers' | 'Music' | 'Templates'

interface CreateOptionsRouteState {
  openModal?: 'reel' | 'blog'
  prefillTitle?: string
  prefillLocation?: string
  prefillCaption?: string
  prefillPhotos?: string[]
  prefillMusic?: MusicTrackInfo
}

const BLOG_CATEGORIES = [
  'Spiritual & Mountains',
  'Coastal & Beaches',
  'Road Trips',
  'Food & Culture',
  'Budget Guide',
  'Solo Travel',
]

function normalizeTag(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '').replace(/\s+/g, '')
  return cleaned ? `#${cleaned}` : ''
}

export default function CreateOptions() {
  const nav = useNavigate()
  const loc = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  const routeState = (loc.state as CreateOptionsRouteState | null) || null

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

  // Shared Creative Tools & Recent Media selections (carry into Photo Post / Reel / Blog)
  const [selectedMedia, setSelectedMedia] = useState<string[]>([])
  const [activeTool, setActiveTool] = useState<ActiveTool>(null)
  const [selectedFilter, setSelectedFilter] = useState<FilterPreset>('original')
  const [selectedCrop, setSelectedCrop] = useState<AspectRatioPreset>('4:5')
  const [overlayText, setOverlayText] = useState('')
  const [selectedSticker, setSelectedSticker] = useState('')
  const [selectedMusic, setSelectedMusic] = useState<MusicTrackInfo | undefined>(undefined)
  const [selectedTemplate, setSelectedTemplate] = useState<TemplatePreset>('none')

  // Active modal for Post a Reel / Travel Blog / Add Trip
  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [modalSuccess, setModalSuccess] = useState<string | null>(null)

  // --- REEL COMPOSER PREFILL STATE (real data only, no default media or location) ---
  const [reelPrefill, setReelPrefill] = useState<{
    photos?: string[]
    location?: string
    caption?: string
    music?: MusicTrackInfo
  }>({})

  // --- BLOG COMPOSER STATE ---
  const blogCoverRef = useRef<HTMLInputElement | null>(null)
  const [blogCover, setBlogCover] = useState<string>(DESTINATION_COVERS.ladakh)
  const [blogTitle, setBlogTitle] = useState('')
  const [blogLocation, setBlogLocation] = useState('Leh, Ladakh')
  const [blogCategory, setBlogCategory] = useState(BLOG_CATEGORIES[0])
  const [blogSummary, setBlogSummary] = useState('')
  const [blogSections, setBlogSections] = useState<BlogSection[]>([
    { id: 's-1', heading: 'Getting Started', body: '', tip: '' },
  ])
  const [blogHashtags, setBlogHashtags] = useState<string[]>(['#TravelBlog', '#Journey'])
  const [blogTagInput, setBlogTagInput] = useState('')
  const [blogAudience, setBlogAudience] = useState<AudiencePreset>('Public')

  useEffect(() => {
    const tabParam = searchParams.get('tab')
    const target =
      routeState?.openModal ||
      (tabParam === 'reel' ? 'reel' : tabParam === 'blog' ? 'blog' : null)

    if (target === 'reel') {
      setReelPrefill({
        photos: routeState?.prefillPhotos?.length ? routeState.prefillPhotos : undefined,
        location: routeState?.prefillLocation || undefined,
        caption: routeState?.prefillCaption || undefined,
        music: routeState?.prefillMusic || undefined,
      })
      setActiveModal('reel')
      if (tabParam) {
        const next = new URLSearchParams(searchParams)
        next.delete('tab')
        setSearchParams(next, { replace: true })
      }
    } else if (target === 'blog') {
      if (routeState?.prefillTitle) setBlogTitle(routeState.prefillTitle)
      if (routeState?.prefillLocation) setBlogLocation(routeState.prefillLocation)
      if (routeState?.prefillCaption) setBlogSummary(routeState.prefillCaption)
      if (routeState?.prefillPhotos && routeState.prefillPhotos.length > 0) {
        setBlogCover(routeState.prefillPhotos[0])
      }
      setActiveModal('blog')
      if (tabParam) {
        const next = new URLSearchParams(searchParams)
        next.delete('tab')
        setSearchParams(next, { replace: true })
      }
    }
  }, [routeState, searchParams, setSearchParams])

  const options = [
    { id: 'story', title: 'Add to Story', desc: 'Photo, music, @tags & polls (24h)', icon: '✨', color: 'from-[#833AB4] to-[#E1306C]' },
    { id: 'reel', title: 'Post a Reel', desc: 'Share travel moments', icon: '🎬', color: 'from-[#00C6FF] to-[#0072FF]' },
    { id: 'photo', title: 'Photo Post', desc: 'Upload 1-10 photos', icon: '📸', color: 'from-[#FF6B6B] to-[#FF8E53]' },
    { id: 'blog', title: 'Travel Blog', desc: 'Write detailed story', icon: '📝', color: 'from-[#6BFF8A] to-[#00C6FF]' },
  ] as const

  const handleOptionClick = (id: 'story' | 'reel' | 'photo' | 'blog') => {
    setModalError(null)
    setModalSuccess(null)
    if (id === 'story') {
      nav('/stories/create', { state: { from: '/home' } })
      return
    }
    if (id === 'photo') {
      nav('/create/post', {
        state: {
          initialPhotos: selectedMedia.length > 0 ? selectedMedia : undefined,
          filter: selectedFilter,
          aspectRatio: selectedCrop,
          overlayText,
          sticker: selectedSticker,
          music: selectedMusic,
          template: selectedTemplate,
        },
      })
      return
    }
    if (id === 'reel') {
      setReelPrefill({
        photos: selectedMedia.length > 0 ? selectedMedia : undefined,
        music: selectedMusic,
      })
      setActiveModal('reel')
      return
    }
    if (selectedMedia.length > 0) {
      setBlogCover(selectedMedia[0])
    }
    setActiveModal('blog')
  }

  const toggleRecentTile = (url: string) => {
    setSelectedMedia((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : prev.length < 10 ? [...prev, url] : prev
    )
  }

  const handlePublishBlog = () => {
    if (!blogTitle.trim()) {
      setModalError('Enter a blog headline.')
      return
    }
    const validSections = blogSections.filter((s) => s.heading.trim() || s.body.trim())
    if (validSections.length === 0 && !blogSummary.trim()) {
      setModalError('Write a summary or at least one section.')
      return
    }
    setSubmitting(true)
    setModalError(null)
    try {
      const words = [blogTitle, blogSummary, ...validSections.map((s) => `${s.heading} ${s.body}`)]
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length
      createFeedPost({
        kind: 'blog',
        authorId: user?.uid || user?.id || 'guest',
        authorName,
        authorHandle,
        authorAvatar,
        location: blogLocation.trim() || 'Worldwide',
        caption: blogSummary.trim() || validSections[0]?.body.slice(0, 160) || blogTitle.trim(),
        hashtags: blogHashtags,
        photos: [blogCover || DESTINATION_COVERS.ladakh],
        filter: selectedFilter,
        aspectRatio: '16:9',
        template: 'postcard',
        taggedPeople: [],
        music: selectedMusic,
        audience: blogAudience,
        allowComments: true,
        blogTitle: blogTitle.trim(),
        blogCategory,
        readMinutes: Math.max(1, Math.ceil(words / 160)),
        blogSections: validSections,
      })
      setModalSuccess('Travel Blog published to Home feed!')
      setTimeout(() => {
        setActiveModal(null)
        nav('/home')
      }, 500)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 p-4 pb-24">
      <div className="flex justify-between items-center py-2">
        <h1 className="text-xl font-bold text-[#1A1D29] dark:text-white">Create</h1>
        <button
          type="button"
          onClick={() => nav('/home')}
          className="w-9 h-9 rounded-full bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 flex items-center justify-center text-[#1A1D29] dark:text-white cursor-pointer"
        >
          ✕
        </button>
      </div>

      <div
        className="mt-4 rounded-[1.5rem] h-28 bg-cover bg-center p-4 flex flex-col justify-end relative overflow-hidden"
        style={{ backgroundImage: `url('${DESTINATION_COVERS.defaultMountain}')` }}
      >
        <div className="absolute inset-0 bg-black/30" />
        <div className="relative z-10">
          <h2 className="text-white font-bold">Every Journey Has a Story</h2>
          <p className="text-white/80 text-xs">What will you share today?</p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-3">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => handleOptionClick(o.id)}
            className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 flex gap-4 items-center text-left w-full hover:border-[#0072FF]/50 transition-colors cursor-pointer"
          >
            <div
              className={`w-12 h-12 rounded-full bg-gradient-to-br ${o.color} flex items-center justify-center text-xl shrink-0`}
            >
              {o.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-[15px] text-[#1A1D29] dark:text-white">
                {o.title}
              </div>
              <div className="text-[12px] text-[#8B93A5]">{o.desc}</div>
            </div>
            <div className="text-[#8B93A5]">→</div>
          </button>
        ))}
      </div>

      <div className="mt-6 rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm text-[#1A1D29] dark:text-white">Creative Tools</h3>
          {selectedMedia.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedMedia([])}
              className="text-[11px] font-semibold text-[#0072FF] cursor-pointer"
            >
              {selectedMedia.length} selected · Clear
            </button>
          )}
        </div>

        <div className="mt-3 flex gap-2 overflow-auto">
          {(['Filters', 'Crop', 'Text', 'Stickers', 'Music', 'Templates'] as const).map((t) => {
            const isOpen = activeTool === t
            return (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTool((curr) => (curr === t ? null : t))}
                className={`px-3 py-2 rounded-full border text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                  isOpen
                    ? 'bg-[#0072FF] border-[#0072FF] text-white font-semibold'
                    : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-[#1A1D29] dark:text-slate-200'
                }`}
              >
                {t}
              </button>
            )
          })}
        </div>

        {/* Inline functional Creative Tool control tray */}
        {activeTool && (
          <div className="mt-3 p-3 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 space-y-2">
            {activeTool === 'Filters' && (
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(FILTER_CSS) as FilterPreset[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSelectedFilter(f)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer ${
                      selectedFilter === f
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700'
                    }`}
                  >
                    {FILTER_CSS[f].label}
                  </button>
                ))}
              </div>
            )}

            {activeTool === 'Crop' && (
              <div className="flex gap-2">
                {(['1:1', '4:5', '16:9'] as AspectRatioPreset[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setSelectedCrop(ratio)}
                    className={`flex-1 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                      selectedCrop === ratio
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            )}

            {activeTool === 'Text' && (
              <input
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                placeholder="Type caption overlay for your post..."
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
              />
            )}

            {activeTool === 'Stickers' && (
              <div className="flex flex-wrap gap-1.5">
                {STICKER_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSelectedSticker((curr) => (curr === st ? '' : st))}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] cursor-pointer ${
                      selectedSticker === st
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}

            {activeTool === 'Music' && (
              <MusicPickerPanel selected={selectedMusic} onSelect={setSelectedMusic} />
            )}

            {activeTool === 'Templates' && (
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'none', label: 'Clean' },
                    { id: 'postcard', label: 'Postcard' },
                    { id: 'polaroid', label: 'Polaroid' },
                    { id: 'minimal', label: 'Framed' },
                  ] as const
                ).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplate(tpl.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                      selectedTemplate === tpl.id
                        ? 'bg-[#0072FF] text-white'
                        : 'bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 grid grid-cols-4 gap-2">
          {PROFILE_BANNER_PRESETS.slice(0, 8).map((preset, idx) => {
            const isPicked = selectedMedia.includes(preset.url)
            return (
              <button
                key={preset.label || idx}
                type="button"
                onClick={() => toggleRecentTile(preset.url)}
                aria-label={`Use ${preset.label}`}
                className={`h-16 rounded-xl bg-cover bg-center relative overflow-hidden cursor-pointer border-2 transition-all ${
                  isPicked ? 'border-[#0072FF] scale-[0.98]' : 'border-transparent'
                }`}
                style={{
                  backgroundImage: `url('${preset.url}')`,
                  filter: FILTER_CSS[selectedFilter].css,
                }}
              >
                {isPicked && (
                  <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#0072FF] text-white flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <p className="text-[11px] text-[#8B93A5] mt-2">
          Recent Media — Tap to use in post (functional)
        </p>
      </div>

      {/* ================================================= */}
      {/* MODAL: INSTAGRAM-STYLE REEL COMPOSER              */}
      {/* ================================================= */}
      <ReelComposerModal
        open={activeModal === 'reel'}
        viewerUid={user?.uid || user?.id}
        authorName={authorName}
        authorHandle={authorHandle}
        authorAvatar={authorAvatar}
        prefillPhotos={reelPrefill.photos}
        prefillLocation={reelPrefill.location}
        prefillCaption={reelPrefill.caption}
        prefillMusic={reelPrefill.music}
        onClose={() => setActiveModal(null)}
        onPublished={(reelId) => {
          setActiveModal(null)
          nav(`/reels/${encodeURIComponent(reelId)}`)
        }}
      />

      {/* ================================================= */}
      {/* MODAL: TRAVEL BLOG                                */}
      {/* ================================================= */}
      {activeModal === 'blog' && (
        <div
          className="fixed inset-0 z-[1050] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90vh] bg-white dark:bg-slate-900 rounded-t-[1.75rem] sm:rounded-[1.75rem] border border-[#E6EAF2] dark:border-slate-800 flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-lg">📝</span>
                <h2 className="font-bold text-base text-[#1A1D29] dark:text-white">Travel Blog</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-8 h-8 rounded-full bg-[#F8FAFF] dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3.5">
              <div className="relative h-32 rounded-2xl overflow-hidden bg-slate-100">
                <img src={blogCover} alt="Blog cover" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() =>
                    runWithMediaPermission(
                      () => blogCoverRef.current?.click(),
                      'Allow TravelMate to access your photos to choose a blog cover image.'
                    )
                  }
                  className="absolute bottom-2 right-2 px-3 py-1.5 rounded-full bg-black/65 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Change Cover
                </button>
                <input
                  ref={blogCoverRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (f) setBlogCover(await compressImageFile(f, 1200, 0.82))
                    e.target.value = ''
                  }}
                />
              </div>

              <input
                value={blogTitle}
                onChange={(e) => setBlogTitle(e.target.value)}
                placeholder="Blog headline (e.g. 5 Days Across Ladakh)"
                className="w-full px-4 py-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-sm font-semibold outline-none focus:border-[#0072FF]"
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={blogLocation}
                  onChange={(e) => setBlogLocation(e.target.value)}
                  placeholder="Destination"
                  className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none"
                />
                <select
                  value={blogCategory}
                  onChange={(e) => setBlogCategory(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none"
                >
                  {BLOG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                value={blogSummary}
                onChange={(e) => setBlogSummary(e.target.value)}
                rows={2}
                placeholder="Short story intro..."
                className="w-full p-3.5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none"
              />

              <div className="space-y-2.5">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-[#8B93A5]">STORY CHAPTERS</span>
                  <button
                    type="button"
                    onClick={() =>
                      setBlogSections((prev) => [
                        ...prev,
                        { id: `sec-${Date.now()}`, heading: `Chapter ${prev.length + 1}`, body: '', tip: '' },
                      ])
                    }
                    className="text-xs font-semibold text-[#0072FF] cursor-pointer"
                  >
                    + Add Section
                  </button>
                </div>
                {blogSections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className="p-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 space-y-2"
                  >
                    <div className="flex gap-2 items-center">
                      <input
                        value={sec.heading}
                        onChange={(e) =>
                          setBlogSections((prev) =>
                            prev.map((x) => (x.id === sec.id ? { ...x, heading: e.target.value } : x))
                          )
                        }
                        placeholder={`Section ${idx + 1} title`}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold outline-none"
                      />
                      {blogSections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setBlogSections((prev) => prev.filter((x) => x.id !== sec.id))}
                          className="text-rose-500 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <textarea
                      value={sec.body}
                      onChange={(e) =>
                        setBlogSections((prev) =>
                          prev.map((x) => (x.id === sec.id ? { ...x, body: e.target.value } : x))
                        )
                      }
                      rows={3}
                      placeholder="Write detailed travel story..."
                      className="w-full p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none"
                    />
                    <input
                      value={sec.tip || ''}
                      onChange={(e) =>
                        setBlogSections((prev) =>
                          prev.map((x) => (x.id === sec.id ? { ...x, tip: e.target.value } : x))
                        )
                      }
                      placeholder="Optional traveler tip..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-[11px] outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="flex gap-2 items-center flex-wrap">
                <input
                  value={blogTagInput}
                  onChange={(e) => setBlogTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const clean = normalizeTag(blogTagInput)
                      if (clean && !blogHashtags.includes(clean)) {
                        setBlogHashtags([...blogHashtags, clean])
                      }
                      setBlogTagInput('')
                    }
                  }}
                  placeholder="+ Add #tag"
                  className="px-3 py-1.5 rounded-full bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none w-28"
                />
                {blogHashtags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setBlogHashtags((prev) => prev.filter((x) => x !== t))}
                    className="px-2.5 py-1 rounded-full bg-[#0072FF]/10 text-[#0072FF] text-xs cursor-pointer"
                  >
                    {t} ✕
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[#8B93A5]">Audience</span>
                <div className="flex gap-1.5">
                  {(['Public', 'Friends', 'Private'] as AudiencePreset[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setBlogAudience(a)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                        blogAudience === a ? 'bg-[#0072FF] text-white' : 'bg-[#F8FAFF] dark:bg-slate-800'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              {modalError && <div className="text-xs text-rose-600 font-medium">{modalError}</div>}
              {modalSuccess && <div className="text-xs text-emerald-600 font-medium">✓ {modalSuccess}</div>}

              <button
                type="button"
                disabled={submitting}
                onClick={handlePublishBlog}
                className="w-full py-3.5 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-sm font-semibold shadow-md cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Publishing...' : 'Publish Travel Blog'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
