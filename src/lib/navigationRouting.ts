import { TRIP_REGISTRY, TripRegistryItem, findTripRegistryMeta } from '../data/tripRegistry'
import { VISITED_PLACES, FUTURE_PLACES } from '../data/globePlaces'
import { haversineKm, lookupPlaceCoords } from './geoDistance'

export type TravelMode = 'DRIVING' | 'WALKING' | 'TWO_WHEELER'
export type MapLayerMode = 'roadmap' | 'satellite' | 'terrain'

export interface NavPoint {
  id: string
  name: string
  subtitle?: string
  road?: string
  locality?: string
  city?: string
  lat: number
  lng: number
  day?: number
  km?: number
  image?: string
}

export interface NavLaneInfo {
  indications: string[]
  valid: boolean
}

export interface NavStep {
  instruction: string
  distanceMeters: number
  durationSeconds: number
  avgSpeedKmh?: number
  maneuver?: string
  modifier?: string
  roadName?: string
  ref?: string
  roadType?: string
  destinations?: string
  exits?: string
  rotaryName?: string
  classes?: string[]
  lanes?: NavLaneInfo[]
  location: [number, number] // [lat, lng]
  midpoint?: [number, number] // [lat, lng]
}

export interface NavRoadLabel {
  label: string
  ref?: string
  lat: number
  lng: number
  distanceMeters: number
}

export interface NavRoadSegment {
  id: string
  name: string
  ref?: string
  roadType: string
  distanceMeters: number
  durationSeconds: number
  avgSpeedKmh: number
  classes: string[]
  destinations?: string
  exits?: string
  lat: number
  lng: number
}

export interface NavRouteAdvisories {
  hasTolls: boolean
  hasHighways: boolean
  hasFerries: boolean
  hasTunnels: boolean
  hasUnpaved: boolean
}

export interface ComputedRoute {
  distanceMeters: number
  durationSeconds: number
  geometry: [number, number][] // [lat, lng]
  steps: NavStep[]
  majorRoads?: string[]
  roadLabels?: NavRoadLabel[]
  roadSegments?: NavRoadSegment[]
  advisories?: NavRouteAdvisories
  source: 'google' | 'osrm' | 'direct'
  isAirOrLongHaul?: boolean
  isPreliminary?: boolean
}

export interface NavTripOption {
  id: string
  title: string
  subtitle: string
  badge: string
  stops: NavPoint[]
  rawTrip?: any
}

const KNOWN_STORAGE_KEYS = [
  'travelmate_ongoing_trips',
  'travelmate_completed_trips',
  'travelmate_trips',
  'polar_trips',
  'travelmate_user_trips',
]

export function formatNavDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m'
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  const km = meters / 1000
  return km < 100 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString()} km`
}

export function formatNavDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 min'
  const totalMin = Math.max(1, Math.round(seconds / 60))
  const days = Math.floor(totalMin / (60 * 24))
  const hours = Math.floor((totalMin % (60 * 24)) / 60)
  const mins = totalMin % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`
  return `${mins} min`
}

