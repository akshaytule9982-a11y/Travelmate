import React, { useEffect, useState } from 'react'
import { Check, RectangleHorizontal, RectangleVertical, RotateCcw, Square } from 'lucide-react'
import {
  AspectMode,
  DEFAULT_OVERLAYS,
  DEFAULT_VISUALS,
  FilmGrade,
  OverlaySettings,
  TransitionStyle,
  TypographyStyle,
  VisualAdjustments
} from '../utils/journalTypes'

interface JournalLooksPanelProps {
  aspect: AspectMode
  grade: FilmGrade
  visuals: VisualAdjustments
  overlays: OverlaySettings
  previewImageUrl?: string
  onChangeAspect: (aspect: AspectMode) => void
  onChangeGrade: (grade: FilmGrade) => void
  onChangeVisuals: (visuals: VisualAdjustments) => void
  onChangeOverlays: (overlays: OverlaySettings) => void
}

const VIDEO_SIZES: { id: AspectMode; label: string; sub: string; icon: any }[] = [
  { id: '9:16', label: '9:16', sub: 'Story / Reel', icon: RectangleVertical },
  { id: '16:9', label: '16:9', sub: 'Widescreen', icon: RectangleHorizontal },
  { id: '1:1', label: '1:1', sub: 'Square', icon: Square }
]

const FILM_GRADES: {
  id: FilmGrade
  label: string
  stock: string
  swatch: string
  cssFilter: string
}[] = [
  {
    id: 'warm',
    label: 'Warm',
    stock: 'Kodak Gold',
    swatch: 'from-amber-600/80 via-stone-800 to-stone-950',
    cssFilter: 'sepia(0.22) contrast(1.04) saturate(1.12)'
  },
  {
    id: 'crisp',
    label: 'Crisp',
    stock: 'Ektachrome',
    swatch: 'from-sky-500/75 via-slate-800 to-slate-950',
    cssFilter: 'contrast(1.08) saturate(1.06) brightness(1.03)'
  },
  {
    id: 'noir',
    label: 'Noir',
    stock: 'Tri-X 400',
    swatch: 'from-zinc-400/60 via-zinc-800 to-black',
    cssFilter: 'grayscale(1) contrast(1.22)'
  },
  {
    id: 'golden',
    label: 'Golden',
    stock: 'Sunset 200',
    swatch: 'from-orange-500/80 via-amber-900 to-stone-950',
    cssFilter: 'sepia(0.32) saturate(1.22) brightness(1.04)'
  },
  {
    id: 'fujifilm',
    label: 'Fuji',
    stock: 'Pro 400H',
    swatch: 'from-emerald-600/70 via-slate-800 to-slate-950',
    cssFilter: 'contrast(0.96) saturate(0.95) hue-rotate(-6deg)'
  },
  {
    id: 'teal-amber',
    label: 'Cinema',
    stock: 'Anamorphic',
    swatch: 'from-teal-500/80 via-slate-800 to-amber-800',
    cssFilter: 'contrast(1.12) saturate(1.15)'
  }
]

const TRANSITIONS: { id: TransitionStyle; label: string }[] = [
  { id: 'crossfade', label: 'Fade' },
  { id: 'slide', label: 'Slide' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'whip', label: 'Whip' }
]

const TYPOGRAPHY_OPTIONS: {
  id: TypographyStyle
  label: string
  sampleClass: string
}[] = [
  { id: 'editorial', label: 'Serif', sampleClass: 'font-editorial' },
  { id: 'modern', label: 'Modern', sampleClass: 'font-sans' },
  { id: 'classic', label: 'Mono', sampleClass: 'font-mono' }
]

function GradePreviewThumb({
  src,
  alt,
  cssFilter,
  fallbackGradient,
  isCinema
}: {
  src?: string
  alt: string
  cssFilter: string
  fallbackGradient: string
  isCinema?: boolean
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])

  return (
    <div className={`relative w-full aspect-[4/3] overflow-hidden rounded-lg bg-gradient-to-br ${fallbackGradient}`}>
      {src && !failed && (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{ filter: cssFilter }}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      )}
      {isCinema && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-tr from-teal-500/20 via-transparent to-amber-500/25 mix-blend-screen pointer-events-none"
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent pointer-events-none"
      />
    </div>
  )
}

