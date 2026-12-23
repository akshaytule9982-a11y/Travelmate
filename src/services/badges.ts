import { supabase } from '../lib/supabase'
import { inferCountryFromTrip } from '../lib/countries'
import { getAccurateTripDistanceKm } from '../lib/geoDistance'
import {
  getTripDedupeKey,
  loadUnifiedUserCompletedTrips,
} from '../lib/tripStorage'

export type ThresholdType =
  | 'trips_completed'
  | 'cities'
  | 'mountain_trips'
  | 'total_km'
  | 'countries'
  | 'temple_trips'

export interface BadgeRecord {
  id: string
  code: string
  title: string
  icon: string
  description: string
  threshold_type: ThresholdType
  threshold_value: number
}

export interface BadgeProgress extends BadgeRecord {
  current_value: number
  earned: boolean
  earned_at: string | null
  progress_pct: number
}

export interface TravelMetrics {
  trips_completed: number
  cities: number
  mountain_trips: number
  total_km: number
  countries: number
  temple_trips: number
}

export const SEED_BADGES: BadgeRecord[] = [
  {
    id: 'seed-first_trip',
    code: 'first_trip',
    title: 'First Journey',
    icon: '🌍',
    description: 'Completed your first trip',
    threshold_type: 'trips_completed',
    threshold_value: 1,
  },
  {
    id: 'seed-explorer_5',
    code: 'explorer_5',
    title: 'Explorer',
    icon: '🧭',
    description: 'Visited 5 cities',
    threshold_type: 'cities',
    threshold_value: 5,
  },
  {
    id: 'seed-mountain_lover',
    code: 'mountain_lover',
    title: 'Mountain Lover',
    icon: '🏔️',
    description: '3 mountain trips',
    threshold_type: 'mountain_trips',
    threshold_value: 3,
  },
  {
    id: 'seed-km_10000',
    code: 'km_10000',
    title: '10K Traveller',
    icon: '🛣️',
    description: 'Travelled 10,000 km',
    threshold_type: 'total_km',
    threshold_value: 10000,
  },
  {
    id: 'seed-globe_5',
    code: 'globe_5',
    title: 'Globe Trotter',
    icon: '✈️',
    description: 'Visited 5 countries',
    threshold_type: 'countries',
    threshold_value: 5,
  },
  {
    id: 'seed-temple_seeker',
    code: 'temple_seeker',
    title: 'Temple Seeker',
    icon: '🛕',
    description: 'Visited 5 temples',
    threshold_type: 'temple_trips',
    threshold_value: 5,
  },
  {
    id: 'seed-city_nomad_25',
    code: 'city_nomad_25',
    title: 'City Nomad',
    icon: '🌆',
    description: 'Visited 25 cities',
    threshold_type: 'cities',
    threshold_value: 25,
  },
  {
    id: 'seed-summit_master_10',
    code: 'summit_master_10',
    title: 'Peak Conqueror',
    icon: '⛰️',
    description: '10 mountain trips',
    threshold_type: 'mountain_trips',
    threshold_value: 10,
  },
  {
    id: 'seed-sacred_pilgrim_15',
    code: 'sacred_pilgrim_15',
    title: 'Sacred Pilgrim',
    icon: '🕉️',
    description: 'Visited 15 temples',
    threshold_type: 'temple_trips',
    threshold_value: 15,
  },
  {
    id: 'seed-km_50000',
    code: 'km_50000',
    title: '50K Legend',
    icon: '🚀',
    description: 'Travelled 50,000 km',
    threshold_type: 'total_km',
    threshold_value: 50000,
  },
  {
    id: 'seed-world_tour_20',
    code: 'world_tour_20',
    title: 'World Tour Pro',
    icon: '🗺️',
    description: 'Visited 20 countries',
    threshold_type: 'countries',
    threshold_value: 20,
  },
  {
    id: 'seed-grand_voyager_25',
    code: 'grand_voyager_25',
    title: 'Grand Voyager',
    icon: '👑',
    description: 'Completed 25 trips',
    threshold_type: 'trips_completed',
    threshold_value: 25,
  },
]

