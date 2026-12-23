import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CloudSun, Droplets, RefreshCw, Wind } from 'lucide-react'
import { askTravelAI } from '../hooks/useTravelAI'

export interface VisitedDayWeather {
  dayNumber: number
  placeName: string
  visitDate: string // YYYY-MM-DD
  visitDateFormatted: string
  condition: string
  icon: string
  tempC: number
  tempMaxC: number
  tempMinC: number
  precipProb: number
  windKmh: number
  savedAt?: number
}

interface TripWeatherWidgetProps {
  destinationId?: string
  destinationName?: string
  country?: string
  stateOrRegion?: string
  coordinates?: {
    lat: number
    lng: number
  }
  elevation?: string
  startDate?: string
  endDate?: string
  totalDays?: number
  isOngoing?: boolean
  completedDays?: number[]
  visitedWeather?: Record<number, VisitedDayWeather>
  onMarkDayVisited?: (dayNumber: number) => void
  onVisitedWeatherChange?: (records: Record<number, VisitedDayWeather>) => void
  itineraryDays?: {
    day: number
    route: string
    temp?: string
    cond?: string
    wear?: string
  }[]
}

export function getVisitedWeatherStorageKey(tripId: string): string {
  return `travelmate_visited_weather_v1_${tripId || 'trip'}`
}

export function loadVisitedWeather(
  tripId: string,
  initialRecords?: Record<number, VisitedDayWeather>
): Record<number, VisitedDayWeather> {
  try {
    const raw = localStorage.getItem(getVisitedWeatherStorageKey(tripId))
    const parsed = raw ? JSON.parse(raw) : null
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
      return parsed as Record<number, VisitedDayWeather>
    }
  } catch {}
  if (initialRecords && typeof initialRecords === 'object') {
    return initialRecords
  }
  return {}
}

export function saveVisitedWeather(
  tripId: string,
  records: Record<number, VisitedDayWeather>
): void {
  try {
    localStorage.setItem(getVisitedWeatherStorageKey(tripId), JSON.stringify(records))
  } catch {}
}

function getWeatherDetails(code: number): { condition: string; icon: string } {
  if (code === 0) return { condition: 'Clear Sky', icon: '☀️' }
  if (code === 1) return { condition: 'Mainly Sunny', icon: '🌤️' }
  if (code === 2) return { condition: 'Partly Cloudy', icon: '⛅' }
  if (code === 3) return { condition: 'Cloudy', icon: '☁️' }
  if (code >= 45 && code <= 48) return { condition: 'Foggy', icon: '🌫️' }
  if (code >= 51 && code <= 55) return { condition: 'Light Drizzle', icon: '🌦️' }
  if (code >= 61 && code <= 65) return { condition: 'Rain', icon: '🌧️' }
  if (code >= 71 && code <= 77) return { condition: 'Snow', icon: '🌨️' }
  if (code >= 80 && code <= 82) return { condition: 'Showers', icon: '🌧️' }
  if (code >= 85 && code <= 86) return { condition: 'Snow Showers', icon: '❄️' }
  if (code >= 95) return { condition: 'Thunderstorm', icon: '⛈️' }
  return { condition: 'Partly Cloudy', icon: '⛅' }
}

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDaysIso(startDate: string, offsetDays: number): string {
  try {
    const base = startDate ? new Date(startDate) : new Date()
    const d = isNaN(base.getTime()) ? new Date() : base
    d.setDate(d.getDate() + offsetDays)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  } catch {
    return getTodayIso()
  }
}

function formatDateReadable(isoDate: string): string {
  try {
    const d = new Date(isoDate)
    if (isNaN(d.getTime())) return isoDate
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  } catch {
    return isoDate
  }
}

function extractStagePlace(routeOrName: string, fallback: string): string {
  const str = String(routeOrName || '').trim()
  if (!str) return fallback
  const parts = str.split('→').map(s => s.trim()).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : str
}

/**
 * Fetches & saves the exact current weather and date when a user visits a destination day.
 */
