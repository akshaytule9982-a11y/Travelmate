import { useEffect, useRef, useState } from 'react'
import {
  ImagePlus,
  Loader2,
  MapPin,
  Music,
  Plus,
  Sparkles,
  Sticker,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  FILTER_CSS,
  STICKER_OPTIONS,
  compressImageFile,
  createUserStoryBatch,
  type FilterPreset,
  type MusicTrackInfo,
  type ReelCategory,
  type TravelStorySlide,
} from '../lib/createStore'
import { PROFILE_BANNER_PRESETS } from '../lib/destinationCovers'
import { musicPlayer } from '../lib/musicPlayer'
import MusicPickerPanel from './MusicPickerPanel'
import { runWithMediaPermission } from '../lib/permissions'

const STORY_CATEGORIES: ReelCategory[] = [
  'Adventure',
  'Mountains',
  'Beaches',
  'Temples',
  'City Life',
  'Food',
  'Wildlife',
]

export default function AddStoryModal({
  open,
  onClose,
  authorId,
  authorName,
  authorHandle,
  authorAvatar,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  onCreated: (slide: TravelStorySlide) => void
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [slides, setSlides] = useState<string[]>([PROFILE_BANNER_PRESETS[0].url])
  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [caption, setCaption] = useState('')
  const [location, setLocation] = useState('')
  const [filter, setFilter] = useState<FilterPreset>('original')
  const [stickerOverlay, setStickerOverlay] = useState<string>('')
  const [category, setCategory] = useState<ReelCategory>('Adventure')
  const [music, setMusic] = useState<MusicTrackInfo | undefined>(undefined)
  const [showMusicPicker, setShowMusicPicker] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      musicPlayer.stop()
    }
  }, [open])

  if (!open) return null

  const safeIdx = Math.max(0, Math.min(activeSlideIdx, slides.length - 1))
  const currentImage = slides[safeIdx] || PROFILE_BANNER_PRESETS[0].url

  const handleFilesChange = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setUploading(true)
    setError(null)
    try {
      const files = Array.from(fileList).slice(0, 6)
      const compressed = await Promise.all(files.map((f) => compressImageFile(f, 1080, 0.84)))
      setSlides((prev) => {
        const isDefaultSingle = prev.length === 1 && prev[0] === PROFILE_BANNER_PRESETS[0].url
        const next = isDefaultSingle ? compressed : [...prev, ...compressed].slice(0, 6)
        setActiveSlideIdx(Math.max(0, next.length - compressed.length))
        return next
      })
    } catch {
      setError('Could not load one of those images. Please try another photo.')
    } finally {
      setUploading(false)
    }
  }

  const handleSelectPreset = (url: string) => {
    setSlides((prev) => {
      const next = [...prev]
      next[safeIdx] = url
      return next
    })
  }

  const handleAddSlideSlot = () => {
    if (slides.length >= 6) return
    const nextPreset = PROFILE_BANNER_PRESETS[slides.length % PROFILE_BANNER_PRESETS.length].url
    setSlides((prev) => {
      const next = [...prev, nextPreset]
      setActiveSlideIdx(next.length - 1)
      return next
    })
  }

  const handleRemoveSlide = (idx: number) => {
    if (slides.length <= 1) return
    setSlides((prev) => {
      const next = prev.filter((_, i) => i !== idx)
      setActiveSlideIdx((curr) => Math.max(0, Math.min(curr, next.length - 1)))
      return next
    })
  }

  const handlePublish = () => {
    if (slides.length === 0) {
      setError('Please select or upload at least one photo for your story.')
      return
    }
    musicPlayer.stop()
    const createdSlides = createUserStoryBatch(
      slides.map((imgUrl, idx) => ({
        authorId,
        authorName,
        authorHandle,
        authorAvatar,
        image: imgUrl,
        caption: idx === 0 ? caption : caption ? `${caption} (${idx + 1}/${slides.length})` : undefined,
        location: location.trim() || 'On the road',
        filter,
        stickerOverlay: stickerOverlay || undefined,
        music,
        category,
      }))
    )
    setSlides([PROFILE_BANNER_PRESETS[0].url])
    setActiveSlideIdx(0)
    setCaption('')
    setLocation('')
    setFilter('original')
    setStickerOverlay('')
    setMusic(undefined)
    setShowMusicPicker(false)
    onCreated(createdSlides[0])
  }

  return (
    <div
      className="fixed inset-0 z-[1060] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        musicPlayer.stop()
        onClose()
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Add Travel Story
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Add up to 6 sliding story cards · Live on Home for 24h
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              musicPlayer.stop()
              onClose()
            }}
            aria-label="Close story composer"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFilesChange(e.target.files)
            e.target.value = ''
          }}
        />

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {/* Live Story Preview */}
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
            <div className="relative w-44 aspect-[9/15] rounded-2xl overflow-hidden bg-slate-900 shrink-0 shadow-lg border border-slate-200 dark:border-slate-700">
              <img
                src={currentImage}
                alt={`Story slide ${safeIdx + 1}`}
                style={{ filter: FILTER_CSS[filter]?.css || 'none' }}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/75 pointer-events-none" />

              {slides.length > 1 && (
                <div className="absolute top-2.5 inset-x-2.5 flex gap-1">
                  {slides.map((_, idx) => (
                    <div
                      key={idx}
                      className={`flex-1 h-0.5 rounded-full ${
                        idx <= safeIdx ? 'bg-white' : 'bg-white/35'
                      }`}
                    />
                  ))}
                </div>
              )}

              {stickerOverlay && (
                <div className="absolute top-5 left-2.5 bg-black/65 text-white text-[10px] font-semibold px-2.5 py-1 rounded-lg">
                  {stickerOverlay}
                </div>
              )}

              <div className="absolute bottom-2.5 inset-x-2.5 space-y-1 text-white">
                {location.trim() && (
                  <div className="inline-flex items-center gap-1 text-[10px] font-semibold bg-black/50 px-2 py-0.5 rounded-md max-w-full truncate">
                    <MapPin className="w-2.5 h-2.5 text-[#38BDF8] shrink-0" />
                    <span className="truncate">{location.trim()}</span>
                  </div>
                )}
                {caption.trim() && (
                  <p className="text-[11px] font-medium leading-snug line-clamp-3">
                    {caption.trim()}
                  </p>
                )}
                {music && (
                  <div className="inline-flex items-center gap-1 text-[10px] text-sky-300 font-semibold truncate max-w-full">
                    <Music className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{music.title}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 w-full space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    runWithMediaPermission(
                      () => fileRef.current?.click(),
                      'Allow TravelMate to access your photos to upload a travel story.'
                    )
                  }
                  disabled={uploading}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95 disabled:opacity-60"
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{uploading ? 'Processing…' : 'Upload Photos'}</span>
                </button>
                {slides.length < 6 && (
                  <button
                    type="button"
                    onClick={handleAddSlideSlot}
                    className="min-h-[42px] px-3 rounded-xl border border-[#E6EAF2] dark:border-slate-700 bg-[#F8FAFF] dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer hover:border-[#0072FF]"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#0072FF]" />
                    <span>Slide</span>
                  </button>
                )}
              </div>

              {/* Multi-Slide Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {slides.map((sUrl, idx) => (
                  <div key={`${idx}-${sUrl.slice(0, 20)}`} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveSlideIdx(idx)}
                      className={`w-11 h-14 rounded-lg overflow-hidden border-2 cursor-pointer ${
                        idx === safeIdx
                          ? 'border-[#0072FF]'
                          : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img src={sUrl} alt={`Slide ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSlide(idx)}
                        aria-label={`Remove slide ${idx + 1}`}
                        className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center cursor-pointer shadow-xs"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Preset Backdrops */}
              <div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <ImagePlus className="w-3.5 h-3.5 text-[#0072FF]" />
                  <span>Choose backdrop for slide {safeIdx + 1}</span>
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {PROFILE_BANNER_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleSelectPreset(preset.url)}
                      className={`shrink-0 w-12 h-12 rounded-xl overflow-hidden border-2 cursor-pointer ${
                        currentImage === preset.url
                          ? 'border-[#0072FF]'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      title={preset.label}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>

              {/* Location & Caption */}
              <div className="space-y-2">
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Add location"
                    maxLength={60}
                    className="w-full min-h-[40px] pl-8 pr-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
                  />
                </div>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Write a quick story note..."
                  rows={2}
                  maxLength={180}
                  className="w-full p-2.5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF] resize-none"
                />
              </div>
            </div>
          </div>

          {/* Filter Presets */}
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[#0072FF]" />
              <span>Filter</span>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(Object.keys(FILTER_CSS) as FilterPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border shrink-0 cursor-pointer ${
                    filter === key
                      ? 'bg-[#0072FF] border-[#0072FF] text-white'
                      : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {FILTER_CSS[key].label}
                </button>
              ))}
            </div>
          </div>

          {/* Sticker & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                <Sticker className="w-3.5 h-3.5 text-[#0072FF]" />
                <span>Mood Sticker</span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setStickerOverlay('')}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border shrink-0 cursor-pointer ${
                    !stickerOverlay
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                      : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  None
                </button>
                {STICKER_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStickerOverlay(st)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border shrink-0 cursor-pointer ${
                      stickerOverlay === st
                        ? 'bg-[#0072FF] border-[#0072FF] text-white'
                        : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Category
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {STORY_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border shrink-0 cursor-pointer ${
                      category === cat
                        ? 'bg-[#0072FF] border-[#0072FF] text-white'
                        : 'bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Soundtrack Toggle */}
          <div className="rounded-2xl border border-[#E6EAF2] dark:border-slate-800 p-3 bg-[#F8FAFF] dark:bg-slate-800/40 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Music className="w-4 h-4 text-[#0072FF] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {music ? music.title : 'Add Story Soundtrack'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {music ? music.artist : 'Optional music clip for your story'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMusicPicker((v) => !v)}
                className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold text-[#0072FF] cursor-pointer shrink-0"
              >
                {showMusicPicker ? 'Hide Songs' : music ? 'Change' : 'Choose Song'}
              </button>
            </div>

            {showMusicPicker && (
              <MusicPickerPanel
                selected={music}
                onSelect={(track) => setMusic(track)}
                defaultClipSec={15}
              />
            )}
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 rounded-xl">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              musicPlayer.stop()
              onClose()
            }}
            className="min-h-[42px] px-4 rounded-xl border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handlePublish}
            className="min-h-[42px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer hover:opacity-95"
          >
            Publish Story ({slides.length})
          </button>
        </div>
      </div>
    </div>
  )
}
