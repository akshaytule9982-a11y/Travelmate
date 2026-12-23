import { useMemo, useState } from 'react'
import { Film, Navigation } from 'lucide-react'
import JourneyVideoStudio, { VideoStop } from './JourneyVideoStudio'
import TripNavigationMap from './TripNavigationMap'

export interface TripMapStop {
  name: string
  lat: number
  lng: number
  day: number
  km: number
  image?: string
}

export default function TripMap({ trip }: { trip: any }) {
  const [viewMode, setViewMode] = useState<'navigation' | 'video'>('navigation')

  const initialStops: VideoStop[] = useMemo(() => {
    const raw: any[] = Array.isArray(trip?.stops) ? trip.stops : []
    return raw
      .map((s: any, idx: number) => ({
        name: String(s?.name || '').trim(),
        lat: Number(s?.lat),
        lng: Number(s?.lng),
        day: typeof s?.day === 'number' ? s.day : Number(s?.day) || idx + 1,
        km: typeof s?.km === 'number' ? s.km : Number(s?.km) || 0,
        image: s?.image ? String(s.image).trim() : undefined,
      }))
      .filter(
        s =>
          s.name &&
          Number.isFinite(s.lat) &&
          Number.isFinite(s.lng) &&
          (Math.abs(s.lat) > 0.01 || Math.abs(s.lng) > 0.01)
      )
  }, [trip?.stops])

  return (
    <div className="space-y-3 font-['Plus_Jakarta_Sans',sans-serif]">
      <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setViewMode('navigation')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
            viewMode === 'navigation'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Navigation className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>Maps Navigation</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('video')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
            viewMode === 'video'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Film className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>Route Video</span>
        </button>
      </div>

      {viewMode === 'navigation' ? (
        <TripNavigationMap trip={trip} />
      ) : (
        <JourneyVideoStudio trip={trip} initialStops={initialStops} />
      )}
    </div>
  )
}