const USER_BADGES_STORAGE_KEY = 'travelmate_user_badges_v1'

const MOUNTAIN_KEYWORDS = [
  'mountain', 'himalaya', 'alps', 'alpine', 'trek', 'pass', 'peak', 'hill',
  'kedarnath', 'ladakh', 'leh', 'manali', 'shimla', 'spiti', 'kasol',
  'zermatt', 'matterhorn', 'swiss', 'munnar', 'ooty', 'mussoorie', 'nainital',
  'kashmir', 'gangtok', 'darjeeling', 'tawang', 'fuji',
]

const TEMPLE_KEYWORDS = [
  'temple', 'shrine', 'mandir', 'yatra', 'dham', 'kedarnath', 'badrinath',
  'varanasi', 'tirupati', 'meiji', 'senso-ji', 'sensoji', 'kinkaku', 'fushimi',
  'torii', 'golden temple', 'jakhoo', 'spiritual', 'somnath', 'rameshwaram',
  'dwarka', 'mahakal', 'ujjain',
]

function isSupabaseConfigured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL || ''
  return Boolean(url && !url.includes('placeholder.supabase.co'))
}

function parseTripDistanceKm(trip: any): number {
  return getAccurateTripDistanceKm(trip)
}



export function loadAllCompletedTrips(userId?: string): any[] {
  const collected: any[] = []
  const seenKeys = new Set<string>()

  const pushUnique = (trip: any) => {
    const key = getTripDedupeKey(trip)
    if (!key || seenKeys.has(key)) return
    seenKeys.add(key)
    collected.push(trip)
  }

  loadUnifiedUserCompletedTrips(userId).forEach(pushUnique)

  return collected
}