export default function JournalLooksPanel({
  aspect,
  grade,
  visuals,
  overlays,
  previewImageUrl,
  onChangeAspect,
  onChangeGrade,
  onChangeVisuals,
  onChangeOverlays
}: JournalLooksPanelProps) {
  const handleReset = () => {
    onChangeAspect('9:16')
    onChangeGrade('warm')
    onChangeVisuals(DEFAULT_VISUALS)
    onChangeOverlays({
      ...DEFAULT_OVERLAYS,
      creatorHandle: overlays.creatorHandle
    })
  }

  return (
    <div className="space-y-6 text-slate-100">
      {/* Frame Aspect Ratio */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-slate-300">Frame Format</h3>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">{aspect}</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {VIDEO_SIZES.map(sz => {
            const Icon = sz.icon
            const active = aspect === sz.id
            return (
              <button
                key={sz.id}
                type="button"
                onClick={() => onChangeAspect(sz.id)}
                className={`px-2.5 py-2.5 min-h-[56px] rounded-xl border text-center transition-all duration-150 cursor-pointer flex flex-col items-center justify-center gap-1 ${
                  active
                    ? 'bg-white text-[#0A0C12] border-white shadow-sm'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07] hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0072FF]' : 'text-[#38BDF8]'}`} />
                  <span>{sz.label}</span>
                </div>
                <span className={`text-[10px] whitespace-nowrap ${active ? 'text-slate-600' : 'text-slate-400'}`}>
                  {sz.sub}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Film Stock Grades with Live Photo Swatches */}
      <section className="space-y-3 pt-5 border-t border-white/[0.08]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-300">Film Look</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Live grade previewed on your cover</p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-semibold text-slate-300 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {FILM_GRADES.map(g => {
            const active = grade === g.id
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => onChangeGrade(g.id)}
                className={`group relative rounded-xl overflow-hidden border text-left transition-all duration-150 cursor-pointer ${
                  active
                    ? 'border-[#38BDF8] ring-1 ring-[#38BDF8]/60 bg-white/[0.06]'
                    : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                }`}
              >
                <GradePreviewThumb
                  src={previewImageUrl}
                  alt={g.label}
                  cssFilter={g.cssFilter}
                  fallbackGradient={g.swatch}
                  isCinema={g.id === 'teal-amber'}
                />
                {active && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#0072FF] text-white flex items-center justify-center shadow">
                    <Check className="w-3 h-3" />
                  </span>
                )}
                <div className="px-2 py-1.5 flex items-baseline justify-between gap-1">
                  <span className="text-xs font-bold text-white truncate">{g.label}</span>
                  <span className="text-[10px] text-slate-400 truncate hidden sm:inline">
                    {g.stock}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Optical Tone Controls */}
      <section className="space-y-3 pt-5 border-t border-white/[0.08]">
        <h3 className="text-xs font-semibold tracking-wide text-slate-300">Tone &amp; Atmosphere</h3>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          <label className="space-y-1.5 block">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium text-slate-300">Exposure</span>
              <span className="font-mono tabular-nums text-slate-400">{visuals.brightness}%</span>
            </div>
            <input
              type="range"
              min={80}
              max={125}
              step={1}
              value={visuals.brightness}
              onChange={e => onChangeVisuals({ ...visuals, brightness: Number(e.target.value) })}
              className="w-full accent-[#38BDF8] cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium text-slate-300">Contrast</span>
              <span className="font-mono tabular-nums text-slate-400">{visuals.contrast}%</span>
            </div>
            <input
              type="range"
              min={85}
              max={130}
              step={1}
              value={visuals.contrast}
              onChange={e => onChangeVisuals({ ...visuals, contrast: Number(e.target.value) })}
              className="w-full accent-[#38BDF8] cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium text-slate-300">Vibrance</span>
              <span className="font-mono tabular-nums text-slate-400">{visuals.saturation}%</span>
            </div>
            <input
              type="range"
              min={60}
              max={140}
              step={1}
              value={visuals.saturation}
              onChange={e => onChangeVisuals({ ...visuals, saturation: Number(e.target.value) })}
              className="w-full accent-[#38BDF8] cursor-pointer"
            />
          </label>

          <label className="space-y-1.5 block">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium text-slate-300">Vignette</span>
              <span className="font-mono tabular-nums text-slate-400">{visuals.vignette}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={80}
              step={2}
              value={visuals.vignette}
              onChange={e => onChangeVisuals({ ...visuals, vignette: Number(e.target.value) })}
              className="w-full accent-[#38BDF8] cursor-pointer"
            />
          </label>
        </div>
      </section>

      {/* Motion, Typography & Stamp Overlays */}
      <section className="space-y-4 pt-5 border-t border-white/[0.08]">
        <div className="space-y-2">
          <div className="text-xs font-semibold tracking-wide text-slate-300">Scene Transition</div>
          <div className="grid grid-cols-4 gap-1.5">
            {TRANSITIONS.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeOverlays({ ...overlays, transition: t.id })}
                className={`px-2 py-2 min-h-[38px] rounded-xl border text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  overlays.transition === t.id
                    ? 'bg-white text-[#0A0C12] border-white'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wide text-slate-300">Typeface</div>
            <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-xl">
              {TYPOGRAPHY_OPTIONS.map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onChangeOverlays({ ...overlays, typography: f.id })}
                  className={`flex-1 px-1.5 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                    overlays.typography === f.id
                      ? 'bg-white text-[#0A0C12]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <span className={`${f.sampleClass} text-[13px]`}>Aa</span>
                  <span className="text-[11px]">{f.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wide text-slate-300">Alignment</div>
            <div className="flex items-center gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => onChangeOverlays({ ...overlays, alignment: 'left' })}
                className={`flex-1 px-2 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  overlays.alignment === 'left'
                    ? 'bg-white text-[#0A0C12]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Left
              </button>
              <button
                type="button"
                onClick={() => onChangeOverlays({ ...overlays, alignment: 'center' })}
                className={`flex-1 px-2 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  overlays.alignment === 'center'
                    ? 'bg-white text-[#0A0C12]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Center
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold tracking-wide text-slate-300 block">
            Signature Handle
          </label>
          <input
            type="text"
            value={overlays.creatorHandle}
            onChange={e => onChangeOverlays({ ...overlays, creatorHandle: e.target.value })}
            placeholder="@yourhandle"
            className="w-full min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#38BDF8] transition-colors"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeVisuals({ ...visuals, filmGrain: !visuals.filmGrain })}
            className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-between ${
              visuals.filmGrain
                ? 'bg-white text-[#0A0C12] border-white'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            <span>35mm Film Grain</span>
            {visuals.filmGrain && <Check className="w-3.5 h-3.5 text-[#0072FF]" />}
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeOverlays({ ...overlays, showLocationStamp: !overlays.showLocationStamp })
            }
            className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-between ${
              overlays.showLocationStamp
                ? 'bg-white text-[#0A0C12] border-white'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            <span>Location Stamp</span>
            {overlays.showLocationStamp && <Check className="w-3.5 h-3.5 text-[#0072FF]" />}
          </button>
          <button
            type="button"
            onClick={() => onChangeOverlays({ ...overlays, showCounter: !overlays.showCounter })}
            className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-between ${
              overlays.showCounter
                ? 'bg-white text-[#0A0C12] border-white'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            <span>Scene Counter</span>
            {overlays.showCounter && <Check className="w-3.5 h-3.5 text-[#0072FF]" />}
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeOverlays({ ...overlays, showMusicCredit: !overlays.showMusicCredit })
            }
            className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-between ${
              overlays.showMusicCredit
                ? 'bg-white text-[#0A0C12] border-white'
                : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
            }`}
          >
            <span>Outro Credit</span>
            {overlays.showMusicCredit && <Check className="w-3.5 h-3.5 text-[#0072FF]" />}
          </button>
        </div>
      </section>
    </div>
  )
}