export function formatEtaClock(seconds: number): string {
  const eta = new Date(Date.now() + Math.max(60, seconds) * 1000)
  return eta.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function extractTripStops(trip: any): NavPoint[] {
  if (!trip) return []
  const points: NavPoint[] = []
  const seenNames = new Set<string>()

  const pushPoint = (p: Partial<NavPoint> & { name?: string; lat?: number; lng?: number }, idx: number) => {
    const name = String(p.name || '').trim()
    const lat = Number(p.lat)
    const lng = Number(p.lng)
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return
    if (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001) return
    const key = name.toLowerCase()
    if (seenNames.has(key)) return
    seenNames.add(key)
    points.push({
      id: p.id || `stop-${idx}-${key.replace(/[^a-z0-9]/g, '')}`,
      name,
      subtitle: p.subtitle,
      lat,
      lng,
      day: typeof p.day === 'number' ? p.day : idx + 1,
      km: typeof p.km === 'number' ? p.km : 0,
      image: p.image,
    })
  }

  // 1. Direct trip stops
  if (Array.isArray(trip.stops)) {
    trip.stops.forEach((s: any, idx: number) => {
      pushPoint(
        {
          name: s?.name,
          lat: Number(s?.lat),
          lng: Number(s?.lng),
          day: Number(s?.day) || idx + 1,
          km: Number(s?.km) || 0,
          image: s?.image,
        },
        idx
      )
    })
  }

  // 2. Stops inside itinerary / days
  const dayList: any[] = Array.isArray(trip.itinerary)
    ? trip.itinerary
    : Array.isArray(trip.days)
      ? trip.days
      : []

  if (points.length === 0 && dayList.length > 0) {
    dayList.forEach((d: any, idx: number) => {
      if (Array.isArray(d?.stops)) {
        d.stops.forEach((s: any, sIdx: number) => {
          pushPoint(
            {
              name: s?.name,
              lat: Number(s?.lat),
              lng: Number(s?.lng),
              day: Number(s?.day || d?.day) || idx + 1,
              km: Number(s?.km) || 0,
              image: s?.image,
            },
            idx * 10 + sIdx
          )
        })
      }
    })
  }

  // 3. Parse route string arrows "Origin -> Stop 1 -> Destination"
  if (points.length === 0) {
    const routeStr = String(trip.routeSummary || trip.route || '').trim()
    const parts = routeStr
      .split(/→|->|\bto\b/i)
      .map(s => s.trim())
      .filter(Boolean)

    parts.forEach((part, idx) => {
      const coord = lookupPlaceCoords(part)
      if (coord) {
        pushPoint({ name: part, lat: coord.lat, lng: coord.lng, day: idx + 1 }, idx)
      }
    })
  }

  // 4. Parse origin + destination fallback
  if (points.length === 0) {
    const originName = String(trip.origin || trip.fromCity || '').trim()
    const originCoord = originName ? lookupPlaceCoords(originName) : null
    if (originCoord) {
      pushPoint({ name: originName, lat: originCoord.lat, lng: originCoord.lng, day: 1 }, 0)
    }

    const destName = String(trip.destination || trip.title || trip.name || '').trim()
    const destCoord =
      (Number.isFinite(Number(trip?.coordinates?.lat)) &&
      Number.isFinite(Number(trip?.coordinates?.lng)) &&
      (Math.abs(Number(trip.coordinates.lat)) > 0.01 || Math.abs(Number(trip.coordinates.lng)) > 0.01)
        ? { lat: Number(trip.coordinates.lat), lng: Number(trip.coordinates.lng) }
        : null) ||
      lookupPlaceCoords(destName) ||
      lookupPlaceCoords(trip.stateOrRegion) ||
      lookupPlaceCoords(trip.country)

    if (destCoord && destName) {
      pushPoint(
        {
          name: destName,
          lat: destCoord.lat,
          lng: destCoord.lng,
          day: Math.max(1, dayList.length || 1),
        },
        points.length
      )
    }
  }

  // 5. Fallback to matching registry stops
  if (points.length === 0) {
    const meta = findTripRegistryMeta(
      `${trip.id || ''} ${trip.destination || ''} ${trip.title || ''}`
    )
    if (meta?.stops && meta.stops.length > 0) {
      meta.stops.forEach((s, idx) => pushPoint(s, idx))
    } else if (meta) {
      pushPoint(
        {
          name: meta.destination,
          lat: meta.coordinates.lat,
          lng: meta.coordinates.lng,
          day: 1,
          image: meta.coverImage,
        },
        0
      )
    }
  }

  // If trip only has 1 point (destination only), prepend origin if resolvable
  if (points.length === 1) {
    const originName = String(trip.origin || trip.fromCity || '').trim()
    const originCoord = originName ? lookupPlaceCoords(originName) : null
    if (
      originCoord &&
      haversineKm(originCoord.lat, originCoord.lng, points[0].lat, points[0].lng) > 5
    ) {
      return [
        {
          id: `origin-${originName.toLowerCase()}`,
          name: originName,
          lat: originCoord.lat,
          lng: originCoord.lng,
          day: 1,
          km: 0,
        },
        points[0],
      ]
    }
  }

  return points
}

export function loadSavedTripsForNav(): NavTripOption[] {
  const options: NavTripOption[] = []
  const seenIds = new Set<string>()

  const pushOption = (trip: any, badge: string) => {
    if (!trip) return
    const stops = extractTripStops(trip)
    if (stops.length === 0) return
    const id = String(trip.id || trip.destination || trip.title || stops[0].name).trim()
    const normId = id.toLowerCase()
    if (seenIds.has(normId)) return
    seenIds.add(normId)

    const title = String(trip.title || trip.destination || stops[stops.length - 1].name).trim()
    const subtitle =
      stops.length >= 2
        ? `${stops[0].name} → ${stops[stops.length - 1].name} • ${stops.length} stops`
        : `${stops[0].name} • Destination`

    options.push({
      id,
      title,
      subtitle,
      badge,
      stops,
      rawTrip: trip,
    })
  }

  try {
    for (const key of KNOWN_STORAGE_KEYS) {
      const raw = localStorage.getItem(key)
      const parsed = raw ? JSON.parse(raw) : []
      if (!Array.isArray(parsed)) continue
      parsed.forEach((t: any) => {
        const statusLower = String(t?.status || '').trim().toLowerCase()
        const isCompletedItem = statusLower === 'completed'
        const badge = isCompletedItem
          ? 'Completed'
          : key.includes('ongoing') || ['ongoing', 'planning', 'planned', 'upcoming'].includes(statusLower)
            ? 'Ongoing'
            : key.includes('completed')
              ? 'Completed'
              : 'Saved'
        pushOption(t, badge)
      })
    }
  } catch {}

  Object.values(TRIP_REGISTRY).forEach((reg: TripRegistryItem) => {
    pushOption(reg, reg.isInternational ? 'Global Route' : 'India Route')
  })

  return options
}

const routeMemoryCache = new Map<string, ComputedRoute>()
const inFlightRouteRequests = new Map<string, Promise<ComputedRoute>>()
const searchMemoryCache = new Map<string, NavPoint[]>()
const reverseMemoryCache = new Map<string, NavPoint>()

export function getRouteCacheKey(waypoints: NavPoint[], mode: TravelMode): string {
  const coords = waypoints.map(w => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join(';')
  return `v4|${mode}|${coords}`
}

export function getCachedOsrmRoute(waypoints: NavPoint[], mode: TravelMode): ComputedRoute | null {
  if (waypoints.length < 2) return null
  return routeMemoryCache.get(getRouteCacheKey(waypoints, mode)) || null
}

export function buildInstantEstimatedRoute(
  waypoints: NavPoint[],
  mode: TravelMode
): ComputedRoute {
  if (waypoints.length < 2) {
    const p = waypoints[0]
    return {
      distanceMeters: 0,
      durationSeconds: 0,
      geometry: p ? [[p.lat, p.lng]] : [],
      steps: [],
      source: 'direct',
    }
  }

  let totalAirKm = 0
  for (let i = 1; i < waypoints.length; i++) {
    totalAirKm += haversineKm(
      waypoints[i - 1].lat,
      waypoints[i - 1].lng,
      waypoints[i].lat,
      waypoints[i].lng
    )
  }

  const isAirOrLongHaul = totalAirKm > 1500
  const roadDetourFactor = isAirOrLongHaul ? 1.0 : mode === 'WALKING' ? 1.15 : 1.18
  const base = buildDirectRoute(waypoints, mode, isAirOrLongHaul, roadDetourFactor)
  return {
    ...base,
    isPreliminary: totalAirKm <= 4500 && !(mode === 'WALKING' && totalAirKm > 450),
  }
}

export async function fetchOsrmRoute(
  waypoints: NavPoint[],
  mode: TravelMode,
  signal?: AbortSignal
): Promise<ComputedRoute> {
  if (waypoints.length < 2) {
    const p = waypoints[0]
    return {
      distanceMeters: 0,
      durationSeconds: 0,
      geometry: p ? [[p.lat, p.lng]] : [],
      steps: [],
      source: 'direct',
    }
  }

  const cacheKey = getRouteCacheKey(waypoints, mode)
  const cached = routeMemoryCache.get(cacheKey)
  if (cached) return cached

  let totalAirKm = 0
  for (let i = 1; i < waypoints.length; i++) {
    totalAirKm += haversineKm(
      waypoints[i - 1].lat,
      waypoints[i - 1].lng,
      waypoints[i].lat,
      waypoints[i].lng
    )
  }

  if (totalAirKm > 4500 || (mode === 'WALKING' && totalAirKm > 450)) {
    const direct = buildDirectRoute(waypoints, mode, totalAirKm > 1500, 1.0)
    routeMemoryCache.set(cacheKey, direct)
    return direct
  }

  const existingInFlight = inFlightRouteRequests.get(cacheKey)
  if (existingInFlight) {
    return existingInFlight
  }

  const fetchPromise = (async (): Promise<ComputedRoute> => {
    const payload = JSON.stringify({
      mode,
      waypoints: waypoints.map(w => ({ lat: w.lat, lng: w.lng, name: w.name })),
    })

    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) break
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), attempt === 0 ? 14000 : 12000)
      const onExternalAbort = () => controller.abort()
      signal?.addEventListener('abort', onExternalAbort, { once: true })

      try {
        const res = await fetch('/api/nav/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: controller.signal,
        })
        if (res.ok) {
          const data = await res.json()
          if (
            data &&
            !data.fallbackDirect &&
            Array.isArray(data.geometry) &&
            data.geometry.length >= 2 &&
            Number(data.distanceMeters) > 0
          ) {
            const computed: ComputedRoute = {
              distanceMeters: Number(data.distanceMeters),
              durationSeconds: Number(data.durationSeconds),
              geometry: data.geometry,
              steps: Array.isArray(data.steps) ? data.steps : [],
              majorRoads: Array.isArray(data.majorRoads) ? data.majorRoads : [],
              roadLabels: Array.isArray(data.roadLabels) ? data.roadLabels : [],
              roadSegments: Array.isArray(data.roadSegments) ? data.roadSegments : [],
              advisories: data.advisories || undefined,
              source: 'osrm',
            }
            if (routeMemoryCache.size >= 150) {
              const firstKey = routeMemoryCache.keys().next().value
              if (firstKey !== undefined) routeMemoryCache.delete(firstKey)
            }
            routeMemoryCache.set(cacheKey, computed)
            return computed
          }
          if (data?.fallbackDirect) break
        }
      } catch {
        // Retry once if first attempt had a transient blip and caller did not abort
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onExternalAbort)
      }
    }

    const fallback = buildDirectRoute(waypoints, mode, totalAirKm > 1500, totalAirKm > 1500 ? 1.0 : 1.18)
    return fallback
  })().finally(() => {
    inFlightRouteRequests.delete(cacheKey)
  })

  inFlightRouteRequests.set(cacheKey, fetchPromise)
  return fetchPromise
}

