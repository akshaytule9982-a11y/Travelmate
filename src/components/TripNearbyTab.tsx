import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, MapPin, Plus, Check, ExternalLink } from 'lucide-react'
import { askTravelAI } from '../hooks/useTravelAI'

export interface NearbySuggestion {
  id: string
  name: string
  distance: string
  whyVisit: string
  lat?: number
  lng?: number
}

function getNearbyCacheKey(tripId: string): string {
  return `travelmate_trip_nearby_ai_${tripId || 'trip'}`
}

function getSavedVisitKey(tripId: string): string {
  return `travelmate_trip_nearby_saved_${tripId || 'trip'}`
}

function loadCachedSuggestions(tripId: string): NearbySuggestion[] {
  try {
    const raw = localStorage.getItem(getNearbyCacheKey(tripId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function loadSavedPlaces(tripId: string): NearbySuggestion[] {
  try {
    const raw = localStorage.getItem(getSavedVisitKey(tripId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export default function TripNearbyTab({
  tripId,
  destination,
  country = 'India',
  route = '',
  existingItineraryPlaces = [],
  onSelectPlaceToVisit
}: {
  tripId: string
  destination: string
  country?: string
  route?: string
  existingItineraryPlaces?: string[]
  onSelectPlaceToVisit?: (place: NearbySuggestion, added: boolean) => void
}) {
  const [suggestions, setSuggestions] = useState<NearbySuggestion[]>(() =>
    loadCachedSuggestions(tripId)
  )
  const [savedPlaces, setSavedPlaces] = useState<NearbySuggestion[]>(() =>
    loadSavedPlaces(tripId)
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeFilter, setActiveFilter] = useState<'all' | 'wishlist'>('all')

  useEffect(() => {
    setSuggestions(loadCachedSuggestions(tripId))
    setSavedPlaces(loadSavedPlaces(tripId))
  }, [tripId])

  const fetchNearbyWithTravelAI = useCallback(async () => {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const excluded = existingItineraryPlaces
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 20)
        .join(', ')

      const prompt = `Suggest 6 nearby places near "${destination}, ${country}" (route: ${route || destination}) that are NOT already in the itinerary.
Already in itinerary (EXCLUDE THESE): ${excluded || 'None'}

Return ONLY valid JSON:
{"places":[{"name":"Place Name","distance":"e.g. 12 km away","whyVisit":"1 concise sentence","lat":number,"lng":number}]}`

      const raw = await askTravelAI(
        [{ role: 'user', parts: [{ text: prompt }] }],
        'chat',
        'You are TravelAI Local Discovery Guide. Return ONLY valid JSON with real nearby places NOT in the excluded itinerary list.'
      )

      const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
      const match = cleaned.match(/\{[\s\S]*\}/)
      const parsed = JSON.parse(match ? match[0] : cleaned)
      const rawArr: any[] = Array.isArray(parsed?.places) ? parsed.places : []
      const existingLower = existingItineraryPlaces.map(p => p.toLowerCase())

      const formatted: NearbySuggestion[] = rawArr
        .map((p: any, idx: number) => ({
          id: `nearby-${tripId}-${idx}-${Date.now()}`,
          name: String(p?.name || '').trim(),
          distance: String(p?.distance || `Near ${destination}`).trim(),
          whyVisit: String(p?.whyVisit || '').trim(),
          lat: Number.isFinite(Number(p?.lat)) ? Number(p.lat) : undefined,
          lng: Number.isFinite(Number(p?.lng)) ? Number(p.lng) : undefined
        }))
        .filter(
          p =>
            p.name.length > 0 &&
            !existingLower.some(
              ex => ex === p.name.toLowerCase() || (p.name.length > 5 && ex.includes(p.name.toLowerCase()))
            )
        )

      if (formatted.length > 0) {
        setSuggestions(formatted)
        try {
          localStorage.setItem(getNearbyCacheKey(tripId), JSON.stringify(formatted))
        } catch {}
      } else {
        setError('Could not load suggestions. Tap Refresh to try again.')
      }
    } catch {
      setError('Could not load suggestions right now.')
    } finally {
      setLoading(false)
    }
  }, [country, destination, existingItineraryPlaces, loading, route, tripId])

  useEffect(() => {
    const cached = loadCachedSuggestions(tripId)
    if (cached.length === 0) {
      fetchNearbyWithTravelAI()
    }
  }, [tripId])

  const isPlaceSaved = (name: string) =>
    savedPlaces.some(s => s.name.toLowerCase() === name.toLowerCase())

  const handleToggleVisit = (place: NearbySuggestion) => {
    const exists = isPlaceSaved(place.name)
    const next = exists
      ? savedPlaces.filter(s => s.name.toLowerCase() !== place.name.toLowerCase())
      : [place, ...savedPlaces]

    setSavedPlaces(next)
    try {
      localStorage.setItem(getSavedVisitKey(tripId), JSON.stringify(next))
    } catch {}
    onSelectPlaceToVisit?.(place, !exists)
  }

  const displayed = activeFilter === 'wishlist' ? savedPlaces : suggestions

  return (
    <div className="space-y-4">
      {/* Suggestions & Places to Visit Tabs Only */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
              activeFilter === 'all'
                ? 'bg-[#1A1D29] text-white'
                : 'bg-white border border-[#E6EAF2] text-[#4A5568]'
            }`}
          >
            Suggestions ({suggestions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('wishlist')}
            className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
              activeFilter === 'wishlist'
                ? 'bg-emerald-600 text-white'
                : 'bg-white border border-[#E6EAF2] text-[#4A5568]'
            }`}
          >
            Places to Visit ({savedPlaces.length})
          </button>
        </div>

        <button
          type="button"
          onClick={fetchNearbyWithTravelAI}
          disabled={loading}
          aria-label="Refresh suggestions"
          className="p-2 rounded-full bg-white border border-[#E6EAF2] text-[#4A5568] hover:text-[#1A1D29] cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#0072FF]' : ''}`} />
        </button>
      </div>

      {/* Loading */}
      {loading && suggestions.length === 0 && (
        <div className="space-y-3">
          {[1, 2, 3].map(n => (
            <div
              key={n}
              className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-5 animate-pulse space-y-2.5"
            >
              <div className="h-4 w-44 bg-slate-200 rounded" />
              <div className="h-3 w-full bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {error && displayed.length === 0 && !loading && (
        <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-6 text-center space-y-2">
          <p className="text-xs text-[#8B93A5]">{error}</p>
          <button
            type="button"
            onClick={fetchNearbyWithTravelAI}
            className="px-4 py-2 rounded-full bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty Wishlist */}
      {activeFilter === 'wishlist' && savedPlaces.length === 0 && !loading && (
        <div className="rounded-[1.5rem] bg-white border border-dashed border-[#CBD5E1] p-6 text-center">
          <div className="font-bold text-sm text-[#1A1D29]">No places added yet</div>
        </div>
      )}

      {/* Place Cards */}
      <div className="space-y-3">
        {displayed.map(place => {
          const saved = isPlaceSaved(place.name)
          const mapsQuery =
            place.lat && place.lng
              ? `${place.lat},${place.lng}`
              : `${place.name}, ${destination}, ${country}`

          return (
            <div
              key={place.id}
              className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 shadow-sm space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h4 className="font-bold text-base text-[#1A1D29]">{place.name}</h4>
                  <div className="text-xs text-[#8B93A5] flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-[#0072FF]" />
                    <span>{place.distance}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleVisit(place)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    saved
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#1A1D29] text-white hover:bg-black'
                  }`}
                >
                  {saved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{saved ? 'Added' : 'Add to Visit'}</span>
                </button>
              </div>

              {place.whyVisit && (
                <p className="text-xs sm:text-sm text-[#4A5568] leading-relaxed">{place.whyVisit}</p>
              )}

              <div className="flex justify-end">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[#0072FF] font-bold flex items-center gap-1 hover:underline"
                >
                  <span>Open in Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