export function computeTravelMetrics(extraTrips: any[] = [], userId?: string): TravelMetrics {
  const completedTrips = [...loadAllCompletedTrips(userId), ...extraTrips]

  const citySet = new Set<string>()
  const countrySet = new Set<string>()
  let mountainTrips = 0
  let templeTrips = 0
  let totalKm = 0

  for (const trip of completedTrips) {
    totalKm += parseTripDistanceKm(trip)

    const country = inferCountryFromTrip(trip)
    if (country) countrySet.add(country.toLowerCase())

    const dest = String(trip?.destination || trip?.name || '').split(',')[0].trim()
    if (dest) citySet.add(dest.toLowerCase())

    if (Array.isArray(trip?.stops)) {
      for (const s of trip.stops) {
        const stopName = String(s?.name || '').trim()
        if (stopName) citySet.add(stopName.toLowerCase())
      }
    }

    const searchBlob = [
      trip?.title,
      trip?.destination,
      trip?.name,
      trip?.stateOrRegion,
      trip?.description,
      trip?.elevation,
      Array.isArray(trip?.tags) ? trip.tags.join(' ') : '',
      Array.isArray(trip?.stops) ? trip.stops.map((s: any) => s?.name).join(' ') : '',
      Array.isArray(trip?.days) ? trip.days.map((d: any) => `${d?.title || ''} ${(d?.activities || []).join(' ')}`).join(' ') : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    if (MOUNTAIN_KEYWORDS.some((kw) => searchBlob.includes(kw))) {
      mountainTrips += 1
    }

    // Count temple/shrine destinations & stops visited across journeys
    const stopMatches = Array.isArray(trip?.stops)
      ? trip.stops.filter((s: any) => TEMPLE_KEYWORDS.some((kw) => String(s?.name || '').toLowerCase().includes(kw))).length
      : 0
    if (stopMatches > 0) {
      templeTrips += stopMatches
    } else if (TEMPLE_KEYWORDS.some((kw) => searchBlob.includes(kw))) {
      templeTrips += 1
    }
  }

  return {
    trips_completed: completedTrips.length,
    cities: citySet.size,
    mountain_trips: mountainTrips,
    total_km: totalKm,
    countries: countrySet.size,
    temple_trips: templeTrips,
  }
}

function getScopedBadgesKey(userId?: string): string {
  return userId && userId !== 'guest'
    ? `${USER_BADGES_STORAGE_KEY}_${userId}`
    : USER_BADGES_STORAGE_KEY
}

function loadLocalEarnedMap(userId?: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(getScopedBadgesKey(userId))
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveLocalEarnedMap(map: Record<string, string>, userId?: string) {
  try {
    localStorage.setItem(getScopedBadgesKey(userId), JSON.stringify(map))
  } catch {}
}

export async function evaluateAndSyncBadges(userId?: string): Promise<{
  badges: BadgeProgress[]
  metrics: TravelMetrics
  newlyEarned: BadgeProgress[]
}> {
  let definitions: BadgeRecord[] = SEED_BADGES
  const earnedAtByCode: Record<string, string> = { ...loadLocalEarnedMap(userId) }
  const isRealUuid = Boolean(userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))

  if (isSupabaseConfigured()) {
    try {
      const { data: remoteBadges } = await supabase
        .from('badges')
        .select('id, code, title, icon, description, threshold_type, threshold_value')
      if (Array.isArray(remoteBadges) && remoteBadges.length > 0) {
        definitions = remoteBadges as BadgeRecord[]
      }

      if (isRealUuid && userId) {
        const { data: remoteEarned } = await supabase
          .from('user_badges')
          .select('badge_id, earned_at')
          .eq('user_id', userId)
        if (Array.isArray(remoteEarned)) {
          for (const row of remoteEarned) {
            const matched = definitions.find((b) => b.id === row.badge_id)
            if (matched && row.earned_at) {
              earnedAtByCode[matched.code] = row.earned_at
            }
          }
        }
      }
    } catch {
      // Fallback cleanly to local definitions & cache
    }
  }

  const metrics = computeTravelMetrics([], userId)
  const nowIso = new Date().toISOString()
  const newlyEarned: BadgeProgress[] = []
  const toUpsertRemote: Array<{ user_id: string; badge_id: string; earned_at: string }> = []

  const progressList: BadgeProgress[] = definitions.map((b) => {
    const currentVal = metrics[b.threshold_type] ?? 0
    const threshold = Math.max(1, Number(b.threshold_value) || 1)
    const meetsThreshold = currentVal >= threshold
    const previouslyEarnedAt = earnedAtByCode[b.code] || null
    const earned = meetsThreshold || Boolean(previouslyEarnedAt)
    let earnedAt = previouslyEarnedAt

    if (meetsThreshold && !previouslyEarnedAt) {
      earnedAt = nowIso
      earnedAtByCode[b.code] = nowIso
      if (isRealUuid && userId && !b.id.startsWith('seed-')) {
        toUpsertRemote.push({ user_id: userId, badge_id: b.id, earned_at: nowIso })
      }
    }

    const item: BadgeProgress = {
      ...b,
      current_value: currentVal,
      earned,
      earned_at: earnedAt,
      progress_pct: Math.min(100, Math.round((currentVal / threshold) * 100)),
    }

    if (meetsThreshold && !previouslyEarnedAt) {
      newlyEarned.push(item)
    }

    return item
  })

  saveLocalEarnedMap(earnedAtByCode, userId)

  if (toUpsertRemote.length > 0 && isSupabaseConfigured()) {
    try {
      await supabase
        .from('user_badges')
        .upsert(toUpsertRemote, { onConflict: 'user_id,badge_id', ignoreDuplicates: true })
    } catch {
      // Non-fatal if offline or RLS blocks unauthenticated guest
    }
  }

  return { badges: progressList, metrics, newlyEarned }
}