export function buildDirectRoute(
  waypoints: NavPoint[],
  mode: TravelMode,
  isAirOrLongHaul = false,
  detourFactor = 1.0
): ComputedRoute {
  const geometry: [number, number][] = []
  const steps: NavStep[] = []
  let totalMeters = 0

  const speedMps =
    mode === 'WALKING'
      ? 1.35
      : isAirOrLongHaul
        ? 210
        : mode === 'TWO_WHEELER'
          ? 14.5
          : 15.5

  for (let i = 0; i < waypoints.length; i++) {
    const curr = waypoints[i]
    geometry.push([curr.lat, curr.lng])
    if (i > 0) {
      const prev = waypoints[i - 1]
      const segMeters = Math.round(
        haversineKm(prev.lat, prev.lng, curr.lat, curr.lng) * 1000 * detourFactor
      )
      totalMeters += segMeters
      steps.push({
        instruction:
          i === waypoints.length - 1
            ? `Head toward ${curr.name} (Destination)`
            : `Continue to ${curr.name}`,
        distanceMeters: segMeters,
        durationSeconds: Math.max(60, Math.round(segMeters / speedMps)),
        maneuver: i === 1 ? 'depart' : i === waypoints.length - 1 ? 'arrive' : 'continue',
        location: [curr.lat, curr.lng],
      })
    }
  }

  return {
    distanceMeters: totalMeters,
    durationSeconds: Math.max(60, Math.round(totalMeters / speedMps)),
    geometry,
    steps,
    source: 'direct',
    isAirOrLongHaul,
  }
}