export async function captureDayVisitWeather({
  tripId,
  dayNumber,
  placeName,
  country = 'India',
  coordinates
}: {
  tripId: string
  dayNumber: number
  placeName: string
  country?: string
  coordinates?: { lat: number; lng: number }
}): Promise<VisitedDayWeather> {
  const visitDate = getTodayIso()
  const visitDateFormatted = formatDateReadable(visitDate)

  let coords = coordinates || null
  let tempC = 24
  let tempMaxC = 26
  let tempMinC = 18
  let condition = 'Partly Cloudy'
  let icon = '⛅'
  let precipProb = 10
  let windKmh = 10

  try {
    const prompt = `Provide the current real-time weather and coordinates for "${placeName}, ${country}".
Return ONLY valid JSON:
{"lat":number,"lng":number,"tempC":number,"tempMaxC":number,"tempMinC":number,"condition":"string","icon":"emoji","precipProb":number,"windKmh":number}`
    const raw = await askTravelAI(
      [{ role: 'user', parts: [{ text: prompt }] }],
      'chat',
      'You are TravelAI Weather Service. Return ONLY valid JSON with accurate geographic coordinates and current weather.'
    )
    const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
    const match = cleaned.match(/\{[\s\S]*\}/)
    if (match) {
      const parsed = JSON.parse(match[0])
      if (!coords && Number.isFinite(Number(parsed?.lat)) && Number.isFinite(Number(parsed?.lng))) {
        coords = { lat: Number(parsed.lat), lng: Number(parsed.lng) }
      }
      if (Number.isFinite(Number(parsed?.tempC))) tempC = Math.round(Number(parsed.tempC))
      if (Number.isFinite(Number(parsed?.tempMaxC))) tempMaxC = Math.round(Number(parsed.tempMaxC))
      if (Number.isFinite(Number(parsed?.tempMinC))) tempMinC = Math.round(Number(parsed.tempMinC))
      if (parsed?.condition) condition = String(parsed.condition).trim()
      if (parsed?.icon) icon = String(parsed.icon).trim()
      if (Number.isFinite(Number(parsed?.precipProb))) precipProb = Math.round(Number(parsed.precipProb))
      if (Number.isFinite(Number(parsed?.windKmh))) windKmh = Math.round(Number(parsed.windKmh))
    }
  } catch {}

  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,windspeed_10m_max&current_weather=true&timezone=auto`
      const res = await fetch(url)
      if (res.ok) {
        const data = await res.json()
        if (data?.current_weather) {
          const details = getWeatherDetails(data.current_weather.weathercode ?? 1)
          tempC = Math.round(data.current_weather.temperature)
          condition = details.condition
          icon = details.icon
          windKmh = Math.round(data.current_weather.windspeed ?? windKmh)
        }
        if (data?.daily?.temperature_2m_max?.[0] !== undefined) {
          tempMaxC = Math.round(data.daily.temperature_2m_max[0])
        }
        if (data?.daily?.temperature_2m_min?.[0] !== undefined) {
          tempMinC = Math.round(data.daily.temperature_2m_min[0])
        }
        if (data?.daily?.precipitation_probability_max?.[0] !== undefined) {
          precipProb = Math.round(data.daily.precipitation_probability_max[0])
        }
      }
    } catch {}
  }

  const snapshot: VisitedDayWeather = {
    dayNumber,
    placeName,
    visitDate,
    visitDateFormatted,
    condition,
    icon,
    tempC,
    tempMaxC,
    tempMinC,
    precipProb,
    windKmh,
    savedAt: Date.now()
  }

  const existing = loadVisitedWeather(tripId)
  const updated = { ...existing, [dayNumber]: snapshot }
  saveVisitedWeather(tripId, updated)
  return snapshot
}

const WEATHER_AUTO_REFRESH_MS = 180000

export default function TripWeatherWidget({
  destinationId = 'trip',
  destinationName = 'Destination',
  country = 'India',
  stateOrRegion,
  coordinates,
  startDate = '',
  totalDays = 5,
  isOngoing = false,
  completedDays = [],
  visitedWeather: propVisitedWeather,
  onMarkDayVisited,
  onVisitedWeatherChange,
  itineraryDays = []
}: TripWeatherWidgetProps) {
  const [unit, setUnit] = useState<'C' | 'F'>('C')
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0)
  const [savedWeatherMap, setSavedWeatherMap] = useState<Record<number, VisitedDayWeather>>(() =>
    loadVisitedWeather(destinationId, propVisitedWeather)
  )
  const [dayWeatherList, setDayWeatherList] = useState<VisitedDayWeather[]>([])
  const [liveCurrentWeather, setLiveCurrentWeather] = useState<VisitedDayWeather | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [savingDayNum, setSavingDayNum] = useState<number | null>(null)
  const fetchingRef = useRef(false)

  useEffect(() => {
    const loaded = loadVisitedWeather(destinationId, propVisitedWeather)
    setSavedWeatherMap(loaded)
  }, [destinationId, propVisitedWeather])

  const toTemp = (tempC: number) => {
    if (unit === 'F') {
      return `${Math.round((tempC * 9) / 5 + 32)}°F`
    }
    return `${Math.round(tempC)}°C`
  }

  const buildDaySequenceMetadata = useCallback(() => {
    const daysCount = Math.max(1, itineraryDays.length || totalDays || 4)
    return Array.from({ length: daysCount }, (_, i) => {
      const dayNumber = itineraryDays[i]?.day ?? i + 1
      const route = itineraryDays[i]?.route || destinationName
      const placeName = extractStagePlace(route, destinationName)
      const plannedDate = startDate ? addDaysIso(startDate, i) : addDaysIso(getTodayIso(), i)
      return { dayNumber, placeName, plannedDate }
    })
  }, [destinationName, itineraryDays, startDate, totalDays])

  const loadWeatherData = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setIsLoading(true)

    const daysMeta = buildDaySequenceMetadata()
    const currentSaved = loadVisitedWeather(destinationId, propVisitedWeather)

    try {
      if (isOngoing) {
        // ONGOING TRIP: Show user's current live weather for active/current destination + saved visited days
        const nextUnvisited = daysMeta.find(d => !completedDays.includes(d.dayNumber)) || daysMeta[0]
        const activePlace = nextUnvisited?.placeName || destinationName
        const todayIso = getTodayIso()

        let coords = coordinates || null
        let liveItem: VisitedDayWeather = {
          dayNumber: nextUnvisited?.dayNumber || 1,
          placeName: activePlace,
          visitDate: todayIso,
          visitDateFormatted: formatDateReadable(todayIso),
          condition: 'Partly Cloudy',
          icon: '⛅',
          tempC: 24,
          tempMaxC: 26,
          tempMinC: 18,
          precipProb: 10,
          windKmh: 10
        }

        // Fetch area coordinates & baseline current weather via TravelAI
        const coordCacheKey = `travelmate_area_coords_${destinationId}_${activePlace.toLowerCase()}`
        try {
          const cachedCoords = localStorage.getItem(coordCacheKey)
          if (cachedCoords) {
            const c = JSON.parse(cachedCoords)
            if (Number.isFinite(Number(c?.lat)) && Number.isFinite(Number(c?.lng))) {
              coords = { lat: Number(c.lat), lng: Number(c.lng) }
            }
          }
        } catch {}

        try {
          const prompt = `Provide current weather and coordinates for "${activePlace}, ${country}" (${stateOrRegion || ''}) on ${todayIso}.
Return ONLY valid JSON:
{"lat":number,"lng":number,"tempC":number,"tempMaxC":number,"tempMinC":number,"condition":"string","icon":"emoji","precipProb":number,"windKmh":number}`
          const raw = await askTravelAI(
            [{ role: 'user', parts: [{ text: prompt }] }],
            'chat',
            'You are TravelAI Weather Service. Return ONLY valid JSON with real geographic coordinates and current weather.'
          )
          const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
          const match = cleaned.match(/\{[\s\S]*\}/)
          if (match) {
            const parsed = JSON.parse(match[0])
            if (Number.isFinite(Number(parsed?.lat)) && Number.isFinite(Number(parsed?.lng))) {
              coords = { lat: Number(parsed.lat), lng: Number(parsed.lng) }
              try {
                localStorage.setItem(coordCacheKey, JSON.stringify(coords))
              } catch {}
            }
            liveItem = {
              ...liveItem,
              tempC: Number.isFinite(Number(parsed?.tempC)) ? Math.round(Number(parsed.tempC)) : liveItem.tempC,
              tempMaxC: Number.isFinite(Number(parsed?.tempMaxC)) ? Math.round(Number(parsed.tempMaxC)) : liveItem.tempMaxC,
              tempMinC: Number.isFinite(Number(parsed?.tempMinC)) ? Math.round(Number(parsed.tempMinC)) : liveItem.tempMinC,
              condition: parsed?.condition ? String(parsed.condition).trim() : liveItem.condition,
              icon: parsed?.icon ? String(parsed.icon).trim() : liveItem.icon,
              precipProb: Number.isFinite(Number(parsed?.precipProb)) ? Math.round(Number(parsed.precipProb)) : liveItem.precipProb,
              windKmh: Number.isFinite(Number(parsed?.windKmh)) ? Math.round(Number(parsed.windKmh)) : liveItem.windKmh
            }
          }
        } catch {}

        let liveForecastDaily: any = null
        if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
          try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,windspeed_10m_max&current_weather=true&timezone=auto`
            const res = await fetch(url)
            if (res.ok) {
              const data = await res.json()
              liveForecastDaily = data?.daily
              if (data?.current_weather) {
                const details = getWeatherDetails(data.current_weather.weathercode ?? 1)
                liveItem = {
                  ...liveItem,
                  tempC: Math.round(data.current_weather.temperature),
                  condition: details.condition,
                  icon: details.icon,
                  windKmh: Math.round(data.current_weather.windspeed ?? liveItem.windKmh),
                  tempMaxC:
                    data.daily?.temperature_2m_max?.[0] !== undefined
                      ? Math.round(data.daily.temperature_2m_max[0])
                      : liveItem.tempMaxC,
                  tempMinC:
                    data.daily?.temperature_2m_min?.[0] !== undefined
                      ? Math.round(data.daily.temperature_2m_min[0])
                      : liveItem.tempMinC,
                  precipProb:
                    data.daily?.precipitation_probability_max?.[0] !== undefined
                      ? Math.round(data.daily.precipitation_probability_max[0])
                      : liveItem.precipProb
                }
              }
            }
          } catch {}
        }

        setLiveCurrentWeather(liveItem)

        const builtOngoingDays: VisitedDayWeather[] = daysMeta.map((d, idx) => {
          const saved = currentSaved[d.dayNumber]
          if (saved) return saved

          const code = liveForecastDaily?.weathercode?.[idx]
          const details = typeof code === 'number' ? getWeatherDetails(code) : null
          const maxC =
            liveForecastDaily?.temperature_2m_max?.[idx] !== undefined
              ? Math.round(liveForecastDaily.temperature_2m_max[idx])
              : liveItem.tempMaxC
          const minC =
            liveForecastDaily?.temperature_2m_min?.[idx] !== undefined
              ? Math.round(liveForecastDaily.temperature_2m_min[idx])
              : liveItem.tempMinC

          return {
            dayNumber: d.dayNumber,
            placeName: d.placeName,
            visitDate: todayIso,
            visitDateFormatted: formatDateReadable(todayIso),
            condition: details?.condition || liveItem.condition,
            icon: details?.icon || liveItem.icon,
            tempC: maxC,
            tempMaxC: maxC,
            tempMinC: minC,
            precipProb:
              liveForecastDaily?.precipitation_probability_max?.[idx] !== undefined
                ? Math.round(liveForecastDaily.precipitation_probability_max[idx])
                : liveItem.precipProb,
            windKmh:
              liveForecastDaily?.windspeed_10m_max?.[idx] !== undefined
                ? Math.round(liveForecastDaily.windspeed_10m_max[idx])
                : liveItem.windKmh
          }
        })

        setDayWeatherList(builtOngoingDays)
      } else {
        // COMPLETED TRIP: Show destination weather when user visited in day-wise sequence
        const missingDays = daysMeta.filter(d => !currentSaved[d.dayNumber])
        let updatedSaved = { ...currentSaved }

        if (missingDays.length > 0) {
          try {
            const stagesPrompt = missingDays
              .map(d => `Day ${d.dayNumber}: ${d.placeName} (Date visited: ${d.plannedDate})`)
              .join('\n')

            const prompt = `Provide the day-wise weather for "${destinationName}, ${country}" when the user visited each destination on these exact dates:
${stagesPrompt}

Return ONLY valid JSON:
{"days":[{"dayNumber":number,"placeName":"string","visitDate":"YYYY-MM-DD","condition":"string","icon":"emoji","tempC":number,"tempMaxC":number,"tempMinC":number,"precipProb":number,"windKmh":number}]}`

            const raw = await askTravelAI(
              [{ role: 'user', parts: [{ text: prompt }] }],
              'chat',
              'You are TravelAI Historical & Destination Weather Service. Return ONLY valid JSON with day-by-day weather in sequence matching each destination and date visited.'
            )

            const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
            const match = cleaned.match(/\{[\s\S]*\}/)
            if (match) {
              const parsed = JSON.parse(match[0])
              const arr: any[] = Array.isArray(parsed?.days) ? parsed.days : []
              arr.forEach((item: any, idx: number) => {
                const fallbackMeta = missingDays[idx]
                const dayNum = Number(item?.dayNumber) || fallbackMeta?.dayNumber
                if (!dayNum) return
                const matchedMeta = daysMeta.find(d => d.dayNumber === dayNum) || fallbackMeta
                const visitDate = String(item?.visitDate || matchedMeta?.plannedDate || getTodayIso())
                updatedSaved[dayNum] = {
                  dayNumber: dayNum,
                  placeName: String(item?.placeName || matchedMeta?.placeName || destinationName).trim(),
                  visitDate,
                  visitDateFormatted: formatDateReadable(visitDate),
                  condition: String(item?.condition || 'Partly Cloudy').trim(),
                  icon: String(item?.icon || '⛅').trim(),
                  tempC: Number.isFinite(Number(item?.tempC)) ? Math.round(Number(item.tempC)) : 20,
                  tempMaxC: Number.isFinite(Number(item?.tempMaxC))
                    ? Math.round(Number(item.tempMaxC))
                    : 22,
                  tempMinC: Number.isFinite(Number(item?.tempMinC))
                    ? Math.round(Number(item.tempMinC))
                    : 14,
                  precipProb: Number.isFinite(Number(item?.precipProb))
                    ? Math.round(Number(item.precipProb))
                    : 10,
                  windKmh: Number.isFinite(Number(item?.windKmh))
                    ? Math.round(Number(item.windKmh))
                    : 10,
                  savedAt: Date.now()
                }
              })
              saveVisitedWeather(destinationId, updatedSaved)
              setSavedWeatherMap(updatedSaved)
              onVisitedWeatherChange?.(updatedSaved)
            }
          } catch {}
        }

        const builtCompletedDays: VisitedDayWeather[] = daysMeta
          .map(d => {
            if (updatedSaved[d.dayNumber]) return updatedSaved[d.dayNumber]
            return {
              dayNumber: d.dayNumber,
              placeName: d.placeName,
              visitDate: d.plannedDate,
              visitDateFormatted: formatDateReadable(d.plannedDate),
              condition: 'Partly Cloudy',
              icon: '⛅',
              tempC: 22,
              tempMaxC: 24,
              tempMinC: 16,
              precipProb: 10,
              windKmh: 10
            }
          })
          .sort((a, b) => a.dayNumber - b.dayNumber)

        setDayWeatherList(builtCompletedDays)
      }
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [
    buildDaySequenceMetadata,
    completedDays,
    coordinates,
    country,
    destinationId,
    destinationName,
    isOngoing,
    onVisitedWeatherChange,
    propVisitedWeather,
    stateOrRegion
  ])

  useEffect(() => {
    setSelectedDayIndex(0)
    loadWeatherData()

    if (!isOngoing) return

    const intervalId = window.setInterval(() => {
      loadWeatherData()
    }, WEATHER_AUTO_REFRESH_MS)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadWeatherData()
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [destinationId, isOngoing])

  const handleMarkVisitedHere = async (day: VisitedDayWeather) => {
    if (savingDayNum === day.dayNumber) return
    setSavingDayNum(day.dayNumber)
    try {
      const snapshot = await captureDayVisitWeather({
        tripId: destinationId,
        dayNumber: day.dayNumber,
        placeName: day.placeName,
        country,
        coordinates
      })
      const nextMap = { ...savedWeatherMap, [day.dayNumber]: snapshot }
      setSavedWeatherMap(nextMap)
      setDayWeatherList(prev =>
        prev.map(item => (item.dayNumber === day.dayNumber ? snapshot : item))
      )
      onVisitedWeatherChange?.(nextMap)
      onMarkDayVisited?.(day.dayNumber)
    } finally {
      setSavingDayNum(null)
    }
  }

  const activeCompletedDay = dayWeatherList[selectedDayIndex] || dayWeatherList[0]
  const heroWeather = isOngoing ? liveCurrentWeather || dayWeatherList[0] : activeCompletedDay

  return (
    <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shrink-0">
            <CloudSun className="w-4.5 h-4.5" />
          </div>
          <h3 className="font-bold text-sm sm:text-base text-[#1A1D29] truncate">
            {destinationName}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadWeatherData}
            disabled={isLoading}
            aria-label="Refresh weather"
            className="p-1.5 rounded-full hover:bg-[#F8FAFF] text-[#8B93A5] hover:text-[#1A1D29] border border-[#E6EAF2] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#0072FF]' : ''}`} />
          </button>

          <div className="flex items-center bg-[#F8FAFF] border border-[#E6EAF2] rounded-full p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setUnit('C')}
              className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                unit === 'C' ? 'bg-[#0072FF] text-white shadow-xs' : 'text-[#8B93A5]'
              }`}
            >
              °C
            </button>
            <button
              type="button"
              onClick={() => setUnit('F')}
              className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                unit === 'F' ? 'bg-[#0072FF] text-white shadow-xs' : 'text-[#8B93A5]'
              }`}
            >
              °F
            </button>
          </div>
        </div>
      </div>

      {/* Hero Weather Card */}
      {heroWeather ? (
        <div className="rounded-2xl bg-gradient-to-br from-[#0B0E1A] via-[#141B30] to-[#1E284A] text-white p-4 sm:p-5 shadow-md border border-[#232B42]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#00C6FF] truncate">
                {isOngoing
                  ? `Current Weather • ${heroWeather.placeName}`
                  : `Day ${heroWeather.dayNumber} • ${heroWeather.placeName} • ${heroWeather.visitDateFormatted}`}
              </div>
              <div className="flex items-baseline gap-2.5 mt-1.5">
                <span className="text-4xl font-extrabold tracking-tight text-white">
                  {toTemp(heroWeather.tempC)}
                </span>
                <span className="text-xs text-white/70 font-medium">
                  {toTemp(heroWeather.tempMaxC)} / {toTemp(heroWeather.tempMinC)}
                </span>
              </div>
              <div className="text-sm text-white/90 font-medium mt-1">
                {heroWeather.condition}
              </div>
            </div>

            <div className="text-5xl shrink-0">{heroWeather.icon}</div>
          </div>

          <div className="flex items-center gap-6 mt-4 pt-3 border-t border-white/15 text-xs">
            <div className="flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-white/70">Rain:</span>
              <span className="font-bold text-white">{heroWeather.precipProb}%</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5 text-teal-400" />
              <span className="text-white/70">Wind:</span>
              <span className="font-bold text-white">{heroWeather.windKmh} km/h</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] p-6 text-center text-xs text-[#8B93A5]">
          Loading weather...
        </div>
      )}

      {/* Day-wise Sequence */}
      {dayWeatherList.length > 0 && (
        <div className="space-y-2">
          {dayWeatherList.map((day, idx) => {
            const isVisited = Boolean(savedWeatherMap[day.dayNumber]) || completedDays.includes(day.dayNumber)
            const isSelected = !isOngoing && selectedDayIndex === idx

            return (
              <div
                key={day.dayNumber}
                onClick={() => {
                  if (!isOngoing) setSelectedDayIndex(idx)
                }}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition-all ${
                  !isOngoing ? 'cursor-pointer' : ''
                } ${
                  isSelected
                    ? 'bg-[#1A1D29] text-white border-[#1A1D29]'
                    : 'bg-[#F8FAFF] border-[#E6EAF2] text-[#1A1D29]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-2xl shrink-0">{day.icon}</span>
                  <div className="min-w-0">
                    <div className="font-bold text-xs sm:text-sm truncate">
                      Day {day.dayNumber} • {day.placeName}
                    </div>
                    <div className={`text-[11px] truncate ${isSelected ? 'text-white/75' : 'text-[#8B93A5]'}`}>
                      {isOngoing
                        ? isVisited
                          ? `Saved ${day.visitDateFormatted} • ${day.condition}`
                          : day.condition
                        : `${day.visitDateFormatted} • ${day.condition}`}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div className="font-bold text-xs sm:text-sm">{toTemp(day.tempC)}</div>
                    <div className={`text-[10px] ${isSelected ? 'text-white/70' : 'text-[#8B93A5]'}`}>
                      {toTemp(day.tempMaxC)} / {toTemp(day.tempMinC)}
                    </div>
                  </div>

                  {isOngoing && (
                    <button
                      type="button"
                      onClick={() => handleMarkVisitedHere(day)}
                      disabled={savingDayNum === day.dayNumber}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                        isVisited
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#1A1D29] text-white hover:bg-black'
                      }`}
                    >
                      {isVisited && <Check className="w-3 h-3" />}
                      <span>
                        {savingDayNum === day.dayNumber
                          ? 'Saving...'
                          : isVisited
                            ? 'Visited'
                            : 'Mark Visited'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