export async function searchPlacesWithNominatim(
  query: string,
  signal?: AbortSignal
): Promise<NavPoint[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const lower = q.toLowerCase()

  const localResults: NavPoint[] = []
  const seen = new Set<string>()

  const addLocal = (name: string, subtitle: string, lat: number, lng: number) => {
    const key = `${name.toLowerCase()}-${lat.toFixed(2)}`
    if (seen.has(key)) return
    seen.add(key)
    localResults.push({
      id: `local-${key}`,
      name,
      subtitle,
      lat,
      lng,
    })
  }

  Object.values(TRIP_REGISTRY).forEach(reg => {
    if (
      reg.title.toLowerCase().includes(lower) ||
      reg.destination.toLowerCase().includes(lower) ||
      reg.stateOrRegion.toLowerCase().includes(lower) ||
      reg.country.toLowerCase().includes(lower)
    ) {
      addLocal(reg.destination, `${reg.stateOrRegion}, ${reg.country}`, reg.coordinates.lat, reg.coordinates.lng)
    }
    reg.stops?.forEach(s => {
      if (s.name.toLowerCase().includes(lower)) {
        addLocal(s.name, `${reg.title} Stop`, s.lat, s.lng)
      }
    })
  })

  ;[...VISITED_PLACES, ...FUTURE_PLACES].forEach(p => {
    if (p.name.toLowerCase().includes(lower) || p.country?.toLowerCase().includes(lower)) {
      addLocal(p.name, [p.state, p.country].filter(Boolean).join(', ') || 'Destination', p.lat, p.lng)
    }
  })

  const cachedRemote = searchMemoryCache.get(lower)
  if (cachedRemote) {
    for (const item of cachedRemote) {
      const key = `${item.name.toLowerCase()}-${item.lat.toFixed(2)}`
      if (!seen.has(key)) {
        seen.add(key)
        localResults.push(item)
      }
    }
    return localResults.slice(0, 7)
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2800)
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      const res = await fetch(`/api/nav/search?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      })
      if (res.ok) {
        const data = await res.json()
        const items = Array.isArray(data?.items) ? data.items : []
        const remoteList: NavPoint[] = []
        items.forEach((item: any, idx: number) => {
          const lat = Number(item?.lat)
          const lng = Number(item?.lng)
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
          const pt: NavPoint = {
            id: String(item.id || `nav-${idx}`),
            name: String(item.name || q),
            subtitle: String(item.subtitle || 'Map Place'),
            lat,
            lng,
          }
          remoteList.push(pt)
          const key = `${pt.name.toLowerCase()}-${lat.toFixed(2)}`
          if (!seen.has(key)) {
            seen.add(key)
            localResults.push(pt)
          }
        })
        if (remoteList.length > 0) {
          searchMemoryCache.set(lower, remoteList)
        }
      }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  } catch {}

  return localResults.slice(0, 7)
}

export async function searchNearbyPlacesWithNominatim(
  categoryQuery: string,
  center: { lat: number; lng: number }
): Promise<NavPoint[]> {
  const q = categoryQuery.trim()
  if (!q) return []

  const span = 0.16
  const left = (center.lng - span).toFixed(4)
  const right = (center.lng + span).toFixed(4)
  const top = (center.lat + span).toFixed(4)
  const bottom = (center.lat - span).toFixed(4)

  const results: (NavPoint & { _distKm: number })[] = []
  const seen = new Set<string>()

  try {
    const url = `/api/nav/search?q=${encodeURIComponent(
      q
    )}&left=${left}&top=${top}&right=${right}&bottom=${bottom}&lat=${center.lat.toFixed(4)}&lng=${center.lng.toFixed(4)}`
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
    if (res.ok) {
      const data = await res.json()
      const items = Array.isArray(data?.items) ? data.items : []
      items.forEach((item: any, idx: number) => {
        const lat = Number(item?.lat)
        const lng = Number(item?.lng)
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
        const primary = String(item?.name || q)
        const sub = String(item?.subtitle || 'Nearby')
        const key = `${primary.toLowerCase()}-${lat.toFixed(3)}-${lng.toFixed(3)}`
        if (seen.has(key)) return
        seen.add(key)
        const distKm = haversineKm(center.lat, center.lng, lat, lng)
        results.push({
          id: String(item.id || `near-${idx}`),
          name: primary,
          subtitle: `${distKm < 1 ? `${Math.round(distKm * 1000)} m` : `${distKm.toFixed(1)} km`} · ${sub}`,
          lat,
          lng,
          km: Number(distKm.toFixed(1)),
          _distKm: distKm,
        })
      })
    }
  } catch {}

  if (results.length === 0) {
    ;[...VISITED_PLACES, ...FUTURE_PLACES].forEach(p => {
      const distKm = haversineKm(center.lat, center.lng, p.lat, p.lng)
      if (distKm <= 180) {
        const key = `${p.name.toLowerCase()}-${p.lat.toFixed(2)}`
        if (seen.has(key)) return
        seen.add(key)
        results.push({
          id: `near-curated-${key}`,
          name: p.name,
          subtitle: `${distKm.toFixed(1)} km · ${[p.state, p.country].filter(Boolean).join(', ')}`,
          lat: p.lat,
          lng: p.lng,
          km: Number(distKm.toFixed(1)),
          _distKm: distKm,
        })
      }
    })
  }

  return results.sort((a, b) => a._distKm - b._distKm).slice(0, 6).map(({ _distKm, ...pt }) => pt)
}

export async function reverseGeocodeNominatim(lat: number, lng: number): Promise<NavPoint> {
  const key = `v2|${lat.toFixed(4)},${lng.toFixed(4)}`
  const cached = reverseMemoryCache.get(key)
  if (cached) return cached

  const fallback: NavPoint = {
    id: `pin-${lat.toFixed(5)}-${lng.toFixed(5)}`,
    name: 'Dropped Pin',
    subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    lat,
    lng,
  }
  try {
    const res = await fetch(`/api/nav/reverse?lat=${lat}&lng=${lng}`, {
      signal: AbortSignal.timeout(2600),
    })
    if (!res.ok) return fallback
    const data = await res.json()
    const resolved: NavPoint = {
      id: `pin-${lat.toFixed(5)}-${lng.toFixed(5)}`,
      name: String(data?.name || 'Dropped Pin').trim() || 'Dropped Pin',
      subtitle: String(data?.subtitle || fallback.subtitle),
      road: data?.road ? String(data.road) : undefined,
      locality: data?.locality ? String(data.locality) : undefined,
      city: data?.city ? String(data.city) : undefined,
      lat,
      lng,
    }
    reverseMemoryCache.set(key, resolved)
    return resolved
  } catch {
    return fallback
  }
}

